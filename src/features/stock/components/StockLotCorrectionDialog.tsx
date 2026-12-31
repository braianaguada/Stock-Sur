import { useRef,useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { EntityDialog } from "@/components/common/EntityDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { invalidateStockQueries } from "@/lib/invalidate";
import { parsePriceDraft } from "@/features/price-lists/utils";
import { formatStockBalance } from "@/lib/stock-existence";
import { type StockCostLot,type ManualCostSource } from "../cost-lots";
import { correctLotCost,definiteCorrectionRejection,recoverLotCostCorrection,stockLotCorrectionKey,validateLotCostCorrectionDraft,type LotCostCorrectionAttempt,type LotCostCorrectionDraft } from "../lot-cost-correction";
const money=(value:number|null|undefined)=>value==null?"Sin costo confirmado":value.toLocaleString("es-AR",{style:"currency",currency:"ARS"});
const sourceLabel=(value:ManualCostSource)=>value==="ESTIMATED"?"Estimado":"Documentado";
const date=(value:string)=>new Date(value).toLocaleString("es-AR");
type Props={companyId:string;actorId:string;lot:StockCostLot;unit:string;canEdit:boolean;onClose:()=>void;onSaved:(source:ManualCostSource)=>void};
export function StockLotCorrectionDialog({companyId,actorId,lot,unit,canEdit,onClose,onSaved}:Props){
 const qc=useQueryClient();
 const key=stockLotCorrectionKey(companyId,actorId,lot.id);
 const [recovery]=useState(()=>{try{return {attempt:recoverLotCostCorrection(sessionStorage.getItem(key),{companyId,actorId,lotId:lot.id}),blocked:false};}catch{return {attempt:null,blocked:true}}});
 const [attempt,setAttempt]=useState<LotCostCorrectionAttempt|null>(recovery.attempt);
 const initial:LotCostCorrectionDraft={cost:lot.unit_cost_ars===null?"":String(lot.unit_cost_ars),costSource:"",reason:"",reference:""};
 const [draft,setDraft]=useState<LotCostCorrectionDraft>(attempt?{cost:String(attempt.unitCostArs),costSource:attempt.costSource!,reason:attempt.reason!,reference:attempt.reference!}:initial);
 const [confirmed,setConfirmed]=useState(Boolean(attempt));
 const [busy,setBusy]=useState(false); const running=useRef(false);
 const [error,setError]=useState("");const [discard,setDiscard]=useState(false);
 const eligible=Boolean(canEdit&&!recovery.blocked&&(lot.can_correct_cost===true||attempt));
 const editable=eligible&&!busy&&!attempt;
 const dirty=!attempt&&(JSON.stringify(draft)!==JSON.stringify(initial)||confirmed);
 useNavigationRisk({dirty,busy,protectReload:true});
 const validation=validateLotCostCorrectionDraft(draft);
 const cost=parsePriceDraft(draft.cost);
 const reviewedBalance=attempt?.expectedRemainingQuantity??lot.remaining_quantity;
 const currentValue=lot.remaining_value_ars;
 const after=cost===null?null:reviewedBalance*cost;
 function patch(values:Partial<LotCostCorrectionDraft>){setDraft(old=>({...old,...values}));setConfirmed(false);setError("");}
 function close(){if(busy)return;if(dirty){setDiscard(true);return;}onClose();}
 async function save(){
  if(!eligible||running.current||!confirmed||validation||cost===null)return;
  const operation:LotCostCorrectionAttempt=attempt??{id:crypto.randomUUID(),companyId,actorId,lotId:lot.id,unitCostArs:cost,costSource:draft.costSource as ManualCostSource,reason:draft.reason.trim(),reference:draft.reference.trim(),expectedRevisionId:lot.manual_revision_id??null,expectedRemainingQuantity:lot.remaining_quantity};
  running.current=true;setBusy(true);setError("");
  try{
   sessionStorage.setItem(key,JSON.stringify(operation));setAttempt(operation);
   const event=await correctLotCost(operation);
   sessionStorage.removeItem(key);setAttempt(null);
   await invalidateStockQueries(qc);
   // The server's remaining-balance snapshot is authoritative.
   if(event.balance_at_confirmation===operation.expectedRemainingQuantity)onSaved(event.cost_source);
  }catch(err){
   if(!attempt&&definiteCorrectionRejection(err)){try{sessionStorage.removeItem(key)}catch{/* Keep fail-closed */}setAttempt(null);setConfirmed(false);setError("No se registró el ajuste. Verificá el saldo, los permisos y el historial de la partida antes de volver a confirmar.");}
   else setError("No se pudo confirmar el ajuste. Se conserva el identificador y los datos exactos; verificá o reintentá sin duplicarlo.");
  }finally{running.current=false;setBusy(false);}
 }
 return <>
 <EntityDialog open onOpenChange={open=>{if(!open)close();}} mobileFullScreen busy={busy} focusHeading contentClassName="sm:max-w-2xl"
  title={eligible?(attempt?"Verificar corrección pendiente":lot.unit_cost_ars===null?"Completar costo de partida":"Corregir costo de partida"):"Historial de costo de partida"}
  description="El ajuste sólo afecta la valuación del saldo disponible. No registra entradas, no cambia próximos precios ni reescribe salidas históricas."
  footer={<><Button variant="outline" disabled={busy} onClick={close}>{attempt?"Cerrar conservando solicitud":"Cerrar"}</Button>{eligible&&<Button disabled={busy||!confirmed||Boolean(validation)||reviewedBalance<=0} onClick={()=>void save()}>{busy?"Comprobando…":attempt?"Verificar / reintentar mismo ajuste":"Confirmar corrección"}</Button>}</>}>
 <div className="space-y-4">
  {recovery.blocked&&<p role="alert" className="text-sm text-destructive">No se pudo recuperar una solicitud anterior. No generamos otra corrección hasta verificar el historial.</p>}
  {error&&<p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-sm text-destructive">{error}</p>}
  <div className="grid grid-cols-2 gap-2 rounded-lg border p-3 text-sm">
   <div><p className="text-xs text-muted-foreground">Cantidad original</p><strong>{formatStockBalance(lot.received_quantity)} {unit}</strong></div>
   <div><p className="text-xs text-muted-foreground">Saldo revisado</p><strong>{formatStockBalance(reviewedBalance)} {unit}</strong></div>
   <div><p className="text-xs text-muted-foreground">Unidad de costo original</p><strong>{money(lot.original_unit_cost_ars===undefined?lot.unit_cost_ars:lot.original_unit_cost_ars)}</strong></div>
   <div><p className="text-xs text-muted-foreground">Costo vigente de la partida</p><strong>{money(lot.unit_cost_ars)}</strong>{lot.manual_cost_source&&<span className="ml-1 text-xs text-muted-foreground">{sourceLabel(lot.manual_cost_source)}</span>}</div>
  </div>
  {eligible&&<section className="space-y-3">
   {attempt&&<p role="status" className="rounded-md border bg-muted/20 p-2 text-sm">Solicitud pendiente. Se reutilizarán los valores y la revisión originales aunque el saldo actual haya cambiado.</p>}
   <div className="space-y-1"><Label htmlFor="lot-correction-cost">Nuevo costo real neto (ARS por {unit})</Label><Input id="lot-correction-cost" type="number" min={0} step="any" placeholder="Sin confirmar" value={draft.cost} disabled={!editable} onChange={e=>patch({cost:e.target.value})}/></div>
   <fieldset className="space-y-1"><legend className="text-sm font-medium">Origen del costo *</legend>
    <label className="flex items-start gap-2 rounded-md border p-2 text-sm"><input type="radio" name="lot-cost-source" checked={draft.costSource==="DOCUMENTED"} disabled={!editable} onChange={()=>patch({costSource:"DOCUMENTED"})}/><span>Documentado <small className="block text-muted-foreground">Existe evidencia del valor real neto; se incorpora al capital confirmado del saldo.</small></span></label>
    <label className="flex items-start gap-2 rounded-md border p-2 text-sm"><input type="radio" name="lot-cost-source" checked={draft.costSource==="ESTIMATED"} disabled={!editable} onChange={()=>patch({costSource:"ESTIMATED"})}/><span>Estimado <small className="block text-muted-foreground">Sólo referencia; se muestra separado del capital confirmado y no asigna costo histórico a salidas.</small></span></label>
   </fieldset>
   <div className="space-y-1"><Label htmlFor="lot-correction-reason">Motivo *</Label><Textarea id="lot-correction-reason" maxLength={500} rows={2} value={draft.reason} disabled={!editable} onChange={e=>patch({reason:e.target.value})}/></div>
   <div className="space-y-1"><Label htmlFor="lot-correction-reference">Evidencia o método de estimación *</Label><Textarea id="lot-correction-reference" maxLength={500} rows={2} value={draft.reference} disabled={!editable} placeholder="Comprobante de origen, identificación o fundamento" onChange={e=>patch({reference:e.target.value})}/></div>
   <div className="grid grid-cols-2 gap-2 rounded-lg border p-3 text-sm">
    <div><p className="text-xs text-muted-foreground">Valor disponible antes</p><strong>{money(currentValue)}</strong></div>
    <div><p className="text-xs text-muted-foreground">Valor propuesto del saldo revisado</p><strong>{money(after)}</strong></div>
   </div>
   <p className="text-xs text-muted-foreground">Si el saldo cambia antes de confirmar, el servidor rechazará el ajuste para que lo revises. Una estimación no revaloriza cantidades históricamente consumidas.</p>
   <label className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 p-2 text-sm"><input type="checkbox" checked={confirmed} disabled={!editable||Boolean(validation)} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo el motivo, la evidencia y el costo indicado para la cantidad disponible; no se sumará stock ni se cambiarán las listas de precios.</label>
  </section>}
  <section className="space-y-2"><h3 className="font-semibold">Historial de ajustes de esta partida</h3>
   {!lot.manual_cost_history?.length?<p className="text-sm text-muted-foreground">No hay ajustes manuales registrados.</p>:<div className="divide-y rounded-lg border">{lot.manual_cost_history.map(event=><div key={event.id} className="space-y-1 p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>Rev. {event.revision} · {sourceLabel(event.cost_source)}</strong><time className="text-xs text-muted-foreground">{date(event.created_at)}</time></div><p className="tabular-nums">{money(event.previous_unit_cost)} → {money(event.unit_cost_ars)} / {unit} · saldo confirmado {formatStockBalance(event.balance_at_confirmation)} {unit}</p><p className="break-words">{event.reason}</p>{event.reference&&<p className="break-words text-muted-foreground">Evidencia: {event.reference}</p>}</div>)}</div>}
  </section>
 </div>
 </EntityDialog>
 <UnsavedChangesDialog open={discard} onOpenChange={setDiscard} onDiscard={()=>{setDiscard(false);onClose();}}/>
 </>;
}
