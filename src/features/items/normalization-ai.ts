export type LocalCategorySuggestion = { categories: string[]; evidence: string };
export type LocalSuggestionProgress = { progress: number; file: string };
export const LOCAL_AI_DOWNLOAD_LABEL = "Modelo multilingüe, descarga inicial aproximada de 118 MB más archivos auxiliares. Se ejecuta en este dispositivo.";
export function supportsLocalSuggestions() {
  const memory=(typeof navigator!=="undefined"?navigator as Navigator & {deviceMemory?:number}:undefined)?.deviceMemory;
  return typeof Worker !== "undefined" && typeof WebAssembly !== "undefined" && (memory===undefined||memory>=2);
}
/** Call only after an explicit user action authorizing the local model download. */
export function runLocalCategorySuggestion(source:string,options:{signal:AbortSignal;onProgress?:(progress:LocalSuggestionProgress)=>void}):Promise<LocalCategorySuggestion> {
  if(!supportsLocalSuggestions()) return Promise.reject(new Error("Este dispositivo no admite la IA local; usá las sugerencias rápidas."));
  if(options.signal.aborted) return Promise.reject(new Error("Cancelado"));
  const input=source.trim().slice(0,600);
  if(!input) return Promise.reject(new Error("Ingresá un nombre de producto"));
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL("./normalization-ai.worker.ts",import.meta.url),{type:"module"});
    const timeout=setTimeout(()=>finish(new Error("La descarga o inferencia tardó demasiado. Continuá sin IA local.")),180_000);
    const abort=()=>finish(new Error("Cancelado"));
    function finish(error?:Error,result?:LocalCategorySuggestion) {
      clearTimeout(timeout);options.signal.removeEventListener("abort",abort);worker.terminate();
      if(error)reject(error);else if(result)resolve(result);else reject(new Error("Sin sugerencia"));
    }
    options.signal.addEventListener("abort",abort,{once:true});
    worker.onerror=()=>finish(new Error("No se pudo iniciar la IA local; las reglas rápidas siguen disponibles."));
    worker.onmessage=({data}:MessageEvent)=>{
      if(data?.type==="progress") {
        options.onProgress?.({progress:Math.max(0,Math.min(100,Number(data.progress)||0)),file:typeof data.file==="string"?data.file:"modelo"});
      } else if(data?.type==="result"&&Array.isArray(data.categories)&&data.categories.every((x:unknown)=>typeof x==="string")&&data.evidence===input) {
        finish(undefined,{categories:data.categories,evidence:input});
      } else if(data?.type==="error") {finish(new Error(typeof data.message==="string"?data.message:"No se pudo ejecutar la IA local"));}
    };
    worker.postMessage({source:input});
  });
}

