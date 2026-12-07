import {after} from 'next/server';
import {notificationTransport} from './mail-transport';
import {DELIVERY_START_BUDGET_MS} from './delivery-operations';
import {commitWithDeliveryWake,deliveryEventsEnabled} from './delivery-wake';

async function runConfigured(mode:'daily'|'legacy'|'fallback'|'event'|'admission'){
 const admission=mode==='admission';
 // Customer submission has a 20-second client timeout. Allow the real worker
 // to start work for five seconds and limit each on-demand provider wait.
 const deadlineAt=Date.now()+(admission?5000:DELIVERY_START_BUDGET_MS);
 const [{getPayload},{default:config},{runDeliveryMaintenance,runDeliveryOperations}]=await Promise.all([
  import('payload'),import('@/payload.config'),import('./delivery-runner'),
 ]);
 const payload=await getPayload({config});
 if(mode==='daily')return runDeliveryMaintenance(payload,{
  deadlineAt,retentionEnabled:process.env.DELIVERY_RETENTION_ENABLED==='true',
  maintain:async options=>{
   const {expireInventoryHolds}=await import('./inventory-service');
   await expireInventoryHolds(payload,options);
   if(Date.now()<deadlineAt){const {removeExpiredProductInterest}=await import('./product-interest-service');await removeExpiredProductInterest(payload);}
  },
 });
 const transport=process.env.VERIFICATION_DELIVERY_ENABLED==='true'
  ?notificationTransport(process.env,fetch,admission?5000:undefined):undefined;
 return runDeliveryOperations(payload,{
  secret:process.env.PAYLOAD_SECRET??'',transport,deadlineAt,
  queueMaintenance:mode==='legacy'||mode==='fallback',
  followUp:mode==='event'||mode==='fallback',
 });
}

export const runConfiguredDelivery=()=>runConfigured('daily');
export const runScheduledMailDelivery=(mode:'legacy'|'fallback'|'event')=>runConfigured(mode);
export const refreshDeliveryHealth=()=>runConfigured('admission');

export function wakeDeliveryAfterCommit<T>(commit:()=>Promise<T>,queued:(result:T)=>boolean){
 return deliveryEventsEnabled(process.env)?commitWithDeliveryWake(commit,queued,after):commit();
}
