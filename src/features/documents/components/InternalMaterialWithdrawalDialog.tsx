import { useDeferredValue, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { EntityDialog } from "@/components/common/EntityDialog";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { buildItemDisplayName } from "@/lib/item-display";
import { getErrorMessage } from "@/lib/errors";
import { useToast } from "@/hooks/use-toast";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { EMPTY_INTERNAL_FORM, fetchInternalMaterialDraft, formFromInternalDraft, issueInternalMaterial, quantityValue, saveInternalMaterial, searchInternalMaterialItems, searchInternalMaterialServices, useInternalMaterialCapability, validateInternalForm, type InternalForm, type InternalMaterialItem, type InternalMaterialDraft } from "../internal-material";

export type InternalWithdrawalResult={documentId:string;status:"BORRADOR"|"EMITIDO"};
type Props={companyId:string;scope:string;requestId:string;documentId?:string|null;pointOfSale:number;canEdit:boolean;canIssue:boolean;isCurrentScope:()=>boolean;onClose:()=>void;onSaved:(result:InternalWithdrawalResult)=>void};
const units=(value:number|null,unit:string|null)=>value===null?"Sin verificar":[value.toLocaleString("es-AR",{maximumFractionDigits:3}),unit].filter(Boolean).join(" ");
function safeSessionRead(key:string):InternalForm{
 try{
  const value=JSON.parse(sessionStorage.getItem(key)??"null") as InternalForm|null;
  if(value&&typeof value.technicianId==="string"&&typeof value.destination==="string"&&typeof value.serviceId==="string"&&Array.isArray(value.lines))return value;
 }catch{/* Session recovery is best effort. */}
 return {...EMPTY_INTERNAL_FORM,lines:[]};
}
function sessionRemove(key:string){try{sessionStorage.removeItem(key)}catch{/* Session disabled. */}}

export function InternalMaterialWithdrawalDialog({companyId,scope,requestId,documentId=null,pointOfSale,canEdit,canIssue,isCurrentScope,onClose,onSaved}:Props){
 const {toast}=useToast();
 const key="stock-sur:internal-material:"+companyId+":"+scope+":"+requestId;
 const [form,setForm]=useState<InternalForm>(()=>safeSessionRead(key));
 const [search,setSearch]=useState("");
 const [serviceSearch,setServiceSearch]=useState("");
 const [busy,setBusy]=useState(false);
 const saving=useRef(false);
 const [error,setError]=useState<string|null>(null);
 const [confirmIssue,setConfirmIssue]=useState(false);
 const [confirmDiscard,setConfirmDiscard]=useState(false);
 const [savedDraft,setSavedDraft]=useState<InternalMaterialDraft|null>(null);
 const loaded=useRef(false);
 const initial=useRef(JSON.stringify(EMPTY_INTERNAL_FORM));
 const deferredSearch=useDeferredValue(search.trim());
 const deferredService=useDeferredValue(serviceSearch.trim());
 const capability=useInternalMaterialCapability(companyId,scope);
 const draft=useQuery({queryKey:["internal-material-draft",companyId,scope,documentId??requestId],retry:false,staleTime:0,refetchOnMount:"always",queryFn:()=>fetchInternalMaterialDraft(companyId,documentId??requestId)});
 useEffect(()=>{
  if(!draft.isSuccess||draft.isFetching)return;
  if(loaded.current&&(!draft.data||(savedDraft?.document_id===draft.data.document_id&&savedDraft?.status===draft.data.status)))return;
  loaded.current=true;
  if(draft.data){
   setSavedDraft(draft.data);
   const snapshot=formFromInternalDraft(draft.data);
   setForm(snapshot);initial.current=JSON.stringify(snapshot);
   sessionRemove(key);
  }
 },[draft.isSuccess,draft.isFetching,draft.data,draft.dataUpdatedAt,key,savedDraft?.document_id,savedDraft?.status]);
 const editable=canEdit&&(!documentId||Boolean(savedDraft))&&(!savedDraft||savedDraft.status==="BORRADOR")&&!busy&&draft.isSuccess&&!draft.isFetching&&!capability.isError;
 const dirty=JSON.stringify(form)!==initial.current;
 useNavigationRisk({dirty,busy,protectReload:true});
 useEffect(()=>{
  if(!draft.isSuccess||!loaded.current||!dirty||savedDraft?.status==="EMITIDO"||savedDraft?.status==="ANULADO")return;
  try{sessionStorage.setItem(key,JSON.stringify(form));}catch{/* Session recovery is best effort. */}
 },[form,key,dirty,draft.isSuccess,savedDraft?.status]);
 const technicians=useQuery({queryKey:["internal-material-technicians",companyId,scope],enabled:capability.data?.can_read===true,queryFn:()=>fetchAllPages(()=>supabase.from("technicians").select("id,name,is_active").eq("company_id",companyId).order("name").order("id"))});
 const items=useQuery({queryKey:["internal-material-items",companyId,scope,deferredSearch],enabled:editable&&deferredSearch.length>=2,queryFn:()=>searchInternalMaterialItems(companyId,deferredSearch)});
 const linkAvailable=capability.data?.can_link===true;
 const services=useQuery({queryKey:["internal-material-services",companyId,scope,form.technicianId,deferredService],enabled:editable&&!savedDraft&&linkAvailable&&Boolean(form.technicianId),queryFn:()=>searchInternalMaterialServices(companyId,form.technicianId,deferredService)});
 const valid=validateInternalForm(form);
 const shortage=form.lines.some(line=>line.stock!==null&&quantityValue(line.quantity)>line.stock);
 const activeTech=technicians.data?.some(t=>t.id===form.technicianId&&t.is_active!==false)===true;
 const submitDisabled=!editable||Boolean(valid)||!activeTech||technicians.isError;
 function patch(values:Partial<InternalForm>){setError(null);setForm(old=>({...old,...values}));}
 function add(item:InternalMaterialItem){
  setForm(old=>old.lines.some(line=>line.itemId===item.id)?old:{...old,lines:[...old.lines,{itemId:item.id,sku:item.sku,description:buildItemDisplayName({name:item.name,brand:item.brand,model:item.model,attributes:item.attributes,characteristics_v2:item.characteristics_v2}),unit:item.unit,quantity:"1",stock:item.stock,active:true}]});
  setSearch("");setError(null);
 }
 function close(){
  if(busy)return;
  if(dirty&&(!savedDraft||savedDraft.status==="BORRADOR")){setConfirmDiscard(true);return;}
  sessionRemove(key);onClose();
 }
 async function submit(issue:boolean){
  if(submitDisabled||saving.current||!isCurrentScope())return;
  setError(null);saving.current=true;setBusy(true);setConfirmIssue(false);
  let id:string|null=savedDraft?.document_id??documentId;
  try{
   id=await saveInternalMaterial({companyId,requestId,documentId:id,pointOfSale,form});
   if(!isCurrentScope())return;
   if(issue){
    try{await issueInternalMaterial(id);}
    catch(issueError){
     let observed:InternalMaterialDraft|null=null;
     try{observed=await fetchInternalMaterialDraft(companyId,id);}catch{/* Keep explicit uncertainty. */}
     if(!isCurrentScope())return;
     if(observed?.status==="EMITIDO"){
      toast({title:"Retiro emitido",description:"El stock se registró una sola vez."});sessionRemove(key);onSaved({documentId:id,status:"EMITIDO"});return;
     }
     if(observed?.status==="BORRADOR"){
      toast({title:"Borrador guardado; no se pudo emitir",description:getErrorMessage(issueError),variant:"destructive"});sessionRemove(key);onSaved({documentId:id,status:"BORRADOR"});return;
     }
     setError("Hay un borrador guardado, pero no se pudo verificar su emisión. Reintentá la comprobación antes de emitir.");return;
    }
   }
   if(!isCurrentScope())return;
   sessionRemove(key);toast({title:issue?"Retiro emitido":"Retiro guardado",description:issue?"Salida de stock registrada. No hubo venta ni cobro.":"Todavía no se movió stock."});
   onSaved({documentId:id,status:issue?"EMITIDO":"BORRADOR"});
  }catch(saveError){
   if(!isCurrentScope())return;
   let observed:InternalMaterialDraft|null=null;try{observed=await fetchInternalMaterialDraft(companyId,id??requestId);}catch{/* Keep form and request id. */}
   if(!isCurrentScope())return;
   if(!id&&observed&&(observed.status==="BORRADOR"||observed.status==="EMITIDO")){
    // A response may have been lost after commit. Resume only the same request.
    sessionRemove(key);toast({title:"Retiro recuperado",description:"Se encontró la solicitud en la base. Revisá su estado antes de continuar."});onSaved({documentId:observed.document_id,status:observed.status});return;
   }
   setError(getErrorMessage(saveError,"No se pudo guardar. Conservamos la solicitud para reintentar sin duplicar."));
  }finally{saving.current=false;setBusy(false);}
 }
 return <>
  <EntityDialog open onOpenChange={open=>{if(!open)close()}} mobileFullScreen busy={busy} contentClassName="sm:max-w-4xl" title={savedDraft?"Editar retiro de materiales":"Retiro interno para servicio"} description="Entrega de materiales a un técnico. No es una venta y no genera Caja ni cuenta corriente." footer={<>
   <Button variant="outline" disabled={busy} onClick={close}>Cerrar</Button>
   {savedDraft?.status==="EMITIDO"||savedDraft?.status==="ANULADO"?
    <Button onClick={()=>{if(savedDraft.status==="EMITIDO")onSaved({documentId:savedDraft.document_id,status:"EMITIDO"});else onClose();}}>Ver estado</Button>
    :<><Button variant="outline" disabled={submitDisabled} onClick={()=>void submit(false)}>{busy?"Guardando…":"Guardar borrador"}</Button>
    {canIssue&&<Button disabled={submitDisabled} onClick={()=>setConfirmIssue(true)}>Guardar y emitir retiro</Button>}</>}
  </>}>
   <div className="space-y-4">
    {draft.isLoading&&<p role="status" className="text-sm text-muted-foreground">Comprobando si ya existe el retiro…</p>}
    {draft.isError&&<div role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm">No se pudo verificar el retiro. <Button variant="outline" size="sm" onClick={()=>void draft.refetch()}>Reintentar</Button></div>}
    {documentId&&draft.isSuccess&&!draft.data&&<p role="alert" className="text-sm text-destructive">El retiro seleccionado no existe o no está disponible.</p>}
    {error&&<div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">{error} <Button type="button" variant="outline" size="sm" onClick={()=>{loaded.current=false;void draft.refetch();}}>Comprobar estado</Button></div>}
    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground"><span className="rounded-full border px-3 py-1">Movimiento operativo</span><span className="rounded-full border px-3 py-1">Stock sin venta</span><span className="rounded-full border px-3 py-1">Pago no aplica</span></div>
    <section className="space-y-3 rounded-xl border p-3 sm:p-4">
     <h3 className="font-semibold">Responsable y destino</h3>
     <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1"><Label htmlFor="material-technician">Técnico responsable *</Label><Select value={form.technicianId||undefined} disabled={!editable||Boolean(savedDraft)||technicians.isLoading||technicians.isError} onValueChange={value=>patch({technicianId:value,serviceId:"",serviceTitle:""})}><SelectTrigger id="material-technician"><SelectValue placeholder="Seleccionar técnico activo"/></SelectTrigger><SelectContent>{technicians.data?.filter(t=>t.is_active!==false||t.id===form.technicianId).map(t=><SelectItem value={t.id} key={t.id}>{t.name}{t.is_active===false?" (inactivo)":""}</SelectItem>)}</SelectContent></Select>
       {technicians.isError&&<p role="alert" className="text-sm text-destructive">No se pudieron cargar técnicos. <Button variant="ghost" size="sm" onClick={()=>void technicians.refetch()}>Reintentar</Button></p>}
      </div>
      <div className="space-y-1"><Label>Trabajo vinculado <span className="text-muted-foreground">(opcional)</span></Label>
       {savedDraft?<p className="rounded-md border p-2 text-sm">{form.serviceTitle|| (savedDraft.context.linked?"Trabajo vinculado":"Sin trabajo asociado")}</p>
       :<><Input aria-label="Buscar trabajo o servicio" placeholder="Buscar trabajo o servicio" value={serviceSearch} disabled={!editable||!form.technicianId||!linkAvailable} onChange={e=>setServiceSearch(e.target.value)}/>
       <Select value={form.serviceId||"__none__"} disabled={!editable||!linkAvailable||!form.technicianId||services.isError} onValueChange={value=>{const found=services.data?.find(s=>s.id===value);patch({serviceId:value==="__none__"?"":value,serviceTitle:found?found.job_title+" / "+found.title:""});}}><SelectTrigger aria-label="Trabajo asociado"><SelectValue placeholder="Sin trabajo asociado"/></SelectTrigger><SelectContent><SelectItem value="__none__">Sin trabajo asociado</SelectItem>{form.serviceId&&!services.data?.some(s=>s.id===form.serviceId)&&<SelectItem value={form.serviceId}>{form.serviceTitle||"Servicio elegido"}</SelectItem>}{services.data?.map(s=><SelectItem key={s.id} value={s.id}>{s.job_title} / {s.title}</SelectItem>)}</SelectContent></Select>
       {services.isError&&<p className="text-xs text-destructive">No se pudo buscar trabajos. Podés guardar sin vínculo o reintentar. <Button variant="ghost" size="sm" onClick={()=>void services.refetch()}>Reintentar</Button></p>}
       {!linkAvailable&&<p className="text-xs text-muted-foreground">El vínculo no es necesario para un retiro.</p>}</>}
      </div>
     </div>
     <div className="space-y-1"><Label htmlFor="material-destination">Servicio / destino de materiales *</Label><Textarea id="material-destination" rows={2} maxLength={500} value={form.destination} disabled={!editable} placeholder="Ej.: reparación de cámara de frío, sucursal Centro" onChange={e=>patch({destination:e.target.value})}/><p className="text-xs text-muted-foreground">Se imprime en el remito; no hace falta registrar un trabajo formal.</p></div>
     {savedDraft&&<p className="text-xs text-muted-foreground">El técnico y el vínculo del borrador se conservan. Si fueron incorrectos, anulá el borrador y creá otro.</p>}
    </section>
    <section className="space-y-3 rounded-xl border p-3 sm:p-4">
     <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">Materiales del catálogo</h3><span className="text-sm text-muted-foreground">{form.lines.length} productos</span></div>
     <Label htmlFor="material-search" className="sr-only">Buscar materiales</Label><Input id="material-search" value={search} disabled={!editable} placeholder="Buscar por SKU, nombre o descripción" onChange={e=>setSearch(e.target.value)}/>
     {items.isError&&<p role="alert" className="text-sm text-destructive">No se pudo consultar stock. <Button variant="ghost" size="sm" onClick={()=>void items.refetch()}>Reintentar</Button></p>}
     {items.isFetching&&<p role="status" className="text-sm text-muted-foreground">Buscando…</p>}
     {deferredSearch.length>=2&&items.isSuccess&&!items.data?.length&&<p className="text-sm text-muted-foreground">No hay coincidencias.</p>}
     {items.data?.length&&deferredSearch.length>=2?<div className="max-h-48 divide-y overflow-auto rounded-lg border">{items.data.map(item=><div className="flex flex-wrap items-center gap-2 p-2 text-sm" key={item.id}><div className="min-w-0 flex-1"><p className="break-words font-medium">{buildItemDisplayName({name:item.name,brand:item.brand,model:item.model,attributes:item.attributes,characteristics_v2:item.characteristics_v2})}</p><p className="text-xs text-muted-foreground">{item.sku} · Stock {units(item.stock,item.unit)}</p></div><Button size="sm" type="button" variant="outline" disabled={!editable||form.lines.some(l=>l.itemId===item.id)||form.lines.length>=200} onClick={()=>add(item)}>Agregar</Button></div>)}</div>:null}
     {!form.lines.length?<p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Agregá los productos que entrega el depósito. No se solicitan precios ni lista de venta.</p>:<div className="divide-y rounded-lg border">
      {form.lines.map(line=><div key={line.itemId} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_120px_120px_auto] sm:items-center">
       <div className="min-w-0"><p className="break-words text-sm font-medium">{line.description}</p><p className="break-all text-xs text-muted-foreground">SKU {line.sku} · {line.unit||"Unidad sin confirmar"}</p>{!line.active&&<p className="text-xs text-destructive">Producto inactivo o unidad modificada.</p>}</div>
       <div><p className="text-xs text-muted-foreground">Disponible</p><p className={quantityValue(line.quantity)>(line.stock??Infinity)?"text-sm font-semibold text-destructive":"text-sm tabular-nums"}>{units(line.stock,line.unit)}</p></div>
       <div className="space-y-1"><Label className="text-xs" htmlFor={"quantity-"+line.itemId}>Cantidad</Label><Input id={"quantity-"+line.itemId} aria-label={"Cantidad "+line.description} inputMode="decimal" disabled={!editable} value={line.quantity} onChange={e=>patch({lines:form.lines.map(l=>l.itemId===line.itemId?{...l,quantity:e.target.value}:l)})}/></div>
       <Button type="button" size="sm" variant="ghost" disabled={!editable} onClick={()=>patch({lines:form.lines.filter(l=>l.itemId!==line.itemId)})}>Quitar</Button>
      </div>)}</div>}
     {shortage&&<p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">Hay cantidades mayores al stock consultado. Al emitir se volverá a revisar el stock y la política de la empresa.</p>}
     {valid&&form.lines.length>0&&<p className="text-xs text-muted-foreground">{valid}</p>}
    </section>
   </div>
  </EntityDialog>
  <AlertDialog open={confirmIssue} onOpenChange={setConfirmIssue}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Emitir retiro de materiales</AlertDialogTitle><AlertDialogDescription>Confirmá el técnico, el servicio/destino y las cantidades. Se registrará una salida de stock, sin venta ni cuenta corriente. {shortage?"Hay cantidades superiores al stock consultado. ":""}Si la emisión falla, se conservará el borrador.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Volver a revisar</AlertDialogCancel><AlertDialogAction onClick={()=>void submit(true)}>Confirmar salida</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  <UnsavedChangesDialog open={confirmDiscard} onOpenChange={setConfirmDiscard} onDiscard={()=>{sessionRemove(key);setConfirmDiscard(false);onClose();}}/>
 </>;
}
