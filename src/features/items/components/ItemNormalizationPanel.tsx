import {useEffect,useRef,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Checkbox} from "@/components/ui/checkbox";
import {EntityDialog} from "@/components/common/EntityDialog";
import {StatusBadge} from "@/components/common/VisualSystem";
import {ClearableSearchInput} from "@/components/common/ClearableSearchInput";
import {ConfirmDeleteDialog} from "@/components/common/ConfirmDeleteDialog";
import {DataState} from "@/components/common/DataState";
import {useNavigationRisk} from "@/hooks/use-navigation-risk";
import {invalidateItemQueries,invalidatePricingQueries,invalidateStockQueries} from "@/lib/invalidate";
import {getErrorMessage} from "@/lib/errors";
import {categoryTemplates,formatCharacteristicValue,normalizedCharacteristicRows,suggestProductCharacteristics,suggestProductName,type ProductCharacteristic} from "../characteristics";
import {applyNormalization,clearNormalizationAttempt,listNormalizationCandidates,listNormalizationEvents,persistNormalizationAttempt,readNormalizationAttempt,revertNormalization,type NormalizationAttempt,type NormalizationChange,type NormalizationEvent,type NormalizationRow} from "../normalization-api";
import {LOCAL_AI_DOWNLOAD_LABEL,runLocalCategorySuggestion,supportsLocalSuggestions} from "../normalization-ai";

type Review={name:string;characteristics:ProductCharacteristic[];accepted:boolean;expected_updated_at:string};
function startingReview(row:NormalizationRow):Review {
 return {name:suggestProductName(row.name).suggested,characteristics:row.characteristics_v2??[],accepted:false,expected_updated_at:row.updated_at};
}
const describe=(rows:ProductCharacteristic[]|null)=>rows===null?"Sin normalización previa":rows.length?rows.map(x=>x.label+": "+formatCharacteristicValue(x)).join(" · "):"Sin características (revisado)";

