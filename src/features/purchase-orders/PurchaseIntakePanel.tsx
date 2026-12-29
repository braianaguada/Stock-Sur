import { useEffect,useMemo,useRef,useState } from "react";
import { useQuery,useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataState } from "@/components/common/DataState";
import { StatusBadge } from "@/components/common/VisualSystem";
import { AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogHeader,AlertDialogTitle } from "@/components/ui/alert-dialog";
import { invalidatePricingQueries,invalidateStockQueries } from "@/lib/invalidate";
import { purchaseOrderKeys } from "@/features/purchase-orders/hooks";
import { receiptKeys, type ReceiptItem } from "@/features/purchase-orders/receipts";
import type { SupplierPurchaseOrderLine } from "@/features/purchase-orders/types";
import { readPurchaseEvidence,suggestReceiptHeader,type SourceLine } from "./intake-ocr";
import { changeIntakeStatus,confirmPurchaseIntake,getPurchaseIntake,intakeKeys,listPurchaseIntakes,originalPurchaseEvidence,PurchaseIntakeError,reserveAndUploadPurchaseEvidence,savePurchaseReview,suggestPurchaseItems,type PurchaseIntake } from "./intake-api";
import { directIntakeDrafts,emptyDraft,fromReview,orderIntakeDrafts,toReview,validateIntakeRow,type DraftRow } from "./intake-model";
import { IntakeReviewEditor } from "./IntakeReviewEditor";

