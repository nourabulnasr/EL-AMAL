import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import ts from 'typescript';

const source=readFileSync(new URL('../src/components/use-live-report.ts',import.meta.url),'utf8');
const moduleCode=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;

function fixture(){
 let now=0,nextTimer=0,index=0,live,requests=0;
 const timers=new Map(),slots=[];
 const schedule=(run,delay,interval=0)=>{
  const id=++nextTimer;
  timers.set(id,{run,time:now+delay,interval});
  return id;
 };
 const clear=id=>timers.delete(id);
 const window=new EventTarget(),document=new EventTarget();
 document.hidden=false;
 Object.assign(window,{setTimeout:schedule,setInterval:(run,delay)=>schedule(run,delay,delay)});
 const react={
  useState(initial){
   const slot=slots[index++]??={value:initial};
   return [slot.value,value=>{slot.value=value;}];
  },
  useRef(initial){return slots[index++]??={current:initial};},
  useCallback(callback){return (slots[index++]??={callback}).callback;},
  useEffect(effect,deps){
   const slot=slots[index++]??={};
   if(slot.deps?.every((value,i)=>Object.is(value,deps[i])))return;
   slot.deps=deps;
   slot.next=effect;
  },
 };
 class FakeDate extends Date{
  constructor(){super(now);}
  static now(){return now;}
 }
 const sandbox={exports:{},require:()=>react,Date:FakeDate,AbortController,window,document,clearTimeout:clear,clearInterval:clear,
  fetch:async()=>{requests++;return {ok:true,json:async()=>({latest:requests})};},
 };
 runInContext(moduleCode,createContext(sandbox));
 const initial={latest:0};
 const render=()=>{
  index=0;
  live=sandbox.exports.useLiveReport(initial,'/staff/report','initial');
  for(const slot of slots){
   if(!slot.next)continue;
   slot.cleanup?.();
   slot.cleanup=slot.next();
   delete slot.next;
  }
 };
 const advance=async target=>{
  for(;;){
   const next=[...timers].filter(([,timer])=>timer.time<=target).sort((a,b)=>a[1].time-b[1].time)[0];
   if(!next)break;
   const [id,timer]=next;
   now=timer.time;
   if(timer.interval)timer.time+=timer.interval;
   else timers.delete(id);
   timer.run();
   await new Promise(resolve=>setImmediate(resolve));
   render();
  }
  now=target;
 };
 const dispatch=(target,type,trusted)=>{
  const event=new Event(type);
  if(trusted)Object.defineProperty(event,'isTrusted',{value:true});
  target.dispatchEvent(event);
 };
 render();
 return {
  advance,render,get live(){return live;},get requests(){return requests;},get timers(){return timers.size;},
  activity:(type,trusted=true)=>dispatch(window,type,trusted),
  visibility:hidden=>{document.hidden=hidden;dispatch(document,'visibilitychange');},
 };
}

test('trusted report activity extends automatic polling and the idle deadline unchecks the control',async()=>{
 const f=fixture();
 await f.advance(30_000);
 assert.equal(f.requests,1);
 await f.advance(290_000);
 f.activity('keydown');
 await f.advance(300_000);
 assert.equal(f.requests,10);
 assert.equal(f.live.automatic,true);
 await f.advance(580_000);
 f.activity('pointerdown',false);
 f.activity('pointermove');
 await f.advance(590_000);
 assert.equal(f.live.automatic,false);
 const requests=f.requests;
 await f.advance(900_000);
 assert.equal(f.requests,requests);
 assert.equal(f.timers,0);
});

test('visibility pauses polling and cannot restart a report that became idle while hidden',async()=>{
 const f=fixture();
 await f.advance(30_000);
 f.visibility(true);
 await f.advance(60_000);
 assert.equal(f.requests,1);
 f.visibility(false);
 await f.advance(60_001);
 assert.equal(f.requests,2);
 f.visibility(true);
 await f.advance(300_000);
 f.visibility(false);
 assert.equal(f.live.automatic,false);
 assert.equal(f.requests,2);
});

test('manual refresh resets activity and remains available after automatic polling stops',async()=>{
 const f=fixture();
 await f.advance(295_000);
 await f.live.refresh();
 f.render();
 await f.advance(300_000);
 assert.equal(f.live.automatic,true);
 await f.advance(595_000);
 assert.equal(f.live.automatic,false);
 const requests=f.requests;
 await f.live.refresh();
 f.render();
 assert.equal(f.requests,requests+1);
 assert.equal(f.live.automatic,false);
 f.live.setAutomatic(true);
 f.render();
 await f.advance(625_000);
 assert.equal(f.live.automatic,true);
 assert.equal(f.requests,requests+2);
});