function ReviewCard({row,draft,onChange,busy}:{row:NormalizationRow;draft:Review;onChange:(x:Review)=>void;busy:boolean}) {
 const proposals=suggestProductCharacteristics(row);
 const [ai,setAi]=useState<{working:boolean;progress:number;categories:string[];error:string}>({working:false,progress:0,categories:[],error:""});
 const controller=useRef<AbortController|null>(null);
 const nameSuggestion=suggestProductName(row.name);
 useEffect(()=>()=>controller.current?.abort(),[]);
 function setCharacteristic(value:ProductCharacteristic,checked:boolean) {
  const rest=draft.characteristics.filter(x=>x.key!==value.key);
  onChange({...draft,accepted:false,characteristics:checked?[...rest,value]:rest});
 }
 async function suggestCategory(){
  if(controller.current)return;
  const abort=new AbortController();controller.current=abort;
  setAi({working:true,progress:0,categories:[],error:""});
  try {
   const result=await runLocalCategorySuggestion([row.name,row.attributes??""].join(" ").trim(),{signal:abort.signal,onProgress:p=>setAi(prev=>({...prev,progress:p.progress}))});
   if(!abort.signal.aborted)setAi({working:false,progress:100,categories:result.categories,error:""});
  }catch(e){if(!abort.signal.aborted)setAi({working:false,progress:0,categories:[],error:getErrorMessage(e)});}
  finally{if(controller.current===abort)controller.current=null;}
 }
 return <article className="rounded-lg border border-border bg-card p-4 space-y-3">
  <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="font-semibold break-words">{row.name}</h3><p className="text-xs text-muted-foreground">{row.sku} · {row.category??"Sin categoría"}</p></div><StatusBadge tone={row.characteristics_v2===null?"warning":"success"}>{row.characteristics_v2===null?"Por revisar":"Estructurado"}</StatusBadge></div>
  <div className="grid gap-3 md:grid-cols-2">
   <div className="rounded-md bg-muted/35 p-3"><p className="text-xs font-medium text-muted-foreground">Información actual</p><p className="text-sm break-words">{row.name}</p>{row.attributes&&<p className="text-sm break-words mt-2">{row.attributes}</p>}<p className="text-xs mt-2">{describe(row.characteristics_v2)}</p></div>
   <div className="space-y-2"><label className="text-sm font-medium" htmlFor={"normalize-name-"+row.id}>Nombre propuesto</label><Input id={"normalize-name-"+row.id} maxLength={300} disabled={busy} value={draft.name} onChange={e=>onChange({...draft,name:e.target.value,accepted:false})}/><p className="text-xs text-muted-foreground">{nameSuggestion.changed?"Cambio de formato, no de especificaciones.":"No se necesita cambiar el nombre."}</p>
   <p className="text-xs font-medium">Características a conservar/aplicar</p><div className="flex flex-wrap gap-2">
    {draft.characteristics.map(c=><button className="rounded-md border px-2 py-1 text-xs text-left break-words" key={c.key} disabled={busy} type="button" onClick={()=>setCharacteristic(c,false)} aria-label={"Quitar "+c.label}>{c.label}: {formatCharacteristicValue(c)} ×</button>)}
    {!draft.characteristics.length&&<p className="text-xs text-muted-foreground">Todavía no seleccionaste características.</p>}
   </div></div>
  </div>
  <div><p className="text-sm font-medium">Sugerencias extraídas del producto</p><p className="text-xs text-muted-foreground">Revisá la evidencia antes de elegir. Nada se aplica por sí solo.</p>
   {proposals.length===0?<p className="text-sm text-muted-foreground my-2">No hay datos técnicos fiables para sugerir.</p>:<ul className="divide-y mt-2">{proposals.map((s,i)=>{
    const c=s.characteristic,selected=draft.characteristics.some(x=>x.key===c.key&&x.value===c.value&&x.unit===c.unit);
    return <li key={c.key+"-"+i} className="py-2 flex items-start gap-3"><Checkbox disabled={busy} id={"review-"+row.id+"-"+i} checked={selected} onCheckedChange={checked=>setCharacteristic(c,checked===true)}/>
     <label htmlFor={"review-"+row.id+"-"+i} className="flex-1 min-w-0 text-sm break-words"><strong>{c.label}: {formatCharacteristicValue(c)}</strong><span className="block text-xs text-muted-foreground">Origen: {s.evidence}</span></label><StatusBadge tone={s.status==="review"?"warning":"muted"}>{s.status==="review"?"Revisar":"Detectado"}</StatusBadge></li>;
   })}</ul>}
  </div>
  <details className="rounded-md border p-2 text-sm"><summary className="cursor-pointer font-medium">Ayuda inteligente opcional (IA local)</summary><p className="text-xs text-muted-foreground mt-2">{LOCAL_AI_DOWNLOAD_LABEL} Solo orienta una categoría/plantilla; no genera medidas ni guarda datos. No se envía el catálogo a servidores de IA.</p>
   {ai.working?<div className="flex items-center gap-2 mt-2"><p role="status">Cargando modelo local… {ai.progress}%</p><Button variant="outline" size="sm" onClick={()=>{controller.current?.abort();setAi({working:false,progress:0,categories:[],error:"Descarga cancelada"});}}>Cancelar</Button></div>:<Button type="button" size="sm" variant="outline" className="mt-2" disabled={busy||!supportsLocalSuggestions()} onClick={()=>void suggestCategory()}>Descargar/usar IA local</Button>}
   {ai.error&&<p role="status" className="text-xs text-muted-foreground mt-2">{ai.error}</p>}
   {ai.categories.map(category=><p key={category} className="mt-2 text-sm"><strong>Revisar: {category}</strong><span className="block text-xs text-muted-foreground">Plantilla: {categoryTemplates(category).map(x=>x.label).join(", ")}</span></p>)}
  </details>
  {row.characteristics_v2===null&&draft.characteristics.length===0&&<p className="text-xs text-warning">Si aceptás sin características, la ficha se mostrará como revisada vacía; los atributos anteriores se conservan en la información histórica.</p>}
  <label className="flex items-center gap-2 text-sm font-medium pt-2 border-t"><Checkbox disabled={busy||!draft.name.trim()} checked={draft.accepted} onCheckedChange={checked=>onChange({...draft,accepted:checked===true})}/> Revisé y acepto este producto</label>
 </article>;
}

