import {Inngest} from 'inngest';
import {serve} from 'inngest/next';
import type {NextRequest} from 'next/server';
import {cmsEnabled} from './cms-runtime.ts';
import {boundedSchedulerRequest,SchedulerRequestError} from './scheduler-request.ts';
import {DELIVERY_WAKE_EVENT,deliveryEventsEnabled} from './delivery-wake.ts';

type DeliveryResult={outcome:string;processed?:number;accepted?:number;failures?:number;nextAttemptAt?:string|null};
type Run=(mode:'legacy'|'fallback'|'event')=>Promise<DeliveryResult>;
type DeliverySteps={
 run:(id:string,fn:()=>Promise<DeliveryResult>)=>Promise<DeliveryResult>;
 sleepUntil:(id:string,at:string)=>Promise<void>;
};
export const DELIVERY_FOLLOW_UP_BATCH_LIMIT=24;
const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'};

/** Only aggregate delivery results belong in the external scheduler history. */
export async function runScheduledDelivery(run:()=>Promise<DeliveryResult>):Promise<DeliveryResult>{
 try{
  const result=await run();
  if(!['complete','maintenance','overlap'].includes(result.outcome))throw new Error();
  return result.outcome==='overlap'?{outcome:'overlap'}:{
   outcome:result.outcome,processed:result.processed,accepted:result.accepted,failures:result.failures,
  };
 }catch{throw new Error('Delivery schedule unavailable');}
}

/** Every batch has its own bounded request. The outbox remains the source of retry timing. */
export async function runEventDelivery(run:Run,step:DeliverySteps,scheduled:boolean):Promise<DeliveryResult>{
 const counts={processed:0,accepted:0,failures:0};
 let maintenanceDue=scheduled;
 let outcome='complete';
 for(let batch=0;batch<DELIVERY_FOLLOW_UP_BATCH_LIMIT;batch++){
  const result=await step.run(`delivery-batch-${batch}`,async()=>{
   try{
    const next=await run(maintenanceDue?'fallback':'event');
    if(next.outcome==='overlap')return {outcome:'overlap',nextAttemptAt:new Date(Date.now()+120000).toISOString()};
    if(!['complete','degraded','maintenance'].includes(next.outcome))throw new Error();
    return {outcome:next.outcome,processed:next.processed??0,accepted:next.accepted??0,
     failures:next.failures??0,nextAttemptAt:next.nextAttemptAt??null};
   }catch{throw new Error('Delivery schedule unavailable');}
  });
  outcome=result.outcome;
  if(outcome!=='overlap')maintenanceDue=false;
  counts.processed+=result.processed??0;
  counts.accepted+=result.accepted??0;
  counts.failures+=result.failures??0;
  if(!result.nextAttemptAt)return {outcome,...counts};
  if(batch+1<DELIVERY_FOLLOW_UP_BATCH_LIMIT)await step.sleepUntil(`delivery-wait-${batch}`,result.nextAttemptAt);
 }
 return {outcome:'follow-up-limit',...counts};
}

export function createDeliveryScheduler(env:Record<string,string|undefined>,run:Run){
 // Explicit cloud mode prevents unsigned requests even if INNGEST_DEV is set.
 const client=new Inngest({id:'el-amal-delivery',isDev:false,
  signingKey:env.INNGEST_SIGNING_KEY,eventKey:env.INNGEST_EVENT_KEY});
 const events=deliveryEventsEnabled(env);
 const delivery=client.createFunction({id:'process-quotation-delivery',
  triggers:events?[{cron:'*/30 * * * *'},{event:DELIVERY_WAKE_EVENT}]:[{cron:'*/10 * * * *'}],
  concurrency:1,retries:2},
 ({event,step})=>events?runEventDelivery(run,step,event.name==='inngest/scheduled.timer'):runScheduledDelivery(()=>run('legacy')));
 const handlers=serve({client,functions:[delivery],serveOrigin:env.SITE_URL});
 const wrap=(handler:typeof handlers.GET)=>async(request:NextRequest,context?:unknown)=>{
  if(env.VERCEL_ENV!=='production'||!cmsEnabled(env)||env.DELIVERY_OPERATIONS_ENABLED!=='true'||!env.INNGEST_SIGNING_KEY?.trim()){
   return Response.json({error:'Delivery schedule unavailable'},{status:503,headers});
  }
  let input:Request;
  try{input=await boundedSchedulerRequest(request);}
  catch(error){return Response.json({error:'Invalid scheduler request'},{status:error instanceof SchedulerRequestError?error.status:400,headers});}
  // Inngest's App Router adapter consumes the standard Request body, URL and headers.
  const response=await handler(input as NextRequest,context);
  for(const [name,value] of Object.entries(headers))response.headers.set(name,value);
  return response;
 };
 return {GET:wrap(handlers.GET),POST:wrap(handlers.POST),PUT:wrap(handlers.PUT)};
}
