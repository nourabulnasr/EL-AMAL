import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {toPublicCatalogue,catalogueSource} from '../src/lib/public-catalogue.ts';
import {readCatalogueRecords} from '../src/lib/read-catalogue-records.ts';
import {snapshotItems} from '../src/lib/enquiries.ts';

function gate(){
 let release;
 const wait=new Promise(resolve=>{release=resolve;});
 return {wait,release};
}

function fixture(){
 const text={en:'Pressure',ar:'ضغط'};
 const product={id:7,model:'P7',category:3,name:text,description:text,_status:'published',sourceRef:'PRIVATE',reviewedBy:1,reviewedAt:'2026-09-19',rightsConfirmed:true};
 const state={products:[product,{...product,id:8,_status:'draft'},{...product,id:9,rightsConfirmed:false}],categories:[{id:3,key:'pressure',name:text,description:text}],fail:false,reads:0,initializations:0,now:60_000,enabled:true};
 const env={CATALOGUE_SOURCE:'cms',DATABASE_URL:'postgres://test-only',VERCEL_GIT_COMMIT_SHA:'test-release'};
 const stored=new Map(),invalidations=[],pathInvalidations=[];
 const payload={find:async options=>{
  assert.equal(options.depth,0);
  assert.equal(options.overrideAccess,true);
  assert.equal(options.page,1);
  if(options.collection==='products'){
   assert.equal(options.draft,false);
   assert.equal(JSON.stringify(options.where),JSON.stringify({_status:{equals:'published'}}));
  }
  state.reads++;
  if(state.fail)throw new Error('database unavailable');
  const docs=structuredClone(state[options.collection].filter(x=>options.collection!=='products'||x._status==='published'));
  await state.afterSnapshot?.(options.collection);
  return {docs,hasNextPage:false};
 }};
 const nextCache={
  unstable_cache:(fn,parts,{tags})=>async()=>{
   const key=JSON.stringify(parts);
   if(!stored.has(key))stored.set(key,{tags,value:await fn()});
   return stored.get(key).value;
  },
  revalidateTag:(tag,options)=>{
   assert.equal(options.expire,0);
   invalidations.push(tag);
   for(const [key,entry] of stored)if(entry.tags.includes(tag))stored.delete(key);
  },
 revalidatePath:(...args)=>pathInvalidations.push(args),
 };
 const rest=()=>async()=>state.mutate();
 const modules={
  'server-only':{},react:{cache:fn=>fn},'next/server':{connection:async()=>{}},'next/cache':nextCache,
  'node:crypto':{createHash},'@/content/catalogue':{products:[],categories:[]},
  './cms-runtime':{cmsEnabled:()=>state.enabled},'./public-catalogue':{toPublicCatalogue,catalogueSource},
  './read-catalogue-records':{readCatalogueRecords},
  payload:{getPayload:async()=>{state.initializations++;return payload;}},'@/payload.config':{default:{}},
  '@/lib/staff-recovery':{},'@/lib/request-limits':{},
  '@payloadcms/next/routes':{REST_GET:rest,REST_POST:rest,REST_PATCH:rest,REST_PUT:rest,REST_DELETE:rest,REST_OPTIONS:rest},
 };
 modules['@/lib/cms-runtime']=modules['./cms-runtime'];
 const evaluate=path=>{
  const sandbox={exports:{},require:name=>{assert.ok(name in modules,name);return modules[name];},process:{env},Date:{now:()=>state.now},Response};
  const source=readFileSync(new URL(path,import.meta.url),'utf8');
  runInContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,createContext(sandbox));
  return sandbox.exports;
 };
 modules['./catalogue-cache']=modules['@/lib/catalogue-cache']=evaluate('../src/lib/catalogue-cache.ts');
 const loader=modules['./load-catalogue']=modules['@/lib/load-catalogue']=evaluate('../src/lib/load-catalogue.ts');
 const {loadCatalogue,loadFreshCatalogue}=loader;
 const route=evaluate('../src/app/(payload)/api/[...slug]/route.ts');
 const dispatch=(method,slug)=>route[method](new Request('https://example.test/api/'+slug.join('/'),{method}),{params:Promise.resolve({slug})});
 return {state,env,stored,invalidations,pathInvalidations,load:loadCatalogue,fresh:loadFreshCatalogue,dispatch,evaluate,modules};
}

