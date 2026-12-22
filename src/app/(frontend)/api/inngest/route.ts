import {createDeliveryScheduler} from '@/lib/delivery-scheduler';
import {runScheduledMailDelivery} from '@/lib/delivery-runtime';

export const dynamic='force-dynamic';
export const maxDuration=60;
export const {GET,POST,PUT}=createDeliveryScheduler(process.env,runScheduledMailDelivery);
export const HEAD=()=>new Response(null,{status:405,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
