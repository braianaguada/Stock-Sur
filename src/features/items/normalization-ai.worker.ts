import { env, pipeline } from "@huggingface/transformers";
import { CHARACTERISTIC_CATEGORY_OPTIONS } from "./characteristics";

// Model weights are public static assets ONLY. Catalog strings are passed to ONNX
// in this worker. No Hosted Inference / token / external provider request is made.
const MODEL = "Xenova/multilingual-e5-small";
const REVISION = "761b726dd34fb83930e26aab4e9ac3899aa1fa78";
const scope = self as unknown as {
  addEventListener(name: "message",listener: (event: MessageEvent<{source:string}>)=>void): void;
  postMessage(message: unknown): void;
};
env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;
function dot(a:number[],b:number[]) {
  return a.reduce((sum,x,i)=>sum+x*(b[i]??0),0);
}
scope.addEventListener("message", async ({data})=>{
  if(typeof data?.source!=="string"||!data.source.trim()||data.source.length>600) {
    scope.postMessage({type:"error",message:"Texto de producto inválido"});return;
  }
  try {
    const extractor=await pipeline("feature-extraction",MODEL,{
      device:"wasm",dtype:"q8",revision:REVISION,
      progress_callback:info=>{
        if(info.status==="progress") scope.postMessage({type:"progress",progress:Math.max(0,Math.min(100,Math.round(info.progress))),file:info.file});
        else if(info.status==="ready") scope.postMessage({type:"progress",progress:100,file:"modelo"});
      },
    });
    try {
      const inputs=["query: "+data.source,...CHARACTERISTIC_CATEGORY_OPTIONS.map(x=>"passage: "+x.category+" "+x.description)];
      const tensor=await extractor(inputs,{pooling:"mean",normalize:true});
      const vectors=tensor.tolist() as unknown as number[][];
      if(!Array.isArray(vectors)||vectors.length!==inputs.length||!vectors.every(v=>Array.isArray(v)&&v.length>0&&v.every(Number.isFinite))) throw new Error("Vectores no disponibles");
      const ranks=CHARACTERISTIC_CATEGORY_OPTIONS.map((x,index)=>({category:x.category,score:dot(vectors[0],vectors[index+1])}))
        .sort((a,b)=>b.score-a.score);
      // Classification is only a reviewable template hint, not a fact or percent confidence.
      scope.postMessage({type:"result",categories:ranks.slice(0,2).map(x=>x.category),evidence:data.source});
    } finally { await extractor.dispose(); }
  } catch {
    scope.postMessage({type:"error",message:"No se pudo cargar o ejecutar el modelo local. Podés seguir con las reglas rápidas sin IA."});
  }
});

