import { loadPdfJs, loadTesseract } from "@/lib/lazy-vendors";
import { parseFlexibleNumber } from "@/lib/importers/catalogImporter";

export type SourceLine = { page:number; text:string };
export type IntakeExtraction = { text:string; lines:SourceLine[]; complete:boolean; pagesRead:number; totalPages:number };
const MAX_PAGES=25, MAX_MS=120000;
export function purchaseEvidenceMime(file:File):"application/pdf"|"image/jpeg"|"image/png"|"image/webp" {
 const ext=file.name.toLowerCase().split(".").pop();
 const mime=file.type || (ext==="pdf"?"application/pdf":ext==="png"?"image/png":ext==="webp"?"image/webp":ext==="jpg"||ext==="jpeg"?"image/jpeg":"");
 if (!["application/pdf","image/jpeg","image/png","image/webp"].includes(mime)||file.size<1||file.size>20*1024*1024) throw new Error("Elegí PDF, JPG, PNG o WEBP de hasta 20 MB.");
 return mime as ReturnType<typeof purchaseEvidenceMime>;
}
export async function evidenceSha256(file:File) {
 const bytes=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}

type Positioned = { str:string; transform:number[] };
function visualRows(items:Positioned[]) {
 const rows:Array<{y:number;cells:Positioned[]}>= [];
 for(const item of [...items].sort((a,b)=>b.transform[5]-a.transform[5]||a.transform[4]-b.transform[4])) {
  const last=rows.at(-1);
  if(last&&Math.abs(last.y-item.transform[5])<=3)last.cells.push(item);
  else rows.push({y:item.transform[5],cells:[item]});
 }
 return rows.map(row=>row.cells.sort((a,b)=>a.transform[4]-b.transform[4]).map(cell=>cell.str.trim()).filter(Boolean).join("  ")).filter(Boolean);
}
/** PDF text layer first. Scanned pages/photos use local Tesseract; no document
 * contents are sent to an AI provider. The time/page cap is disclosed, not silently ignored. */
export async function readPurchaseEvidence(file:File,onProgress:(label:string)=>void=()=>{}):Promise<IntakeExtraction>{
 const mime=purchaseEvidenceMime(file);
 const output:SourceLine[]=[];
 const start=Date.now();
 let worker:Awaited<ReturnType<Awaited<ReturnType<typeof loadTesseract>>["createWorker"]>>|undefined;
 const recognize=async(input:File|HTMLCanvasElement)=>{
  if(!worker){onProgress("Preparando lectura local de texto…");const {createWorker}=await loadTesseract();worker=await createWorker("spa+eng");}
  const result=await worker.recognize(input);
  return result.data.text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 };
 let pagesRead=0,totalPages=1;
 try {
  if(mime!=="application/pdf"){
    const lines=await recognize(file);output.push(...lines.map(text=>({page:1,text})));pagesRead=1;
  }else{
   const {getDocument}=await loadPdfJs();const pdf=await getDocument({data:await file.arrayBuffer()}).promise;
   try {
    totalPages=pdf.numPages;
    for(let pageNumber=1;pageNumber<=Math.min(MAX_PAGES,totalPages);pageNumber++){
     if(Date.now()-start>MAX_MS)break;
     onProgress(`Leyendo página ${pageNumber} de ${totalPages}`);
     const page=await pdf.getPage(pageNumber);
     const content=await page.getTextContent();
     const items=content.items.filter((item):item is typeof item & Positioned=>"str" in item&&Array.isArray(item.transform)).map(item=>({str:item.str,transform:item.transform}));
     let lines=visualRows(items);
     if(lines.join("").replace(/\s+/g,"").length<35){
      const viewport=page.getViewport({scale:2});
      const canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      const context=canvas.getContext("2d");if(!context)throw new Error("No se pudo preparar la página escaneada.");
      await page.render({canvasContext:context,viewport}).promise;
      lines=await recognize(canvas);canvas.width=0;canvas.height=0;
     }
     output.push(...lines.map(text=>({page:pageNumber,text})));pagesRead++;
    }
   }finally{await pdf.destroy();}
  }
 }finally{if(worker)await worker.terminate();}
 const text=output.map(l=>`[P${l.page}] ${l.text}`).join("\n");
 return {text:text.slice(0,200000),lines:output,complete:pagesRead===totalPages&&text.length<=200000,pagesRead,totalPages};
}

export type ArithmeticCandidate={quantity:number;unitCost:number;total:number;description:string;supplierCode:string|null};
/** Conservative OCR proposal, not a confirmed posting: only a visibly coherent
 * quantity × net unit price = total. Totals/IVA/header rows are excluded. */
export function parseReceiptArithmetic(line:string):ArithmeticCandidate|null {
 if (/^\s*(?:subtotal|total|iva|cuit|fecha|remito|factura|saldo|descuento|importe)\b/i.test(line)||/\b(?:subtotal|total general)\b/i.test(line)) return null;
 const matches=[...line.matchAll(/\d[\d.,]*/g)];
 if(matches.length<3)return null;
 const last=matches.slice(-3);const values=last.map(m=>parseFlexibleNumber(m[0]));
 const [qty,cost,total]=values;
 if(qty===null||cost===null||total===null||qty<=0||cost<0||!Number.isFinite(qty*cost)||Math.abs(qty*cost-total)>Math.max(.05,total*.001))return null;
 const desc=line.slice(0,last[0].index).trim().replace(/[$\s]+$/g,"");
 if(!/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(desc))return null;
 const code=desc.split(/\s+/)[0];
 return {quantity:qty,unitCost:cost,total,description:desc,supplierCode:/^[A-Za-z0-9_-]+$/.test(code)&&/\d/.test(code)?code:null};
}

/** Conservative header suggestions. They never confirm document identity. */
export function suggestReceiptHeader(lines:SourceLine[]){
  const head=lines.filter(line=>line.page===1).slice(0,30).map(line=>line.text).join("\n");
  const typeHits=[...new Set([...head.matchAll(/\b(REMITO|FACTURA)\b/gi)].map(m=>m[1].toUpperCase()))];
  const docType=typeHits.length===1?typeHits[0] as "REMITO"|"FACTURA":null;
  const ids=[...new Set([...head.matchAll(/(?:REMITO|FACTURA|COMPROBANTE|N[°º]|NRO\.?|NÚMERO)\s*(?:[ABCX]\s*)?[:#\-]?\s*(\d{3,5}\s*[-–]\s*\d{5,8})\b/gi)].map(m=>m[1].replace(/\s/g,"").replace("–","-")))];
  let date:string|null=null;
  const ds=[...new Set([...head.matchAll(/\bFECHA\s*:?\s*(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})\b/gi)].map(m=>[m[3],m[2].padStart(2,"0"),m[1].padStart(2,"0")].join("-")))];
  if(ds.length===1){const dt=new Date(ds[0]+"T00:00:00Z");if(!Number.isNaN(dt.valueOf())&&dt.toISOString().slice(0,10)===ds[0])date=ds[0];}
  return {documentType:docType,documentNumber:ids.length===1?ids[0]:null,documentDate:date};
}
