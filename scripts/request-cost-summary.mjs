import {spawnSync} from 'node:child_process';
const cli=process.argv[2];
if(!cli)throw new Error('Pass the installed Vercel CLI entry point.');
const result=spawnSync(process.execPath,[cli,'logs','requests','--environment','production','--since','24h','--limit','2000','--json'],{encoding:'utf8',timeout:60000,maxBuffer:12*1024*1024});
if(result.status!==0){const diagnostic=`${result.stderr}\n${result.stdout}`;console.log(JSON.stringify({available:false,reason:'Request log access unavailable; raw diagnostics withheld.',requiresUpgrade:/upgrade|pro plan|paid plan/i.test(diagnostic),authentication:/unauthorized|forbidden|sign in|login|token.*expired/i.test(diagnostic),unsupported:/unknown|unsupported|not available/i.test(diagnostic),timedOut:result.error?.code==='ETIMEDOUT'}));process.exit(1);}
const groups={};let records=0,unclassified=0,malformed=0;
for(const line of result.stdout.split('\n')){
 if(!line.trim())continue;
 let entry;try{entry=JSON.parse(line);}catch{malformed++;continue;}
 if(!entry||typeof entry!=='object'||Array.isArray(entry)){malformed++;continue;}
 const data=entry.data??entry.record??entry;
 if(!data||typeof data!=='object'||Array.isArray(data)){malformed++;continue;}
 const path=data.requestPath??data.path;
 if(typeof path!=='string'){unclassified++;continue;}
 const group=path.startsWith('/api/inngest')?'delivery':path.startsWith('/api/product-interest')?'product-analytics':path.startsWith('/api/staff')||path.startsWith('/staff')?'staff':path.startsWith('/admin')?'cms-admin':path.startsWith('/api')?'other-api':/^\/(en|ar)(\/|$)/.test(path)?'public-pages':'other';
 groups[group]=(groups[group]??0)+1;records++;
}
if(malformed||records===0){console.log(JSON.stringify({available:false,reason:'No verifiable request sample; do not interpret as zero traffic.',malformed,unclassified}));process.exit(1);}
console.log(JSON.stringify({available:true,capturedAt:new Date().toISOString(),window:'24h',sampleLimit:2000,records,groups,unclassified,malformed,completeWindow:false,note:'Bounded sample, not an invoice allocation. No URLs, IPs, query strings or log messages retained.'},null,2));
