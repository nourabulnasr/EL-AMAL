import 'server-only';
import {createHash} from 'node:crypto';
import {revalidatePath,revalidateTag} from 'next/cache';

export function publicCatalogueTag(){
 const namespace=createHash('sha256').update(JSON.stringify([
  process.env.DATABASE_URL,process.env.VERCEL_GIT_COMMIT_SHA??'local',
 ])).digest('hex');
 return `public-catalogue-v2:${namespace}`;
}

export async function invalidateCatalogueAfterMutation(method:string,slug:string[],response:Response){
 if((slug[0]!=='products'&&slug[0]!=='categories')||slug[1]==='access')return;
 if(!['POST','PATCH','PUT','DELETE'].includes(method))return;
 if(!response.ok){
  // The bulk endpoints can commit documents even when some items fail.
  if(response.status!==400||slug.length!==1||!['PATCH','DELETE'].includes(method))return;
  const result=await response.clone().json().catch(()=>null);
  if(!Array.isArray(result?.docs)||!result.docs.length||!Array.isArray(result?.errors)||!result.errors.length)return;
 }
 revalidateTag(publicCatalogueTag(),{expire:0});
 // The public shell includes the basket's catalogue on every page. Invalidate
 // rendered pages too; private staff/API responses remain uncached.
 revalidatePath('/(site)/[locale]','layout');
 revalidatePath('/sitemap.xml');
}