type Props={companyId:string;supplierId:string;orderId:string|null;orderLines?:SupplierPurchaseOrderLine[];canEdit:boolean;onRisk:(risk:{dirty:boolean;busy:boolean})=>void;onReceived?:()=>void;startOpen?:boolean};
const currencyDate=(date:string)=>new Date(date).toLocaleDateString("es-AR");
const linesFromText=(text:string):SourceLine[]=>text.split(/\r?\n/).map(line=>{const match=line.match(/^\[P(\d+)\]\s*(.*)$/);return {page:match?Number(match[1]):1,text:match?match[2]:line};}).filter(l=>l.text.trim().length>0);
function explain(error:unknown){
 const msg=error instanceof Error?error.message:"";
 if((error instanceof PurchaseIntakeError||/archivo|PDF|cantidad/i.test(msg))&&msg.length<=200&&!/\b(SQL|relation|column|constraint|function|permission denied)\b/i.test(msg))return msg;
 return "No se pudo confirmar la operación. Revisá el estado del comprobante antes de reintentar.";
}
export function PurchaseIntakePanel({companyId,supplierId,orderId,orderLines,canEdit,onRisk,onReceived,startOpen=false}:Props){
 const qc=useQueryClient();
 const [open,setOpen]=useState(startOpen);
 const [page,setPage]=useState(1);
 const list=useQuery({queryKey:intakeKeys.list(companyId,orderId,supplierId,page),enabled:open,queryFn:()=>listPurchaseIntakes(companyId,orderId,supplierId,page)});
 const [intake,setIntake]=useState<PurchaseIntake|null>(null);
 const [documentType,setType]=useState<"REMITO"|"FACTURA"|"OTRO">("REMITO");
 const [number,setNumber]=useState("");
 const [documentDate,setDate]=useState("");
 const [raw,setRaw]=useState("");
 const [complete,setComplete]=useState(false);
 const [rows,setRows]=useState<DraftRow[]>([]);
 const [dirty,setDirty]=useState(false);
 const [busy,setBusy]=useState(false);
 const running=useRef(false);
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");
 const [original,setOriginal]=useState("");
 const [confirmOpen,setConfirmOpen]=useState(false);
 const fileRef=useRef<HTMLInputElement>(null);
 const activeRows=useMemo(()=>rows.filter(row=>row.included),[rows]);
 const editable=canEdit&&intake?.status==="DRAFT"&&intake.file_confirmed;
 const valid=activeRows.length>0&&activeRows.every(row=>row.verified&&!validateIntakeRow(row,orderLines))&&number.trim().length>0;
 useEffect(()=>{onRisk({dirty,busy});return()=>onRisk({dirty:false,busy:false});},[dirty,busy,onRisk]);

 function hydrate(value:PurchaseIntake){
   setIntake(value);setType(value.document_type??"REMITO");setNumber(value.document_number??"");setDate(value.document_date??"");setRaw(value.extracted_text??"");setComplete(value.extraction_complete);
   const saved=value.reviewed_lines.map(fromReview);
   const source=linesFromText(value.extracted_text??"");
   if(orderLines){
     const draft=orderIntakeDrafts(orderLines,source).filter(row=>!saved.some(s=>s.orderLineId===row.orderLineId));
     // An existing saved row was explicitly included; unselected remaining order rows are not posted.
     setRows([...saved,...draft.map(row=>({...row,included:false,verified:false}))]);
   }else setRows(saved.length?saved:directIntakeDrafts(source));
   setDirty(false);setOriginal("");
 }
 async function run(action:()=>Promise<void>){
  if(running.current)return;
  running.current=true;setBusy(true);setError("");setMessage("");
  try{await action();}catch(err){setError(explain(err));}finally{running.current=false;setBusy(false);}
 }
 const refresh=async()=>{await qc.invalidateQueries({queryKey:intakeKeys.all(companyId)});};
 async function openDraft(id:string){if(dirty)return;await run(async()=>{hydrate(await getPurchaseIntake(companyId,id));});}
 async function upload(file:File){
   if(!canEdit||dirty)return;
   await run(async()=>{
    setMessage("Verificando y guardando el original privado…");
    const saved=await reserveAndUploadPurchaseEvidence(companyId,supplierId,orderId,file);
    hydrate(saved);await refresh();
    if(saved.status!=="DRAFT"||saved.extracted_text){setMessage("El archivo ya estaba guardado. Se recuperó su comprobante.");return;}
    let extraction;
    try{extraction=await readPurchaseEvidence(file,setMessage);}
    catch{setMessage("Original guardado. La lectura local no pudo terminar; revisá y completá manualmente.");return;}
    const header=suggestReceiptHeader(extraction.lines);
    const prepared=orderLines?orderIntakeDrafts(orderLines,extraction.lines):directIntakeDrafts(extraction.lines);
    try{
     const candidates=await suggestPurchaseItems(companyId,supplierId,prepared.map(row=>row.code).filter(Boolean));
     for(const row of prepared){
       const exact=candidates.filter(c=>c.code===row.code.trim().toLowerCase());
       if(exact.length===1){const c=exact[0];row.item={id:c.item_id,sku:c.sku,name:c.name,unit:c.unit} satisfies ReceiptItem;row.verified=false;}
     }
    }catch{/* Review remains possible if the exact suggestions cannot be loaded. */}
    const reviewed=await savePurchaseReview(saved,{documentType:saved.document_type??header.documentType??"REMITO",documentNumber:saved.document_number??header.documentNumber??"",documentDate:saved.document_date??header.documentDate??"",
      text:extraction.text,extractionComplete:extraction.complete,lines:prepared.filter(r=>r.included).map(toReview)});
    hydrate(reviewed);setRows(prepared);await refresh();
    setMessage(extraction.complete?"Lectura local terminada. Revisá cada sugerencia y confirmá los renglones incluidos.":`Lectura parcial (${extraction.pagesRead}/${extraction.totalPages} páginas). Revisá el original completo antes de recibir.`);
   });
 }
 function changeRow(value:DraftRow){setRows(current=>current.map(row=>row.id===value.id?value:row));setDirty(true);}
 function edit(action:()=>void){action();setDirty(true);}
 async function save(){
  if(!intake||!editable)return;
  await run(async()=>{
   const result=await savePurchaseReview(intake,{documentType,documentNumber:number,documentDate,text:raw,extractionComplete:complete,lines:activeRows.map(toReview)});
   hydrate(result);await refresh();setMessage("Revisión guardada. Todavía no se cargó stock.");
  });
 }
 async function receive(){
  setConfirmOpen(false);
  if(!intake||!editable||dirty||!valid)return;
  await run(async()=>{
   let result:PurchaseIntake;
   try{result=(await confirmPurchaseIntake(intake)).intake;}
   catch(err){const observed=await getPurchaseIntake(companyId,intake.id);if(observed.status!=="RECEIVED")throw err;result=observed;}
   hydrate(result);
   await Promise.all([refresh(),invalidateStockQueries(qc),invalidatePricingQueries(qc),qc.invalidateQueries({queryKey:purchaseOrderKeys.list(companyId)}),
    ...(orderId?[qc.invalidateQueries({queryKey:receiptKeys.history(companyId,orderId)})]:[])]);
   onReceived?.();setMessage("Ingreso confirmado. Stock y partidas registrados una sola vez. Los costos de lista y Caja no se modificaron.");
  });
 }
 return <section className="min-w-0 rounded-lg border bg-card p-3 space-y-3" aria-label="Recepción desde comprobante">
  <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">Recibir desde remito o factura</h3><p className="text-sm text-muted-foreground">Original privado, lectura local y revisión antes de registrar stock.</p></div>
   {!startOpen&&<Button variant="outline" type="button" disabled={busy||dirty} onClick={()=>setOpen(v=>!v)}>{open?"Ocultar comprobantes":"Cargar o ver comprobantes"}</Button>}</div>
  {open&&<>
   {canEdit&&<div className="flex flex-wrap items-center gap-2"><input className="sr-only" ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" aria-label="Cargar comprobante" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void upload(file);}}/><Button disabled={busy||dirty} onClick={()=>fileRef.current?.click()} type="button">Cargar PDF o foto</Button><span className="text-xs text-muted-foreground">PDF, JPG, PNG o WEBP · hasta 20 MB</span></div>}
   {error&&<div className="rounded-md border border-destructive/30 p-3 text-sm text-destructive" role="alert">{error}</div>}
   {message&&<div className="rounded-md border bg-muted/30 p-3 text-sm" role="status">{message}</div>}
   {list.isLoading?<DataState variant="loading" title="Consultando comprobantes"/>:list.isError?<DataState variant="error" title="No se pudieron consultar los comprobantes" actionLabel="Reintentar" onAction={()=>void list.refetch()}/>:<>
    <div className="divide-y rounded-md border">
     {(list.data?.rows??[]).map(row=><button type="button" key={row.id} onClick={()=>void openDraft(row.id)} disabled={busy||dirty} className="flex flex-wrap w-full items-center gap-2 p-2.5 text-left text-sm hover:bg-muted/40"><span className="min-w-0 flex-1 break-words"><b>{row.document_number? `${row.document_type} ${row.document_number}`:row.file_name}</b><span className="block text-xs text-muted-foreground">{currencyDate(row.created_at)} · {row.file_name}</span></span><StatusBadge tone={row.status==="RECEIVED"?"success":row.status==="DRAFT"?"warning":"muted"}>{row.status==="RECEIVED"?"Recibido":row.status==="DRAFT"?"Borrador":"Archivado"}</StatusBadge></button>)}
     {!list.data?.rows.length&&<p className="p-3 text-sm text-muted-foreground">No hay comprobantes guardados en este contexto.</p>}
    </div>
    {(list.data?.total??0)>20&&<div className="flex justify-end items-center gap-2 text-xs"><Button variant="outline" size="sm" disabled={page===1||dirty||busy} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span>Página {page} / {Math.ceil((list.data?.total??0)/20)}</span><Button variant="outline" size="sm" disabled={page*20>=(list.data?.total??0)||dirty||busy} onClick={()=>setPage(p=>p+1)}>Siguiente</Button></div>}
   </>}
   {intake&&<div className="min-w-0 space-y-3 border-t pt-3">
    <div className="flex flex-wrap justify-between items-center gap-2"><span className="font-medium break-all">{intake.file_name}</span>
     {intake.file_confirmed&&<Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>void run(async()=>{setOriginal(await originalPurchaseEvidence(intake));})}>Ver original privado</Button>}
     {original&&<a className="text-sm font-medium text-primary underline" target="_blank" rel="noopener noreferrer" href={original}>Abrir original (2 minutos)</a>}
    </div>
    {!intake.file_confirmed&&<p className="text-sm text-warning">Falta confirmar el archivo. Elegí nuevamente el mismo original para recuperar la carga.</p>}
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
     <label className="grid gap-1 text-xs font-medium">Tipo<select className="h-9 border rounded-md bg-background px-2" disabled={!editable||busy} value={documentType} onChange={e=>edit(()=>setType(e.target.value as typeof documentType))}><option>REMITO</option><option>FACTURA</option><option>OTRO</option></select></label>
     <label className="grid gap-1 text-xs font-medium">Número / referencia<Input disabled={!editable||busy} value={number} onChange={e=>edit(()=>setNumber(e.target.value))}/></label>
     <label className="grid gap-1 text-xs font-medium">Fecha del comprobante<Input disabled={!editable||busy} type="date" value={documentDate} onChange={e=>edit(()=>setDate(e.target.value))}/></label>
    </div>
    <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
     <div className="min-w-0 space-y-2"><h4 className="text-sm font-semibold">Texto extraído</h4><textarea className="w-full h-72 resize-y rounded-md border bg-muted/30 p-2 text-xs" value={raw} readOnly aria-label="Texto leído localmente" placeholder="Sin lectura disponible. Abrí el original para revisar manualmente."/>
      {!complete&&<p className="text-xs text-muted-foreground">Lectura incompleta o manual. Verificá el comprobante completo.</p>}</div>
     <div className="min-w-0 space-y-2"><div className="flex justify-between items-center gap-2"><h4 className="text-sm font-semibold">Renglones a recibir</h4><span className="text-xs text-muted-foreground">{activeRows.filter(r=>r.verified).length}/{activeRows.length} revisados</span></div>
      {rows.map(row=><IntakeReviewEditor key={row.id} row={row} companyId={companyId} orderLine={orderLines?.find(l=>l.id===row.orderLineId)} disabled={!editable||busy} onChange={changeRow} onRemove={orderId?undefined:()=>edit(()=>setRows(old=>old.filter(r=>r.id!==row.id)))}/>)}
      {!orderId&&editable&&<Button type="button" variant="outline" disabled={busy||rows.length>=500} onClick={()=>edit(()=>setRows(old=>[...old,emptyDraft()]))}>Agregar renglón manual</Button>}
     </div>
    </div>
    {editable&&<div className="flex flex-wrap justify-end gap-2 border-t pt-3"><Button type="button" variant="outline" disabled={!dirty||busy} onClick={()=>void save()}>Guardar revisión</Button><Button type="button" disabled={dirty||busy||!valid} onClick={()=>setConfirmOpen(true)}>Confirmar ingreso de stock</Button><Button type="button" variant="ghost" disabled={dirty||busy} onClick={()=>void run(async()=>{hydrate(await changeIntakeStatus(intake,false));await refresh();})}>Archivar borrador</Button></div>}
    {intake.status==="CANCELLED"&&canEdit&&<Button type="button" variant="outline" disabled={busy} onClick={()=>void run(async()=>{hydrate(await changeIntakeStatus(intake,true));await refresh();})}>Reabrir borrador</Button>}
    {intake.status==="RECEIVED"&&<div className="rounded-md border border-emerald-600/30 bg-emerald-500/10 p-3 text-sm">Recepción confirmada. El original y los renglones quedan como referencia; no se puede volver a cargar stock por este comprobante.</div>}
   </div>}
  </>}
  <AlertDialog open={confirmOpen} onOpenChange={value=>{if(!busy)setConfirmOpen(value);}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Confirmar ingreso físico</AlertDialogTitle><AlertDialogDescription>Se registrarán {activeRows.length} renglones revisados en stock. Los costos sin confirmar quedan pendientes, no en cero. Confirmá que recibiste la mercadería y revisaste el comprobante completo. No se registra ningún pago ni modifica el precio de lista.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Volver a revisar</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={()=>void receive()}>Recibir mercadería</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
 </section>;
}
