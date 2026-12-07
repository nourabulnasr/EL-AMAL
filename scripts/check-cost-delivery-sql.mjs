import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import pg from 'pg';
import {claimDeliveryLease,completeDeliveryLease,completeMaintenanceLease,nextDeliveryAttempt} from '../src/lib/delivery-store.ts';

// Run from the primary project root with its explicit development environment.
// Temporary tables shadow all referenced application tables and vanish on disconnect.
let pool,client;
try{
 const development=parseEnv(readFileSync('.env.local','utf8'));
 const production=parseEnv(readFileSync('.env.hosted.local','utf8'));
 const host=value=>new URL(value).hostname.replace('-pooler.','.');
 if(!development.DATABASE_URL||process.env.DATABASE_URL!==development.DATABASE_URL||!production.DATABASE_URL||host(development.DATABASE_URL)===host(production.DATABASE_URL))throw new Error('Explicit isolated development database required.');
 pool=new pg.Pool({connectionString:development.DATABASE_URL,max:1,connectionTimeoutMillis:10000});
 client=await pool.connect();
 await client.query('BEGIN');
 await client.query("SET LOCAL statement_timeout='10s'");
 await client.query(`CREATE TEMP TABLE delivery_operations(id serial,key text UNIQUE,lease_token text,lease_expires_at timestamptz,last_started_at timestamptz,created_at timestamptz,updated_at timestamptz,last_completed_at timestamptz,last_success_at timestamptz,last_outcome text,processed int,failures int,verification_pending int,notification_pending int,oldest_pending_at timestamptz);
 CREATE TEMP TABLE enquiries(id int,source text,verification_status text,verified_at timestamptz,request_kind text,quotation_submitted_at timestamptz);
 CREATE TEMP TABLE verification_emails(id int,enquiry_id int,status text,attempts int,next_attempt_at timestamptz,lease_expires_at timestamptz,expires_at timestamptz,created_at timestamptz);
 CREATE TEMP TABLE notifications(id int,enquiry_id int,source text,status text,attempts int,next_attempt_at timestamptz,lease_expires_at timestamptz,created_at timestamptz);`);
 const relations=(await client.query("SELECT count(*)::int AS count FROM pg_class WHERE oid=ANY(ARRAY['delivery_operations'::regclass,'enquiries'::regclass,'verification_emails'::regclass,'notifications'::regclass]) AND relpersistence='t'")).rows[0];
 assert.equal(relations.count,4);
 await client.query('SET LOCAL search_path TO pg_temp,pg_catalog');
 const payload={db:{pool:client}};
 const mail=await claimDeliveryLease(payload);assert.ok(mail);
 assert.equal(await claimDeliveryLease(payload),null);
 const housekeeping=await claimDeliveryLease(payload,'maintenance');assert.ok(housekeeping);
 assert.equal(await completeMaintenanceLease(payload,housekeeping,'maintenance'),true);
 assert.equal((await client.query("SELECT last_success_at FROM delivery_operations WHERE key='delivery'")).rows[0].last_success_at,null);
 assert.equal(await nextDeliveryAttempt(payload),null);
 await client.query("INSERT INTO enquiries VALUES(1,'cms','unverified',NULL,'products',NULL); INSERT INTO verification_emails VALUES(1,1,'pending',0,now()+interval '2 minutes',NULL,now()+interval '1 hour',now())");
 const next=await nextDeliveryAttempt(payload);assert.ok(Date.parse(next)>Date.now());
 await client.query("UPDATE verification_emails SET expires_at=now()+interval '20 seconds'");
 assert.equal(await nextDeliveryAttempt(payload),null,'An almost-expired confirmation is not scheduled for delivery');
 assert.equal(await completeDeliveryLease(payload,'delivery',mail,{outcome:'complete',processed:0,accepted:0,failures:0}),true);
 console.log('Development temporary-table SQL checks passed: independent leases, maintenance health isolation, retry eligibility and expiry boundaries. No provider or customer records used.');
}catch{console.error('Development SQL check failed; sensitive diagnostics withheld.');process.exitCode=1;}
finally{
 if(client){
  try{await client.query('ROLLBACK');}catch{console.error('Development test rollback failed; sensitive diagnostics withheld.');process.exitCode=1;}
  client.release();
 }
 await pool?.end();
}
