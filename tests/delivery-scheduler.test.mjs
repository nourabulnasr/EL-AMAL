import canonicalize from 'canonicalize';
import {createHmac} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDeliveryScheduler,runEventDelivery,runScheduledDelivery,DELIVERY_FOLLOW_UP_BATCH_LIMIT} from '../src/lib/delivery-scheduler.ts';
import {commitWithDeliveryWake,deliveryEventsEnabled,wakeDelivery,DELIVERY_WAKE_EVENT} from '../src/lib/delivery-wake.ts';
import {isDeliveryHealthFresh,DELIVERY_START_BUDGET_MS} from '../src/lib/delivery-operations.ts';

test('ten-minute delivery cadence retains bounded runtime headroom without weakening stale-health rejection',()=>{
 const now=Date.now();
 const row={lastOutcome:'complete',lastSuccessAt:new Date(now-10*60000-DELIVERY_START_BUDGET_MS).toISOString()};
 assert.equal(isDeliveryHealthFresh(row,now),true);
 assert.equal(isDeliveryHealthFresh({...row,lastSuccessAt:new Date(now-15*60000-1).toISOString()},now),false);
});

const env={VERCEL_ENV:'production',CMS_ENABLED:'true',DATABASE_URL:'postgresql://unused.invalid/test',PAYLOAD_SECRET:'s'.repeat(40),DELIVERY_OPERATIONS_ENABLED:'true',INNGEST_SIGNING_KEY:'signkey-prod-'+ 'a'.repeat(64),SITE_URL:'https://www.al-amaleg.com'};
const active={...env,DELIVERY_EVENTS_ENABLED:'true',INNGEST_EVENT_KEY:'synthetic-test-key'};
const request=method=>new Request('https://www.al-amaleg.com/api/inngest',{method,...(method==='POST'?{headers:{'content-type':'application/json'},body:'{}'}:{})});

test('event transport requires explicit production activation and sends an empty wake payload',async()=>{
 for(const overrides of [{DELIVERY_EVENTS_ENABLED:'false'},{INNGEST_EVENT_KEY:''},{INNGEST_SIGNING_KEY:''},{VERCEL_ENV:'preview'}]){
  const settings={...active,...overrides};
  assert.equal(deliveryEventsEnabled(settings),false);
  await wakeDelivery(settings,async()=>assert.fail('an inactive release must not emit events'));
 }
 assert.equal(deliveryEventsEnabled(active),true);
 let calls=0;
 await wakeDelivery(active,async(url,init)=>{
  calls++;
  assert.equal(new URL(url).pathname,`/e/${active.INNGEST_EVENT_KEY}`);
  assert.equal(init.signal.aborted,false);
  assert.equal(init.redirect,'error');
  const [event]=JSON.parse(init.body);
  assert.equal(event.name,DELIVERY_WAKE_EVENT);
  assert.deepEqual(event.data,{});
  return Response.json({ids:['synthetic-event-id'],status:200});
 });
 assert.equal(calls,1);
});

test('event enqueue failure after commit preserves acceptance, and fallback drains the durable row once',async t=>{
 t.mock.method(console,'warn',()=>{});
 const outbox=[];
 const postResponse=[];
 const result={reference:'synthetic',repeated:false};
 assert.equal(await commitWithDeliveryWake(async()=>{
  outbox.push(result);
  return result;
 },value=>!value.repeated,callback=>postResponse.push(callback),async()=>{
  assert.deepEqual(outbox,[result]);
  throw new Error('Event ingress unavailable');
 }),result);
 assert.equal(console.warn.mock.callCount(),0);
 assert.equal(postResponse.length,1);
 await postResponse.pop()();
 assert.equal(console.warn.mock.callCount(),1);
 await assert.rejects(commitWithDeliveryWake(async()=>{throw new Error('rollback');},()=>true,()=>assert.fail('rolled-back work cannot schedule a send')),/rollback/);
 await commitWithDeliveryWake(async()=>({...result,repeated:true}),value=>!value.repeated,()=>assert.fail('a replay must not create a wake'));
 const modes=[];
 const steps={run:async(_id,fn)=>fn(),sleepUntil:async()=>assert.fail('no independent retries remain')};
 const drain=mode=>{
  modes.push(mode);
  const item=outbox.shift();
  return {outcome:'complete',processed:item?1:0,accepted:item?1:0,failures:0,nextAttemptAt:null};
 };
 assert.equal((await runEventDelivery(drain,steps,true)).accepted,1);
 assert.equal((await runEventDelivery(drain,steps,false)).accepted,0);
 assert.deepEqual(modes,['fallback','event']);
});

test('durable batches continue a full batch and retry a delayed attempt without redoing completed steps',async()=>{
 const immediate='2026-12-07T10:00:00.000Z',retry='2026-12-07T10:01:00.000Z';
 const results=[
  {outcome:'complete',processed:8,accepted:8,nextAttemptAt:immediate},
  {outcome:'degraded',processed:1,failures:1,nextAttemptAt:retry},
  {outcome:'complete',processed:1,accepted:1,nextAttemptAt:null},
 ];
 const memo=new Map(),waits=new Map(),modes=[];
 const steps={
  run:async(id,fn)=>{
   if(!memo.has(id))memo.set(id,await fn());
   return memo.get(id);
  },
  sleepUntil:async(id,time)=>waits.set(id,time),
 };
 const drain=async mode=>{modes.push(mode);return results.shift();};
 const first=await runEventDelivery(drain,steps,true);
 const replay=await runEventDelivery(drain,steps,true);
 assert.deepEqual(first,{outcome:'complete',processed:10,accepted:9,failures:1});
 assert.deepEqual(replay,first);
 assert.deepEqual(modes,['fallback','event','event']);
 assert.deepEqual([...waits.values()],[immediate,retry]);
});