export function ItemNormalizationPanel({open,companyId,actorId,onClose}:{open:boolean;companyId:string;actorId:string;onClose:()=>void}) {
 const qc=useQueryClient();
 const [tab,setTab]=useState<"review"|"history">("review");
 const [search,setSearch]=useState(""),[page,setPage]=useState(1),[historyPage,setHistoryPage]=useState(1);
 const [drafts,setDrafts]=useState<Record<string,Review>>({});
 const [attempt,setAttempt]=useState(()=>readNormalizationAttempt(companyId,actorId));
 const [busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),[discard,setDiscard]=useState(false);
 const [revert,setRevert]=useState<NormalizationEvent|null>(null),[notice,setNotice]=useState(""),[error,setError]=useState("");
 const active=useRef(false);
 const candidates=useQuery({queryKey:["item-normalization-candidates",companyId,search,page],queryFn:()=>listNormalizationCandidates(companyId,search,page),enabled:open&&tab==="review"});
 const history=useQuery({queryKey:["item-normalization-events",companyId,historyPage],queryFn:()=>listNormalizationEvents(companyId,historyPage),enabled:open&&tab==="history"});
 const rows=candidates.data?.rows??[];
 const selected=rows.filter(row=>drafts[row.id]?.accepted);
 const dirty=Object.keys(drafts).length>0;
 const stale=selected.some(row=>drafts[row.id].expected_updated_at!==row.updated_at);
 useNavigationRisk({dirty:open&&dirty,busy:open&&busy,protectReload:true});
 function requestClose(){if(busy)return;if(dirty)setDiscard(true);else onClose();}
 async function invalidate(){await Promise.all([invalidateItemQueries(qc),invalidatePricingQueries(qc),invalidateStockQueries(qc),qc.invalidateQueries({queryKey:["item-normalization-candidates",companyId]}),qc.invalidateQueries({queryKey:["item-normalization-events",companyId]})]);}
 async function submit(existing?:NormalizationAttempt) {
  if(active.current)return;
  active.current=true;setBusy(true);setError("");setNotice("");
  try {
   const reviewed:NormalizationChange[]=selected.map(row=>{
    const draft=drafts[row.id];
    return {item_id:row.id,expected_updated_at:draft.expected_updated_at,name:draft.name.trim(),characteristics_v2:normalizedCharacteristicRows(draft.characteristics)??[],accepted:true};
   });
   const a=existing??{companyId,actorId,operationId:crypto.randomUUID(),rows:reviewed};
   if(a.rows.length===0)throw new Error("Seleccioná productos revisados.");
   persistNormalizationAttempt(a);
   setAttempt(a);
   const receipt=await applyNormalization(a);
   clearNormalizationAttempt(companyId,actorId);setAttempt(null);setDrafts({});setConfirm(false);
   setNotice(receipt.applied===0?"No había cambios para aplicar.":receipt.applied+" productos normalizados y auditados.");
   await invalidate();
  }catch(e){setError(getErrorMessage(e));setConfirm(false);}
  finally{setBusy(false);active.current=false;}
 }
 async function undo(event:NormalizationEvent) {
  if(active.current)return;
  active.current=true;setBusy(true);setError("");setNotice("");
  try{await revertNormalization(companyId,event);setNotice("Normalización revertida; no se alteraron documentos históricos.");setRevert(null);await invalidate();}
  catch(e){setError(getErrorMessage(e));setRevert(null);await history.refetch();}
  finally{setBusy(false);active.current=false;}
 }
 function changeReview(next:()=>void) {
  if(dirty||busy||attempt)return;
  setDrafts({});next();
 }
 return <EntityDialog open={open} onOpenChange={value=>{if(!value)requestClose();}} title="Normalizar catálogo" description="Revisá nombres y características antes de confirmar. No cambia SKU, stock, costos, precios ni documentos emitidos." mobileFullScreen busy={busy} contentClassName="sm:max-w-5xl" footer={<><Button variant="outline" onClick={requestClose} disabled={busy}>Cerrar</Button>{tab==="review"&&<Button disabled={busy||!!attempt||!selected.length||candidates.isFetching||candidates.isError||stale} onClick={()=>setConfirm(true)}>Aplicar {selected.length} revisados</Button>}</>}>
  <div className="space-y-4">
   <div className="flex flex-wrap gap-2"><Button variant={tab==="review"?"default":"outline"} disabled={busy||dirty||!!attempt} onClick={()=>setTab("review")}>Revisar productos</Button><Button variant={tab==="history"?"default":"outline"} disabled={busy||dirty||!!attempt} onClick={()=>setTab("history")}>Historial y reversión</Button></div>
   {notice&&<p role="status" className="rounded-md border p-3 text-sm">{notice}</p>}
   {error&&<p role="alert" className="rounded-md border border-destructive text-destructive p-3 text-sm">{error}</p>}
   {attempt&&<div role="status" className="rounded-md border p-3 text-sm space-y-2"><strong>Hay un intento anterior pendiente de comprobar.</strong><p>Podés verificar/reintentar exactamente los mismos {attempt.rows.length} productos. No se repetirá una operación ya confirmada. Si descartás el intento local, revisá el historial antes de volver a aplicar.</p><div className="flex gap-2 flex-wrap"><Button disabled={busy} onClick={()=>void submit(attempt)}>Verificar / reintentar</Button><Button disabled={busy} variant="outline" onClick={()=>{clearNormalizationAttempt(companyId,actorId);setAttempt(null);setDrafts({});setError("");void candidates.refetch();}}>Descartar intento local y volver a consultar</Button></div></div>}
   {tab==="review"?<>
    <div className="flex flex-wrap gap-2 items-center"><ClearableSearchInput aria-label="Buscar productos para normalizar" className="min-w-0" value={search} disabled={dirty||busy||!!attempt} placeholder="Nombre, SKU o característica" onValueChange={v=>changeReview(()=>{setSearch(v);setPage(1);})}/><span className="text-sm text-muted-foreground">{selected.length} aceptados</span>{dirty&&<Button variant="outline" onClick={()=>setDrafts({})} disabled={busy}>Limpiar selección</Button>}</div>
    {stale&&<p role="alert" className="text-sm text-destructive">Un producto cambió mientras revisabas. Limpiá la selección y consultá sus datos actuales.</p>}
    {candidates.isLoading?<DataState variant="loading" title="Consultando productos"/>:candidates.isError?<DataState variant="error" title="No se pudo consultar el catálogo" actionLabel="Reintentar" onAction={()=>void candidates.refetch()}/>:rows.length===0?<DataState variant="empty" title="No hay productos para revisar"/>:rows.map(row=><ReviewCard key={row.id+":"+row.updated_at} row={row} draft={drafts[row.id]??startingReview(row)} busy={busy||!!attempt} onChange={draft=>setDrafts(old=>({...old,[row.id]:draft}))}/>)}
    <div className="flex items-center justify-between gap-2"><Button disabled={page<=1||dirty||busy||!!attempt} variant="outline" onClick={()=>changeReview(()=>setPage(p=>p-1))}>Anterior</Button><span className="text-sm">Página {candidates.data?.page??page} · {candidates.data?.total??"—"} productos</span><Button disabled={page*25>=(candidates.data?.total??0)||dirty||busy||!!attempt} variant="outline" onClick={()=>changeReview(()=>setPage(p=>p+1))}>Siguiente</Button></div>
   </>:<>
    {history.isLoading?<DataState variant="loading" title="Consultando historial"/>:history.isError?<DataState variant="error" title="No se pudo consultar el historial" actionLabel="Reintentar" onAction={()=>void history.refetch()}/>:history.data?.rows.length===0?<DataState variant="empty" title="Todavía no hay cambios de normalización"/>:history.data?.rows.map(event=><article key={event.id} className="rounded-md border p-3 space-y-2"><div className="flex flex-wrap gap-2 justify-between"><p className="text-sm">{new Date(event.created_at).toLocaleString("es-AR")}</p><StatusBadge tone={event.reverted||event.reverts_event_id?"muted":"success"}>{event.reverted?"Revertida":event.reverts_event_id?"Reversión":"Aplicada"}</StatusBadge></div><div className="grid gap-2 sm:grid-cols-2"><div><p className="text-xs text-muted-foreground">Antes</p><strong className="text-sm break-words">{event.before_name}</strong><p className="text-xs">{describe(event.before_characteristics)}</p></div><div><p className="text-xs text-muted-foreground">Después</p><strong className="text-sm break-words">{event.after_name}</strong><p className="text-xs">{describe(event.after_characteristics)}</p></div></div>{!event.reverted&&!event.reverts_event_id&&<Button disabled={busy} variant="outline" size="sm" onClick={()=>setRevert(event)}>Revertir cambio</Button>}</article>)}
    <div className="flex justify-between"><Button variant="outline" disabled={historyPage<=1||busy} onClick={()=>setHistoryPage(p=>p-1)}>Anterior</Button><span>Página {history.data?.page??historyPage}</span><Button variant="outline" disabled={historyPage*25>=(history.data?.total??0)||busy} onClick={()=>setHistoryPage(p=>p+1)}>Siguiente</Button></div>
   </>}
  </div>
  <ConfirmDeleteDialog open={confirm} onOpenChange={setConfirm} title="¿Aplicar los productos revisados?" description={"Se guardarán únicamente los "+selected.length+" ítems aceptados. Los cambios de identidad serán auditados y podrán revertirse si no hubo ediciones posteriores."} confirmLabel="Confirmar cambios" tone="neutral" waitForResult isPending={busy} onConfirm={()=>void submit()}/>
  <ConfirmDeleteDialog open={!!revert} onOpenChange={v=>{if(!v)setRevert(null)}} title="¿Revertir la normalización?" description="Se restaura la ficha anterior solo si el producto no tuvo otros cambios. Documentos emitidos permanecen intactos." confirmLabel="Revertir" tone="neutral" waitForResult isPending={busy} onConfirm={()=>{if(revert)void undo(revert);}}/>
  <ConfirmDeleteDialog open={discard} onOpenChange={setDiscard} title="¿Salir sin aplicar?" description="La revisión que todavía no confirmaste se perderá." confirmLabel="Salir sin aplicar" tone="neutral" onConfirm={()=>{setDiscard(false);onClose();}}/>
 </EntityDialog>;
}

