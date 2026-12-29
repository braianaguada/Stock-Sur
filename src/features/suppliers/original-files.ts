
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { reviewedImportRpc } from "@/features/imports/reviewedImportApi";

const BUCKET="supplier-catalog-originals";
export const SUPPLIER_ORIGINAL_MAX_BYTES=20*1024*1024;
const mimeByExtension:Record<string,string>={pdf:"application/pdf",xls:"application/vnd.ms-excel",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",csv:"text/csv",txt:"text/plain",tsv:"text/tab-separated-values"};
const shaSchema=z.string().regex(/^[a-f0-9]{64}$/);
const reservationSchema=z.object({original_id:z.string().uuid(),object_path:z.string(),uploaded:z.boolean()});
const manifestSchema=z.array(z.object({supplier_document_id:z.string().uuid(),byte_size:z.number().int().positive().max(SUPPLIER_ORIGINAL_MAX_BYTES),mime_type:z.string(),declared_sha256:shaSchema}));
const originalSchema=z.object({object_path:z.string(),file_name:z.string(),byte_size:z.number().int().positive().max(SUPPLIER_ORIGINAL_MAX_BYTES),declared_sha256:shaSchema,mime_type:z.string()});
type Reservation = {original_id:string;object_path:string;uploaded:boolean};
export type OriginalDigest={sha256:string;size:number;mime:string;fileName:string};
async function sha256Bytes(bytes:ArrayBuffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),byte=>byte.toString(16).padStart(2,"0")).join("");
}
const unsafeFileCharacter=(character:string)=>character.charCodeAt(0)<32||character==="/"||character===String.fromCharCode(92);
export function validateOriginalFile(file:Pick<File,"name"|"size">) {
  const mime=mimeByExtension[file.name.split(".").pop()?.toLowerCase()??""];
  if(!mime||file.name.length>240||!file.name.trim()||Array.from(file.name).some(unsafeFileCharacter))throw new Error("Formato o nombre de archivo no admitido.");
  if(!Number.isSafeInteger(file.size)||file.size<1||file.size>SUPPLIER_ORIGINAL_MAX_BYTES)throw new Error("El original debe pesar entre 1 byte y 20 MB. Dividí o comprimí la lista antes de importarla.");
  return mime;
}
export async function digestSupplierOriginal(file:File):Promise<OriginalDigest> {
  const mime=validateOriginalFile(file);
  return {sha256:await sha256Bytes(await file.arrayBuffer()),size:file.size,mime,fileName:file.name};
}
export function matchesReviewedOriginal(reviewed:OriginalDigest,current:OriginalDigest) {
  return reviewed.sha256===current.sha256&&reviewed.size===current.size&&reviewed.fileName===current.fileName&&reviewed.mime===current.mime;
}
async function reserve(companyId:string,supplierId:string,digest:OriginalDigest):Promise<Reservation> {
  const raw=await reviewedImportRpc<unknown>("reserve_supplier_catalog_original",{p_company_id:companyId,p_supplier_id:supplierId,p_sha256:digest.sha256,p_byte_size:digest.size,p_mime_type:digest.mime,p_file_name:digest.fileName});
  const parsed=reservationSchema.parse(raw);
  const expected=`${companyId}/${supplierId}/${digest.sha256}`;
  if(parsed.object_path!==expected)throw new Error("La reserva no corresponde al archivo revisado.");
  return {original_id:parsed.original_id!,object_path:parsed.object_path!,uploaded:parsed.uploaded!};
}
async function checkBytes(blob:Blob,digest:{sha256:string;size:number}) {
  if(blob.size!==digest.size||await sha256Bytes(await blob.arrayBuffer())!==digest.sha256)
    throw new Error("El archivo almacenado no coincide con la huella revisada. No se usará ni se reemplazará automáticamente.");
}
export async function uploadReviewedSupplierOriginal(companyId:string,supplierId:string,file:File,reviewed:OriginalDigest) {
  const current=await digestSupplierOriginal(file);
  if(!matchesReviewedOriginal(reviewed,current))throw new Error("El archivo cambió después de revisar el listado. Prepará una revisión nueva.");
  const reserved=await reserve(companyId,supplierId,current);
  if(reserved.uploaded) {
    const {data,error}=await supabase.storage.from(BUCKET).download(reserved.object_path);
    if(error||!data)throw new Error("No pudimos verificar el original reservado. Reintentá antes de archivar.");
    await checkBytes(data,current);
    return reserved.original_id;
  }
  // Never upsert. A lost response may hide a committed upload; consult the
  // same reservation and verify its bytes before any retry.
  let uploadError=false;
  try{const upload=await supabase.storage.from(BUCKET).upload(reserved.object_path,file,{contentType:current.mime,upsert:false});uploadError=Boolean(upload.error);}catch{uploadError=true;}
  const confirmed=await reserve(companyId,supplierId,current);
  if(confirmed.original_id!==reserved.original_id||!confirmed.uploaded)throw new Error("No se confirmó la carga completa del original. Reintentá con el mismo archivo.");
  if(uploadError) {
    const {data,error}=await supabase.storage.from(BUCKET).download(confirmed.object_path);
    if(error||!data)throw new Error("No se pudo recuperar el original subido. Consultá el mismo archivo nuevamente.");
    await checkBytes(data,current);
  }
  return confirmed.original_id;
}
export async function listSupplierOriginals(companyId:string,supplierId:string) {
  return manifestSchema.parse(await reviewedImportRpc<unknown>("list_supplier_catalog_originals",{p_company_id:companyId,p_supplier_id:supplierId}));
}
export async function downloadSupplierOriginal(companyId:string,documentId:string) {
  const raw=await reviewedImportRpc<unknown>("get_supplier_catalog_original",{p_company_id:companyId,p_document_id:documentId});
  if(raw==null)throw new Error("Esta versión no tiene un archivo original disponible.");
  const metadata=originalSchema.parse(raw);
  if(!metadata.object_path!.startsWith(companyId+"/"))throw new Error("El original no pertenece a la empresa seleccionada.");
  const {data,error}=await supabase.storage.from(BUCKET).download(metadata.object_path!);
  if(error||!data)throw new Error("No se pudo descargar el archivo privado.");
  await checkBytes(data,{size:metadata.byte_size!,sha256:metadata.declared_sha256!});
  const url=URL.createObjectURL(data);
  const a=document.createElement("a");
  a.href=url;a.download=Array.from(metadata.file_name!).map(character=>unsafeFileCharacter(character)?"_":character).join("");a.rel="noopener";
  document.body.appendChild(a);a.click();a.remove();
  // Leave URL alive until Chrome/Safari accept the native download.
  window.setTimeout(()=>URL.revokeObjectURL(url),60_000);
}
