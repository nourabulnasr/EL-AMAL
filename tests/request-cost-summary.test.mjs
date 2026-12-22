import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('../scripts/request-cost-summary.mjs',import.meta.url));
function run(output){
 const dir=mkdtempSync(join(tmpdir(),'el-amal-log-test-'));
 try{
  const cli=join(dir,'synthetic-cli.cjs');writeFileSync(cli,`process.stdout.write(${JSON.stringify(output)});`);
  const result=spawnSync(process.execPath,[script,cli],{encoding:'utf8'});
  return {status:result.status,stdout:result.stdout,data:JSON.parse(result.stdout)};
 }finally{rmSync(dir,{recursive:true,force:true});}
}
test('unreadable or absent log output never becomes zero traffic',()=>{
 for(const output of ['not-json\n','null\n','',JSON.stringify({type:'summary'})]){
  const result=run(output);assert.equal(result.status,1);assert.equal(result.data.available,false);
 }
});
test('request summaries retain categories while excluding identifying paths and query strings',()=>{
 const result=run(JSON.stringify({data:{requestPath:'/api/product-interest?private=synthetic',clientIp:'private-address'}})+'\n'+JSON.stringify({type:'summary'})+'\n');
 assert.equal(result.status,0);assert.deepEqual(result.data.groups,{'product-analytics':1});assert.equal(result.data.completeWindow,false);
 assert.equal(result.stdout.includes('synthetic'),false);assert.equal(result.stdout.includes('private-address'),false);
});
