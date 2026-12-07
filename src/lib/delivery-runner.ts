import type {Payload} from 'payload';
import {deliverNextNotification,type NotificationTransport} from './notification-worker.ts';
import {deliverNextVerification} from './verification-email-worker.ts';
import {DELIVERY_START_BUDGET_MS,runDeliveryBatch} from './delivery-operations.ts';
import {claimDeliveryLease,completeDeliveryLease,completeMaintenanceLease,maintainDeliveryData,maintainNotifications,maintainVerificationEmails,nextDeliveryAttempt} from './delivery-store.ts';

export async function runDeliveryMaintenance(payload:Payload,options:{deadlineAt:number;retentionEnabled:boolean;maintain:(options:{deadlineAt:number;maxItems:number})=>Promise<void>}){
 const {deadlineAt}=options;
 const lease=await claimDeliveryLease(payload,'maintenance');
 if(!lease)return {outcome:'overlap' as const};
 try{
  if(options.retentionEnabled){
   await maintainDeliveryData(payload);
   if(Date.now()<deadlineAt){
    const {removeExpiredPhotos}=await import('./attachment-service.ts');
    await removeExpiredPhotos(payload);
   }
  }
  if(Date.now()<deadlineAt)await options.maintain({deadlineAt:Math.min(deadlineAt,Date.now()+5000),maxItems:25});
  const recorded=await completeMaintenanceLease(payload,lease,'maintenance');
  return {outcome:recorded?'maintenance' as const:'stale' as const};
 }catch{
  await completeMaintenanceLease(payload,lease,'error').catch(()=>{});
  throw new Error('Delivery maintenance unavailable');
 }
}

export async function runDeliveryOperations(payload:Payload,options:{secret:string;transport?:NotificationTransport;deadlineAt?:number;queueMaintenance?:boolean;followUp?:boolean}){
 const deadlineAt=options.deadlineAt??Date.now()+DELIVERY_START_BUDGET_MS;
 const lease=await claimDeliveryLease(payload);
 if(!lease)return {outcome:'overlap' as const};
 try{
  if(options.queueMaintenance){
   await maintainVerificationEmails(payload);
   await maintainNotifications(payload);
  }
  const result=!options.transport
   ?{outcome:'maintenance' as const,processed:0,accepted:0,failures:0}
   :options.secret.length>=32
    ?await runDeliveryBatch({verification:()=>deliverNextVerification(payload,options.secret,options.transport,false),notification:()=>deliverNextNotification(payload,options.transport,false),deadlineAt})
    :{outcome:'disabled' as const,processed:0,accepted:0,failures:0};
  const nextAttemptAt=options.followUp&&options.transport&&result.outcome!=='disabled'?await nextDeliveryAttempt(payload):undefined;
  const recorded=await completeDeliveryLease(payload,'delivery',lease,result);
  return recorded?{...result,nextAttemptAt}:{outcome:'stale' as const};
 }catch{
  await completeDeliveryLease(payload,'delivery',lease,{outcome:'error',processed:0,failures:1}).catch(()=>{});
  throw new Error('Delivery operations unavailable');
 }
}
