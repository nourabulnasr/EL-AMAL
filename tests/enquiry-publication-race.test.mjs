import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {submitEnquiry} from '../src/lib/submit-enquiry.ts';
import {EnquiryInputError,EnquiryOptionError} from '../src/lib/enquiries.ts';
import {toPublicCatalogue} from '../src/lib/public-catalogue.ts';

const category={id:2,key:'gauges',name:{en:'Gauges',ar:'مقاييس'},description:{en:'',ar:''}};
const product={id:11,category:2,model:'G11',name:{en:'Gauge',ar:'مقياس'},description:{en:'Pressure gauge',ar:'مقياس ضغط'},
 _status:'published',sourceRef:'catalogue',reviewedBy:1,reviewedAt:'2026-12-06T08:00:00Z',rightsConfirmed:true};
const input=()=>({requestKey:randomUUID(),locale:'en',contact:{name:'Test buyer',email:'buyer@example.invalid',company:'Fixture',notes:''},
 lines:[{productId:'cms-11',quantity:1}]});

function fixture(){
 const calls=[],saved=[],state={product:{...product},category:{...category},active:false};
 const session={execute:async statement=>{
  const text=statement.queryChunks.flatMap(chunk=>chunk.value??[]).join('');
  assert.equal(state.active,true);
  if(text.includes('FROM products')){
   assert.match(text,/ORDER BY id FOR SHARE/);
   calls.push('products lock');
   return {rows:[{id:11,category_id:2}]};
  }
  if(text.includes('FROM categories')){
   assert.match(text,/ORDER BY id FOR SHARE/);
   calls.push('categories lock');
   return {rows:[{id:2}]};
  }
  return {rows:[{verification:0,notification:0}]};
 }};
 const payload={
  db:{sessions:{tx:{db:session}},beginTransaction:async()=>{state.active=true;calls.push('begin');return 'tx';},
   commitTransaction:async()=>{state.active=false;calls.push('commit');},
   rollbackTransaction:async()=>{state.active=false;calls.push('rollback');}},
  find:async options=>{
   if(options.collection==='enquiries')return {docs:saved};
   assert.equal(options.req.transactionID,'tx');
   assert.equal(state.active,true);
   if(options.collection==='products'){
    assert.equal(options.draft,false);
    assert.deepEqual(options.where,{id:{in:[11]}});
    calls.push('products read');
    return {docs:[state.product]};
   }
   assert.equal(options.collection,'categories');
   assert.deepEqual(options.where,{id:{in:[2]}});
   calls.push('categories read');
   return {docs:[state.category]};
  },
  create:async options=>{
   assert.equal(state.active,true);
   assert.equal(options.req.transactionID,'tx');
   calls.push(options.collection);
   if(options.collection==='enquiries')saved.push({...options.data,id:1});
   return {...options.data,id:1};
  },
 };
 return {payload,calls,saved,state};
}

test('withdrawal between product preflight and the transaction rolls the new enquiry back',async()=>{
 for(const withdraw of [
  state=>{state.product._status='draft';},
  state=>{state.product.rightsConfirmed=false;},
  state=>{state.category.name={en:'Gauges',ar:''};},
 ]){
  const {payload,calls,saved,state}=fixture();
  await assert.rejects(submitEnquiry(payload,input(),toPublicCatalogue([product],[category]),undefined,async()=>{
   assert.equal(state.active,false);
   withdraw(state);
  }),EnquiryInputError);
  assert.deepEqual(calls,['begin','products lock','categories lock','products read','categories read','rollback']);
  assert.deepEqual(saved,[]);
 }
});

test('takes the current locked snapshot and returns an accepted retry even after withdrawal',async()=>{
 const {payload,calls,saved,state}=fixture(),request=input();
 const catalogue=toPublicCatalogue([product],[category]);
 const result=await submitEnquiry(payload,request,catalogue,undefined,async()=>{state.product.model='G11-updated';});
 assert.equal(saved[0].items[0].model,'G11-updated');
 assert.deepEqual(calls,['begin','products lock','categories lock','products read','categories read','enquiries','notifications','commit']);
 state.product._status='draft';
 assert.deepEqual(await submitEnquiry(payload,request,{source:'cms',products:[],categories:[]},undefined,
  ()=>assert.fail('a replay must bypass new-request admission')),{reference:result.reference,repeated:true});
 assert.equal(calls.filter(call=>call==='begin').length,1);
});

test('removing a connection option before the lock rejects the old selection',async()=>{
 const {payload,calls,saved,state}=fixture(),request=input();
 const option={id:'back',name:{en:'Back',ar:'خلفي'}};
 const details={manufacturer:'WIKA',image:{src:'/images/products/p.webp',width:600,height:800,
  alt:{en:'Gauge',ar:'مقياس'},sourceUrl:'https://example.invalid/gauge'},
  specifications:[],availability:'in-stock',availabilityReportedAt:'2026-01-01',datasheets:[],options:[option]};
 request.lines[0].optionId=option.id;
 const catalogue=toPublicCatalogue([{...product,catalogueDetails:details}],[category]);
 await assert.rejects(submitEnquiry(payload,request,catalogue,undefined,async()=>{
  state.product.catalogueDetails={...details,options:undefined};
 }),EnquiryOptionError);
 assert.deepEqual(calls,['begin','products lock','categories lock','products read','categories read','rollback']);
 assert.deepEqual(saved,[]);
});
