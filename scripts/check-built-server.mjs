import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

// Run only against the disposable CI database, never the hosted application.
if(process.env.CI!=='true'||!process.env.DATABASE_URL?.startsWith('postgresql://ci:ci@127.0.0.1:5432/elamal_ci'))throw new Error('Disposable CI database required');
const origin='http://127.0.0.1:3107';
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','3107'],{stdio:['ignore','pipe','pipe'],windowsHide:true});
let log='';
let fixturePayload;
let failed=false;
const deadline=setTimeout(()=>{console.error(log);console.error('Built runtime regression exceeded five minutes.');server.kill('SIGKILL');process.exit(1);},300000);
deadline.unref();
server.stdout.on('data',chunk=>{log=(log+chunk).slice(-10000);});
server.stderr.on('data',chunk=>{log=(log+chunk).slice(-10000);});
try{
 let ready=false;
 for(let attempt=0;attempt<45;attempt++){
  if(server.exitCode!==null)break;
  try{await fetch(`${origin}/robots.txt`,{signal:AbortSignal.timeout(1000)});ready=true;break;}catch{await delay(1000);}
 }
 assert.ok(ready,'Built server started');
 for(const [path,status] of [['/en/products',200],['/ar/products',200],['/staff/inventory',200],['/staff/reports',200],['/admin/login',200],['/api/skus',403],['/api/enquiry-attachments',403],['/api/staff/inventory',403],['/api/staff/demand-report',403]]){
  const response=await fetch(origin+path,{redirect:'manual',signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,status,`Built CMS runtime: ${path}`);
 }
 console.log('Built CMS-enabled routes and private collection guards succeeded against disposable PostgreSQL.');
 for(const [path,status] of [['/staff/products',200],['/api/staff/product-interest',403]]){
  assert.equal((await fetch(origin+path,{signal:AbortSignal.timeout(20000)})).status,status,'Private product-interest route');
 }
 assert.equal((await fetch(origin+'/api/product-interest',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action:'start',device:'desktop',consent:true})})).status,503,'Unconfigured analytics stays inactive');
 for(const locale of ['en','ar']){
  const response=await fetch(`${origin}/${locale}`,{signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,200,'Bilingual home runtime');
  const html=await response.text();
  assert.ok(html.includes('id="precision-title"'),'Approved hero heading is server rendered');
  assert.ok(html.includes('precision-revealed.webp'),'Approved sculpture is rendered without client initialization');
  assert.ok(html.includes(`href="/${locale}/products"`),'Hero leads to the real catalogue');
  assert.ok(!html.includes('id="hero-query"'),'Old hero search was replaced');
 }
 console.log('Approved bilingual hero, optimized image and catalogue destination rendered.');
 for(const locale of ['en','ar']){
  const response=await fetch(`${origin}/${locale}/rfq`,{signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,200,'Bilingual RFQ runtime');
  assert.ok((await response.text()).includes('id="existing-quotation"'),'Existing quotation section is server rendered');
 }
 for(const path of ['/api/customer-quotation-files','/api/customer-quotation-files/control']){
  const response=await fetch(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,503,'Unconfigured quotation intake stays unavailable');
 }
 console.log('Bilingual quotation entry and inactive upload/control runtime guards succeeded.');
 // Exercise the real framework caches, not mocked revalidation calls. This
 // process is hard-gated above to the disposable local CI database.
 const {getPayload}=await import('payload');
 fixturePayload=await getPayload({config:(await import('../src/payload.config.ts')).default});
 const email=`cache-${randomUUID()}@example.invalid`,password=randomBytes(24).toString('hex');
 await fixturePayload.create({collection:'staff',overrideAccess:true,data:{email,password,role:'owner'}});
 const {token}=await fixturePayload.login({collection:'staff',data:{email,password}});
 assert.ok(token,'Synthetic owner session created');
 const mutate=async(method,path,data)=>{
  const response=await fetch(origin+path,{method,headers:{Origin:process.env.SITE_URL,'Content-Type':'application/json',Cookie:`payload-token=${token}`},body:JSON.stringify(data),signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,method==='POST'?201:200,'Authenticated synthetic CMS mutation');
  return (await response.json()).doc;
 };
 const text={en:'Disposable cache fixture',ar:'اختبار تخزين مؤقت'};
 const category=await mutate('POST','/api/categories',{key:`cache-${randomUUID()}`,name:text,description:text});
 const marker=`CACHE-${randomUUID()}`;
 const product=await mutate('POST','/api/products',{externalId:randomUUID(),model:marker,category:category.id,name:text,description:text,sourceRef:'Disposable CI framework regression',reviewedBy:(await fixturePayload.find({collection:'staff',overrideAccess:true,where:{email:{equals:email}}})).docs[0].id,reviewedAt:new Date().toISOString(),rightsConfirmed:true,_status:'published'});
 for(const locale of ['en','ar']){
  const path=`/${locale}/products/cms-${product.id}`;
  for(let visit=0;visit<2;visit++){
   const response=await fetch(origin+path,{signal:AbortSignal.timeout(20000)});
   assert.equal(response.status,200,'Published synthetic detail renders');
   assert.ok((await response.text()).includes(marker),'Public cached page has fixture model');
   assert.doesNotMatch(response.headers.get('cache-control')??'',/private|no-store/i,'Public product is cacheable');
   if(visit)assert.equal(response.headers.get('x-nextjs-cache'),'HIT','Repeated product uses actual ISR cache');
  }
 }
 await mutate('PATCH',`/api/products/${product.id}`,{_status:'draft'});
 for(const locale of ['en','ar']){
  const response=await fetch(`${origin}/${locale}/products/cms-${product.id}`,{signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,404,'CMS withdrawal invalidates the real rendered page');
  assert.ok(!(await response.text()).includes(marker),'Withdrawn product is absent from refreshed public shell');
  for(const page of ['quote','rfq','verify']){
   const privatePage=await fetch(`${origin}/${locale}/${page}`,{signal:AbortSignal.timeout(20000)});
   assert.equal(privatePage.status,200,'Customer workflow still renders successfully');
   await privatePage.text();
   assert.match(privatePage.headers.get('cache-control')??'',/private|no-store/i,'Customer workflow stays uncached');
  }
 }
 console.log('Actual bilingual ISR reuse, authenticated CMS withdrawal invalidation and customer no-store boundaries succeeded.');
}catch(error){failed=true;console.error(log);console.error(error);}
finally{server.kill('SIGTERM');try{await fixturePayload?.destroy();}catch{failed=true;console.error('Disposable built-runtime cleanup failed.');}}
clearTimeout(deadline);
process.exit(failed?1:0);
