import {Inngest} from 'inngest';
import {cmsEnabled} from './cms-runtime.ts';

export const DELIVERY_WAKE_EVENT='el-amal/delivery.wake';
const WAKE_BUDGET_MS=2000;

export function deliveryEventsEnabled(env:Record<string,string|undefined>){
 return env.VERCEL_ENV==='production'&&cmsEnabled(env)&&env.DELIVERY_OPERATIONS_ENABLED==='true'
  &&env.DELIVERY_EVENTS_ENABLED==='true'&&!!env.INNGEST_SIGNING_KEY?.trim()&&!!env.INNGEST_EVENT_KEY?.trim();
}

/** The outbox is already committed. A failed or ambiguous wake leaves it for the fallback. */
export async function wakeDelivery(env=process.env,fetcher:typeof fetch=fetch){
 if(!deliveryEventsEnabled(env))return;
 const signal=AbortSignal.timeout(WAKE_BUDGET_MS);
 const client=new Inngest({id:'el-amal-delivery',isDev:false,eventKey:env.INNGEST_EVENT_KEY,
  fetch:(input,init)=>{
   signal.throwIfAborted();
   return fetcher(input,{...init,signal,redirect:'error'});
  },
 });
 let rejectTimeout:(reason:Error)=>void=()=>{};
 const timedOut=new Promise<never>((_,reject)=>{rejectTimeout=reject;});
 const onAbort=()=>rejectTimeout(new Error('Delivery wake timed out'));
 signal.addEventListener('abort',onAbort,{once:true});
 try{
  await Promise.race([client.send({name:DELIVERY_WAKE_EVENT,data:{}}),timedOut]);
 }finally{
  signal.removeEventListener('abort',onAbort);
 }
}

export async function commitWithDeliveryWake<T>(
 commit:()=>Promise<T>,queued:(result:T)=>boolean,defer:(callback:()=>Promise<void>)=>void,
 wake:()=>Promise<void>=wakeDelivery,
){
 const result=await commit();
 if(queued(result)){
  try{
   defer(async()=>{
    try{await wake();}
    catch{console.warn('Delivery wake unavailable; scheduled recovery pending');}
   });
  }
  catch{console.warn('Delivery wake unavailable; scheduled recovery pending');}
 }
 return result;
}
