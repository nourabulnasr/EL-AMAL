import {cmsEnabled} from './cms-runtime';
import {verificationHandlers} from './verification-http';
import {requestLimitKey,allowRequest} from './request-limits';
import {issueVerification,confirmVerification} from './enquiry-verification';
import {createAttachmentGrant} from './enquiry-attachments';
import {wakeDeliveryAfterCommit} from './delivery-runtime';
async function cms(){const [{getPayload},{default:config}]=await Promise.all([import('payload'),import('@/payload.config')]);return getPayload({config});}
export const handlers=verificationHandlers({enabled:()=>cmsEnabled(),
 authenticate:async headers=>(await(await cms()).auth({headers})).user,
 allow:async(headers,scope)=>allowRequest(await cms(),requestLimitKey(headers,scope)),
 // This HTTP issuer is strictly for demo requests. Customer issuance is server-only.
 issue:async reference=>issueVerification(await cms(),reference,'demo'),
 confirm:async token=>{
  const result=await wakeDeliveryAfterCommit(async()=>confirmVerification(await cms(),token),
   value=>value?.mode==='customer'&&value.newlyConfirmed);
  return result?{reference:result.reference,mode:result.mode,requestKind:result.requestKind}:null;
 },
 attachmentGrant:(reference,kind)=>(kind==='quotation'?process.env.ENQUIRY_QUOTATIONS_ENABLED:process.env.ENQUIRY_PHOTOS_ENABLED)==='true'?createAttachmentGrant(reference,process.env.PAYLOAD_SECRET!):undefined,
});
