
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

const PREFIX="stock-sur-supplier-comparison-session:";
export function comparisonSessionScope(identity:string,companyId:string) {
  return PREFIX+encodeURIComponent(identity)+":"+encodeURIComponent(companyId);
}
export function clearOtherComparisonSessions(storage:Storage,keep?:string|null) {
  for(let i=storage.length-1;i>=0;i--) {
    const key=storage.key(i);
    if(key?.startsWith(PREFIX)&&(!keep||!key.startsWith(keep+":")))storage.removeItem(key);
  }
}
/** A dedicated, tab-local comparison draft. Purged on user/company changes;
 * contains chosen list IDs and explicit conversion factors, never costs or contacts. */
export function useComparisonSessionState<T>(scope:string|null,field:string,fallback:T,validate:(value:unknown)=>value is T):[T,Dispatch<SetStateAction<T>>] {
  const key=scope?scope+":"+field:null;
  const read=()=>{
    if(key)try {const raw=sessionStorage.getItem(key);if(raw!==null){const value:unknown=JSON.parse(raw);if(validate(value))return value;}}catch {/* optional persistence */}
    return fallback;
  };
  const guard=useRef(validate);guard.current=validate;
  const [state,setState]=useState(()=>({key,value:read()}));
  const value=state.key===key?state.value:read();
  if(state.key!==key)setState({key,value});
  useEffect(()=>{if(key&&state.key===key)try {if(guard.current(state.value))sessionStorage.setItem(key,JSON.stringify(state.value));else sessionStorage.removeItem(key);}catch{/* optional persistence */}},[key,state]);
  return [value,next=>setState(previous=>({key,value:typeof next==="function"?(next as (v:T)=>T)(previous.key===key?previous.value:value):next}))];
}
