import 'server-only';
import {cache} from 'react';
import {unstable_cache} from 'next/cache';
import {products,categories} from '@/content/catalogue';
import {publicCatalogueTag} from './catalogue-cache';
import {cmsEnabled} from './cms-runtime';
import {catalogueSource,toPublicCatalogue,type Catalogue} from './public-catalogue';
import {readCatalogueRecords} from './read-catalogue-records';

async function readPublishedCatalogue():Promise<Catalogue>{
 const [{getPayload},{default:config}]=await Promise.all([import('payload'),import('@/payload.config')]);
 const payload=await getPayload({config});
 const [productDocs,categoryDocs]=await readCatalogueRecords(
  page=>payload.find({collection:'products',overrideAccess:true,draft:false,
   where:{_status:{equals:'published'}},depth:0,limit:200,page,sort:'id',
   select:{model:true,category:true,name:true,description:true,_status:true,sourceRef:true,
    reviewedBy:true,reviewedAt:true,rightsConfirmed:true,catalogueDetails:true,instrumentType:true,
    applications:true,datasheetUrl:true}}),
  page=>payload.find({collection:'categories',overrideAccess:true,depth:0,limit:200,page,sort:'id',
   select:{key:true,name:true,description:true}}),
 );
 return toPublicCatalogue(productDocs,categoryDocs);
}

export async function loadFreshCatalogue():Promise<Catalogue>{
 if(catalogueSource(process.env.CATALOGUE_SOURCE)==='demo')return {source:'demo',products,categories};
 if(!cmsEnabled())throw new Error('CMS catalogue requires configured CMS access');
 return readPublishedCatalogue();
}

export const loadCatalogue=cache(async ():Promise<Catalogue>=>{
 if(catalogueSource(process.env.CATALOGUE_SOURCE)==='demo')return {source:'demo',products,categories};
 if(!cmsEnabled())throw new Error('CMS catalogue requires configured CMS access');
 const tag=publicCatalogueTag();
 // A cold render reads a new snapshot at each fifteen-minute boundary.
 // Rendered ISR pages can serve stale content while regenerating; normal CMS
 // commits expire both layers. RFQ admission never uses this display cache.
 const bucket=Math.floor(Date.now()/900_000);
 return unstable_cache(readPublishedCatalogue,[tag,String(bucket)],{tags:[tag],revalidate:900})();
});
