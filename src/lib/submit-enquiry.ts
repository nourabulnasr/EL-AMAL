import {randomUUID} from 'node:crypto';
import type {Payload,PayloadRequest} from 'payload';
import {toPublicCatalogue,type Catalogue} from './public-catalogue.ts';
import {parseEnquiry,enquiryFingerprint,snapshotItems,EnquiryConflictError,EnquiryInputError,type EnquiryInput} from './enquiries.ts';
import {enqueueInitialVerification} from './verification-outbox.ts';
import type {VerificationSettings} from './verification-message.ts';
import {sql,type PostgresAdapter} from '@payloadcms/db-postgres';
import {assertQueueCapacity} from './queue-capacity.ts';
import {notificationKey} from './notification-key.ts';

type EnquirySession=Pick<PostgresAdapter['drizzle'],'execute'>;

async function snapshotCurrentCmsItems(payload:Payload,session:EnquirySession,req:Partial<PayloadRequest>,lines:EnquiryInput['lines']){
  const unavailable=()=>new EnquiryInputError('A requested product is no longer available');
  const productIds=[...new Set(lines.map(line=>Number(/^cms-([1-9]\d*)$/.exec(line.productId)?.[1])))];
  if(productIds.some(id=>!Number.isInteger(id)||id>2147483647))throw unavailable();

  // Lock in ID order and hold both publication records until the enquiry commits.
  const products=await session.execute<{id:number;category_id:number|null}>(sql`
    SELECT id,category_id FROM products WHERE id IN (${sql.join(productIds.map(id=>sql`${id}`),sql`, `)})
    ORDER BY id FOR SHARE`);
  if(products.rows.length!==productIds.length||products.rows.some(row=>row.category_id===null))throw unavailable();
  const categoryIds=[...new Set(products.rows.flatMap(row=>row.category_id===null?[]:[row.category_id]))];
  const categories=await session.execute(sql`
    SELECT id FROM categories WHERE id IN (${sql.join(categoryIds.map(id=>sql`${id}`),sql`, `)})
    ORDER BY id FOR SHARE`);
  if(categories.rows.length!==categoryIds.length)throw unavailable();

  const currentProducts=await payload.find({collection:'products',overrideAccess:true,draft:false,depth:0,req,
    limit:productIds.length,where:{id:{in:productIds}},select:{model:true,category:true,name:true,description:true,
      _status:true,sourceRef:true,reviewedBy:true,reviewedAt:true,rightsConfirmed:true,catalogueDetails:true}});
  const currentCategories=await payload.find({collection:'categories',overrideAccess:true,depth:0,req,
    limit:categoryIds.length,where:{id:{in:categoryIds}},select:{key:true,name:true,description:true}});
  return snapshotItems(lines,toPublicCatalogue(currentProducts.docs,currentCategories.docs).products);
}

// Trusted server service only. Never accept product descriptions or status from a caller.
export async function submitEnquiry(payload:Payload,raw:unknown,catalogue:Catalogue,verification?:VerificationSettings,beforeCreate?:()=>Promise<void>) {
  const input=parseEnquiry(raw);
  const fingerprint=enquiryFingerprint(input,catalogue.source);
  const existing=async()=>{
    const result=await payload.find({collection:'enquiries',overrideAccess:true,depth:0,limit:1,where:{requestKey:{equals:input.requestKey}}});
    const record=result.docs[0];
    if(!record)return null;
    if(record.fingerprint!==fingerprint)throw new EnquiryConflictError('This request key was already used for different details');
    return {reference:record.reference,repeated:true};
  };
  const previous=await existing();
  if(previous)return previous;
  let items=input.manual?[{productId:'customer-specified',model:input.manual.model,quantity:input.manual.quantity,range:input.manual.range,nameEn:'Customer-specified model — technical review required',nameAr:'طراز حدده العميل — يتطلب مراجعة فنية'}]:snapshotItems(input.lines,catalogue.products);
  // Existing retries resolve before catalogue changes or new-request quotas are considered.
  if(beforeCreate)await beforeCreate();
  const transactionID=await payload.db.beginTransaction();
  if(transactionID===null)throw new Error('Enquiry persistence requires transactions');
  const req={transactionID};
  try {
    if(catalogue.source==='cms'){
      // The lock and count live in Payload's exact transaction, never a pool query.
      // This project uses the PostgreSQL adapter. Payload's base session type is
      // unknown; narrow only this adapter-specific execution boundary.
      const session=payload.db.sessions?.[String(transactionID)]?.db as EnquirySession|undefined;
      if(!session||typeof session.execute!=='function')throw new Error('Queue admission requires an active PostgreSQL transaction');
      if(input.lines.length)items=await snapshotCurrentCmsItems(payload,session,req,input.lines);
      await assertQueueCapacity(async statement=>session.execute(sql.raw(statement)));
    }
    const record=await payload.create({collection:'enquiries',overrideAccess:true,depth:0,req,data:{
      reference:`EA-${randomUUID()}`,requestKey:input.requestKey,fingerprint,locale:input.locale,source:catalogue.source,
      ...input.contact,items,requestKind:input.quotation?'quotation':'products',status:'new',verificationStatus:'unverified',deliveryStatus:'not-configured',
    }});
    // File-based requests queue their staff notification only after files are finalized.
    if(!input.quotation)await payload.create({collection:'notifications',overrideAccess:true,depth:0,req,data:{
      enquiry:record.id,reference:record.reference,deliveryKey:notificationKey(record.reference),
      recipient:process.env.ENQUIRY_NOTIFICATION_TO||'elamal4supplies@gmail.com',source:catalogue.source,
      status:catalogue.source==='demo'?'disabled':'pending',attempts:0,nextAttemptAt:new Date().toISOString(),
    }});
    if(verification)await enqueueInitialVerification(payload,record,verification,req);
    await payload.db.commitTransaction(transactionID);
    return {reference:record.reference,repeated:false};
  }catch(error){
    await payload.db.rollbackTransaction(transactionID);
    // The unique database constraint also covers simultaneous identical requests.
    const raced=await existing();
    if(raced)return raced;
    throw error;
  }
}
