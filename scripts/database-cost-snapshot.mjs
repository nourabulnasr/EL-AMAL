// One-off, read-only diagnostic. No query text, credentials or customer records leave PostgreSQL.
import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:10000,application_name:'el-amal-cost-audit'});
const snapshot={capturedAt:new Date().toISOString()};
let client;
try{
 client=await pool.connect();
 await client.query('BEGIN READ ONLY');
 await client.query("SET LOCAL statement_timeout='5s'");
 snapshot.database=(await client.query('SELECT pg_database_size(current_database())::text AS bytes')).rows[0];
 snapshot.activity=(await client.query(`SELECT state,count(*)::int AS connections,
 coalesce(max(extract(epoch FROM now()-xact_start)) FILTER (WHERE state='idle in transaction'),0)::float8 AS longest_idle_transaction_seconds
 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() GROUP BY state`)).rows;
 snapshot.tableStatistics=(await client.query('SELECT relname,n_live_tup,n_dead_tup,seq_scan,idx_scan FROM pg_stat_user_tables WHERE relname=ANY($1::text[]) ORDER BY relname',[
  ['products','categories','notifications','verification_emails','product_interest','request_limits'],
 ])).rows;
 snapshot.invalidIndexes=(await client.query('SELECT count(*)::int AS count FROM pg_index WHERE NOT indisvalid')).rows[0];
 snapshot.queues=(await client.query(`SELECT 'verification' AS queue,status::text,count(*)::int AS count FROM verification_emails GROUP BY status
 UNION ALL SELECT 'notification',status::text,count(*)::int FROM notifications WHERE source='cms' GROUP BY status`)).rows;
 snapshot.delivery=(await client.query("SELECT last_outcome,last_started_at,last_completed_at,last_success_at,verification_pending,notification_pending FROM delivery_operations WHERE key='delivery'")).rows[0]??null;
 snapshot.failedNotifications=(await client.query("SELECT count(*)::int AS count,min(created_at) AS oldest,max(created_at) AS newest FROM notifications WHERE source='cms' AND status='failed'")).rows[0];
 const interest=(await client.query("SELECT to_regclass('product_interest') IS NOT NULL AS present")).rows[0].present;
 if(interest)snapshot.analytics=(await client.query("SELECT count(*)::int AS retained_rows,count(*) FILTER (WHERE created_at>=now()-interval '24 hours')::int AS rows_created_last_24h FROM product_interest")).rows[0];
 await client.query('COMMIT');
 // Availability and cumulative totals only: statement text can contain private data.
 const extension=(await client.query("SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_stat_statements') AS installed")).rows[0];
 snapshot.statementStatistics=extension;
 console.log(JSON.stringify(snapshot,null,2));
}catch{
 await client?.query('ROLLBACK').catch(()=>{});
 console.error('Read-only cost snapshot failed; sensitive diagnostic details withheld.');process.exitCode=1;
}finally{client?.release();await pool.end();}