test('warm public requests perform zero Payload initialization or database queries',async()=>{
 const f=fixture();
 assert.equal((await f.load()).products.length,1);
 assert.equal(f.state.reads,2);
 assert.equal(f.state.initializations,1);
 for(let i=0;i<10;i++)await f.load();
 assert.equal(f.state.reads,2);
 assert.equal(f.state.initializations,1);
 assert.doesNotMatch(JSON.stringify([...f.stored]),/PRIVATE|reviewedBy|rightsConfirmed|postgres:/);
 f.env.VERCEL_GIT_COMMIT_SHA='other-release';
 await f.load();
 f.env.DATABASE_URL='postgres://other-test';
 await f.load();
 assert.equal(f.state.reads,6);
});

test('ordinary public browsing across minute boundaries reuses one fifteen-minute snapshot',async()=>{
 const f=fixture();
 await f.load();
 for(let minute=2;minute<=14;minute++){
  f.state.now=minute*60_000;
  await f.load();
 }
 assert.equal(f.state.reads,2,'No catalogue queries merely because a minute passed');
 f.state.now=900_000;
 await f.load();
 assert.equal(f.state.reads,4,'The safety refresh still reads the authoritative catalogue');
});

test('a direct withdrawal remains within the current public bucket while a fresh read sees it immediately',async()=>{
 const f=fixture();
 await f.load();
 f.state.products[0]._status='draft';
 f.state.now=899_999;
 assert.equal((await f.load()).products.length,1);
 assert.equal((await f.fresh()).products.length,0);
 f.state.now=900_000;
 assert.equal((await f.load()).products.length,0);
});

test('a failed new bucket and a failed authoritative read surface the error',async()=>{
 const f=fixture();
 await f.load();
 f.state.fail=true;
 f.state.now+=900_000;
 await assert.rejects(f.load(),/database unavailable/);
 await assert.rejects(f.fresh(),/database unavailable/);
 f.state.fail=false;
 assert.equal((await f.load()).products.length,1);
});

test('demo and disabled CMS checks occur before Payload initialization',async()=>{
 const f=fixture();
 f.state.enabled=false;
 await assert.rejects(f.load(),/requires configured CMS/);
 await assert.rejects(f.fresh(),/requires configured CMS/);
 f.env.CATALOGUE_SOURCE='demo';
 assert.equal((await f.load()).source,'demo');
 assert.equal((await f.fresh()).source,'demo');
 assert.equal(f.state.initializations,0);
});

test('REST mutations invalidate only after commit, including duplicate and restore',async()=>{
 const f=fixture();
 for(const [method,slug] of [
  ['POST',['products']],['PATCH',['products','7']],['POST',['products','7','duplicate']],
  ['POST',['products','versions','11']],['DELETE',['products','7']],['PATCH',['categories','3']],
 ]){
  const before=(await f.load()).products[0].model;
  const entered=gate(),commit=gate();
  f.state.mutate=async()=>{
   entered.release();
   await commit.wait;
   f.state.products[0].model=before+'x';
   return Response.json({ok:true},{status:200});
  };
  const response=f.dispatch(method,slug);
  await entered.wait;
  assert.equal(f.pathInvalidations.length,f.invalidations.length*2,'No rendered page invalidation before commit');
  assert.equal((await f.load()).products[0].model,before);
  commit.release();
  assert.equal((await response).status,200);
  assert.equal((await f.load()).products[0].model,before+'x');
 }
 assert.equal(f.invalidations.length,6);
 assert.deepEqual(f.pathInvalidations,Array.from({length:6},()=>[['/(site)/[locale]','layout'],['/sitemap.xml']]).flat());
});

