'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
const refreshInterval=30_000;
const idleLimit=5*60_000;
const activityEvents=['pointerdown','keydown','wheel','touchstart'] as const;

export function useLiveReport<T>(initial:T,url:string,initialUpdatedAt:string){
  const [data,setData]=useState(initial),[updatedAt,setUpdatedAt]=useState(initialUpdatedAt),[automatic,setAutomaticState]=useState(true),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  const inFlight=useRef(false),active=useRef(true),controller=useRef<AbortController|null>(null);
  const lastActivity=useRef(Date.now());
  const setAutomatic=useCallback((enabled:boolean)=>{
    if(enabled)lastActivity.current=Date.now();
    setAutomaticState(enabled);
  },[]);
  useEffect(()=>{setData(initial);setUpdatedAt(initialUpdatedAt);setError('');},[initial,initialUpdatedAt]);
  const load=useCallback(async()=>{
    if(inFlight.current)return;inFlight.current=true;setLoading(true);
    const abort=new AbortController();controller.current=abort;
    const timeout=window.setTimeout(()=>abort.abort(),15000);
    try{
      const response=await fetch(url,{cache:'no-store',credentials:'same-origin',signal:abort.signal});
      if(!response.ok){if(response.status===403&&active.current)setAutomaticState(false);throw new Error(response.status===403?'Your session or report permission has changed. Sign in again.':'Refresh failed. The table shows the last successful result.');}
      const result=await response.json();if(active.current){setData(result);setUpdatedAt(new Date().toISOString());setError('');}
    }catch(reason){if(active.current)setError(reason instanceof Error&&reason.name!=='AbortError'?reason.message:'Refresh could not finish. The table shows the last successful result.');}
    finally{clearTimeout(timeout);inFlight.current=false;if(active.current)setLoading(false);}
  },[url]);
  const refresh=useCallback(()=>{
    lastActivity.current=Date.now();
    return load();
  },[load]);
  useEffect(()=>{active.current=true;return()=>{active.current=false;controller.current?.abort();};},[]);
  useEffect(()=>{
    if(!automatic)return;
    let idleTimer:number;
    const expired=()=>{
      if(Date.now()-lastActivity.current<idleLimit)return false;
      setAutomaticState(false);
      return true;
    };
    const checkIdle=()=>{
      if(!expired())idleTimer=window.setTimeout(checkIdle,idleLimit-(Date.now()-lastActivity.current));
    };
    const activity=(event:Event)=>{
      if(!event.isTrusted||document.hidden||expired())return;
      lastActivity.current=Date.now();
    };
    const update=()=>{
      if(!expired()&&!document.hidden)void load();
    };
    checkIdle();
    const timer=window.setInterval(update,refreshInterval);
    for(const event of activityEvents)window.addEventListener(event,activity,{passive:true});
    document.addEventListener('visibilitychange',update);
    return()=>{
      clearTimeout(idleTimer);
      clearInterval(timer);
      for(const event of activityEvents)window.removeEventListener(event,activity);
      document.removeEventListener('visibilitychange',update);
    };
  },[automatic,load]);
  return {data,updatedAt,automatic,setAutomatic,error,loading,refresh};
}