test('worker overlap rechecks the leased drain and caps recovery batches',async()=>{
 const steps={run:async(_id,fn)=>fn(),sleepUntil:async(_id,at)=>assert.ok(Date.parse(at)>Date.now())};
 let calls=0;
 const result=await runEventDelivery(async mode=>{
  assert.equal(mode,'event');
  calls++;
  return {outcome:'overlap'};
 },steps,false);
 assert.equal(result.outcome,'follow-up-limit');
 assert.equal(calls,DELIVERY_FOLLOW_UP_BATCH_LIMIT);
});

test('scheduled cleanup remains due after overlap and stops after the first completed fallback batch',async()=>{
 const modes=[];
 const outcomes=[
  {outcome:'overlap'},
  {outcome:'overlap'},
  {outcome:'complete',nextAttemptAt:'2026-12-07T10:00:00.000Z'},
  {outcome:'complete',nextAttemptAt:null},
 ];
 const waits=[];
 const result=await runEventDelivery(async mode=>{
  modes.push(mode);
  return outcomes.shift();
 },{run:async(_id,fn)=>fn(),sleepUntil:async(_id,at)=>{waits.push(at);}},true);
 assert.equal(result.outcome,'complete');
 assert.deepEqual(modes,['fallback','fallback','fallback','event']);
 assert.equal(waits.length,3);
});

test('scheduler cannot run on a preview or without its signing key, even with development override',async()=>{
 for(const settings of [{...env,VERCEL_ENV:'preview'},{...env,INNGEST_SIGNING_KEY:''},{...env,DELIVERY_OPERATIONS_ENABLED:'false'},{...env,CMS_ENABLED:'false'}]){
  const handlers=createDeliveryScheduler({...settings,INNGEST_DEV:'1'},async()=>{assert.fail('Disabled scheduler reached the database');});
  for(const method of ['GET','POST','PUT'])assert.equal((await handlers[method](request(method))).status,503);
 }
});

test('enabled scheduler rejects unsigned execution before any delivery work',async()=>{
 const previous=process.env.INNGEST_DEV;process.env.INNGEST_DEV='1';
 try{
  const handlers=createDeliveryScheduler(env,async()=>{assert.fail('Unsigned request reached delivery');});
  for(const signature of [null,'t=1&s=forged']){
   const input=request('POST');if(signature)input.headers.set('x-inngest-signature',signature);
   const response=await handlers.POST(input);
   assert.equal(response.status,401);
   assert.equal(response.headers.get('cache-control'),'private, no-store');
   assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow');
   assert.equal((await response.text()).includes(env.INNGEST_SIGNING_KEY),false);
  }
 }finally{if(previous===undefined)delete process.env.INNGEST_DEV;else process.env.INNGEST_DEV=previous;}
});

test('scheduler results contain only outcome and counts, with failures exposed for retry',async()=>{
 const result=await runScheduledDelivery(async()=>({outcome:'complete',processed:2,accepted:2,failures:0,email:'private@example.invalid',token:'secret'}));
 assert.deepEqual(result,{outcome:'complete',processed:2,accepted:2,failures:0});
 assert.deepEqual(await runScheduledDelivery(async()=>({outcome:'overlap'})),{outcome:'overlap'});
 for(const outcome of ['degraded','disabled','stale','error'])await assert.rejects(runScheduledDelivery(async()=>({outcome})),/Delivery schedule unavailable/);
 await assert.rejects(runScheduledDelivery(async()=>{throw new Error('private@example.invalid');}),error=>error.message==='Delivery schedule unavailable');
});

// Synthetic signing key and callback: no provider, database or email is contacted.
test('signed scheduler execution survives request bounding and rejects an oversized signed body',async()=>{
 let calls=0;
 const handlers=createDeliveryScheduler(env,async()=>{calls++;return {outcome:'complete',processed:0,accepted:0,failures:0};});
 const signed=body=>{
  const timestamp=String(Math.floor(Date.now()/1000));
  const signature=createHmac('sha256','a'.repeat(64)).update(body.trim()?canonicalize(JSON.parse(body)):body).update(timestamp).digest('hex');
  return new Request('https://www.al-amaleg.com/api/inngest?fnId=el-amal-delivery-process-quotation-delivery&stepId=step',{
   method:'POST',headers:{'content-type':'application/json','x-inngest-signature':`t=${timestamp}&s=${signature}`},body,
  });
 };
 const event={name:'inngest/scheduled.timer',data:{},ts:Date.now()};
 const body=JSON.stringify({version:2,event,events:[event],steps:{},ctx:{run_id:'synthetic-scheduler-regression',attempt:0,use_api:false}});
 const response=await handlers.POST(signed(body));
 const result=await response.text();
 assert.equal(response.status,200,result);
 assert.equal(calls,1);
 assert.deepEqual(JSON.parse(result),{outcome:'complete',processed:0,accepted:0,failures:0});
 assert.equal(response.headers.get('cache-control'),'private, no-store');
 const oversized=await handlers.POST(signed(' '.repeat(65537)));
 assert.equal(oversized.status,413);
 assert.equal(calls,1);
});