test('partial bulk success invalidates and preserves the Payload error response',async()=>{
 const f=fixture();
 await f.load();
 const body={docs:[{id:7}],errors:[{id:8,message:'Failed'}]};
 f.state.mutate=async()=>{
  f.state.products.shift();
  return Response.json(body,{status:400});
 };
 const response=await f.dispatch('DELETE',['products']);
 assert.equal(response.status,400);
 assert.deepEqual(await response.json(),body);
 assert.equal(f.invalidations.length,1);
 assert.equal((await f.load()).products.length,0);
});

test('forbidden, unauthorized, entirely failed and read-only REST responses retain the cache',async()=>{
 const f=fixture();
 await f.load();
 for(const [method,slug,status,body] of [
  ['PATCH',['products'],401,{}],['DELETE',['categories'],403,{}],
  ['PATCH',['products'],400,{docs:[],errors:[{}]}],['PATCH',['products','7'],400,{errors:[{}]}],
  ['GET',['products'],200,{}],['POST',['products','access','7'],200,{}],['POST',['staff'],200,{}],
 ]){
  f.state.mutate=async()=>Response.json(body,{status});
  assert.equal((await f.dispatch(method,slug)).status,status);
 }
 await f.load();
 assert.equal(f.state.reads,2);
 assert.deepEqual(f.invalidations,[]);
 assert.deepEqual(f.pathInvalidations,[]);
});

test('an in-flight fill can retain the pre-commit projection only in its original bucket',async()=>{
 const f=fixture();
 const snapshot=gate(),finish=gate();
 f.state.afterSnapshot=async collection=>{
  if(collection!=='products')return;
  snapshot.release();
  await finish.wait;
 };
 const fill=f.load();
 await snapshot.wait;
 f.state.mutate=async()=>{
  f.state.products[0]._status='draft';
  return Response.json({ok:true});
 };
 await f.dispatch('PATCH',['products','7']);
 f.state.afterSnapshot=undefined;
 assert.equal((await f.fresh()).products.length,0);
 finish.release();
 assert.equal((await fill).products.length,1);
 assert.equal((await f.load()).products.length,1);
 f.state.now+=900_000;
 assert.equal((await f.load()).products.length,0);
});

test('both RFQ entry points use the authoritative projection even when the display cache is warm',async()=>{
 const f=fixture();
 const verifyCatalogue=async(_payload,input,catalogue)=>snapshotItems(input,catalogue.products);
 Object.assign(f.modules,{
  '@/lib/public-catalogue':{catalogueSource},
  '@/lib/enquiry-http':{enquiryHandlers:deps=>({POST:deps.submit})},
  '@/lib/submit-enquiry':{submitEnquiry:verifyCatalogue},
  './customer-readiness':{customerSettings:()=>({}),quotationSettings:()=>({})},
  './customer-http':{customerHandlers:deps=>deps},
  './request-limits':{},
  './delivery-wake':{deliveryEventsEnabled:()=>false},
  './delivery-runtime':{wakeDeliveryAfterCommit:work=>work()},
  './customer-service':{submitCustomerEnquiry:verifyCatalogue},
 });
 const staff=f.evaluate('../src/app/(frontend)/api/enquiry-submissions/route.ts');
 const customer=f.evaluate('../src/lib/customer-runtime.ts');
 const lines=[{productId:'cms-7',quantity:1,range:''}];
 assert.equal((await f.load()).products.length,1);
 assert.equal((await staff.POST(lines))[0].productId,'cms-7');
 assert.equal((await customer.handlers.submit(lines))[0].productId,'cms-7');
 f.state.products[0]._status='draft';
 assert.equal((await f.load()).products.length,1);
 await assert.rejects(staff.POST(lines),/requested product is no longer available/);
 await assert.rejects(customer.handlers.submit(lines),/requested product is no longer available/);
});
