import {useEffect,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {StatusBadge} from "@/components/common/VisualSystem";
import {DataState} from "@/components/common/DataState";
import {invalidateStockQueries} from "@/lib/invalidate";
import {costInvoiceKeys,listCostCandidates,type CostCandidate} from "./invoice-cost-api";
import {supplierAccountKeys} from "./supplier-account-api";
import {SupplierReturnError,cancelSupplierReturn,issueSupplierReturn,linkSupplierReturnCredit,listEligibleCredits,listSupplierReturns,supplierReturnsKeys,type SupplierReturn} from "./supplier-return-api";

const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Argentina/Buenos_Aires",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const qty=(s:string)=>s.trim()!==""&&Number.isFinite(Number(s))&&Number(s)>0&&Math.abs(Math.round(Number(s)*1000)/1000-Number(s))<1e-8?Number(s):null;
type Selection={item:CostCandidate;quantity:string};
type Props={companyId:string;supplierId:string;userId:string;canEdit:boolean;canCredit:boolean;onRisk:(risk:{dirty:boolean;busy:boolean})=>void};
const messageOf=(e:unknown)=>e instanceof Error&&e.message.length<250&&!/function|relation|SQL|constraint/i.test(e.message)?e.message:"No se pudo verificar la operación. Reintentá sin cambiar los datos.";
export function SupplierReturnPanel({companyId,supplierId,userId,canEdit,canCredit,onRisk}:Props){
 const qc=useQueryClient(),[page,setPage]=useState(1),[historyPage,setHistoryPage]=useState(1),[selected,setSelected]=useState<Selection[]>([]);
 const [reference,setReference]=useState(""),[date,setDate]=useState(today),[reason,setReason]=useState(""),[checked,setChecked]=useState(false);
 const [pending,setPending]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[restored,setRestored]=useState(false);
 const [cancel,setCancel]=useState<SupplierReturn|null>(null),[cancelReason,setCancelReason]=useState(""),[cancelCheck,setCancelCheck]=useState(false);
 const [link,setLink]=useState<SupplierReturn|null>(null),[creditId,setCreditId]=useState("");
 const key="supplier-return-draft:"+companyId+":"+supplierId+":"+userId;
 const candidates=useQuery({queryKey:costInvoiceKeys.list(companyId,supplierId,page),queryFn:()=>listCostCandidates(companyId,supplierId,page)});
 const history=useQuery({queryKey:supplierReturnsKeys.list(companyId,supplierId,historyPage),queryFn:()=>listSupplierReturns(companyId,supplierId,historyPage)});
 const credits=useQuery({queryKey:["supplier-return-eligible-credits",companyId,link?.id],enabled:!!link,queryFn:()=>listEligibleCredits(companyId,link!.id)});
 const dirty=selected.length>0||!!cancel||!!link||!!reference||!!reason;
 useEffect(()=>{onRisk({dirty,busy});return()=>onRisk({dirty:false,busy:false});},[dirty,busy,onRisk]);
 useEffect(()=>{try{const raw=sessionStorage.getItem(key);if(raw){const d=JSON.parse(raw);if(d.version===1&&Array.isArray(d.selected)){setSelected(d.selected);setReference(d.reference??"");setReason(d.reason??"");setDate(d.date??today());setChecked(d.checked===true);setPending(d.pending===true);}}}catch{sessionStorage.removeItem(key);}setRestored(true);},[key]);
 useEffect(()=>{if(!restored)return;if(!selected.length&&!reference&&!reason){sessionStorage.removeItem(key);return;}try{sessionStorage.setItem(key,JSON.stringify({version:1,selected,reference,reason,date,checked,pending}));}catch{/* No persistence guarantee. */}},[restored,key,selected,reference,reason,date,checked,pending]);
 const valid=selected.length>0&&selected.every(x=>{const n=qty(x.quantity);return n!==null&&n<=x.item.remaining_qty&&(x.item.unit!=="un"||Number.isInteger(n));});
 const canIssue=canEdit&&valid&&!!reference.trim()&&!!date&&!!reason.trim()&&checked;
 function toggle(item:CostCandidate){setSelected(old=>old.some(x=>x.item.id===item.id)?old.filter(x=>x.item.id!==item.id):[...old,{item,quantity:""}]);setChecked(false);}
 async function run(fn:()=>Promise<void>){if(busy)return;setBusy(true);setMessage("");setError("");try{await fn();}catch(e){setError(messageOf(e));}finally{setBusy(false);}}
 async function refresh(){await Promise.all([invalidateStockQueries(qc),qc.invalidateQueries({queryKey:costInvoiceKeys.all(companyId)}),qc.invalidateQueries({queryKey:supplierReturnsKeys.all(companyId)}),qc.invalidateQueries({queryKey:supplierAccountKeys.all(companyId)})]);}
 function reset(){setSelected([]);setReference("");setReason("");setDate(today());setChecked(false);setPending(false);}
 async function issue(){if(!canIssue)return;
  await run(async()=>{setPending(true);
   try{await issueSupplierReturn(companyId,supplierId,reference.trim(),date,reason.trim(),selected.map(x=>({receipt_line_id:x.item.id,quantity:qty(x.quantity)!})).sort((a,b)=>a.receipt_line_id.localeCompare(b.receipt_line_id)));}
   catch(e){if(e instanceof SupplierReturnError&&e.definite)setPending(false);throw e;}
   reset();await refresh();setMessage("Devolución registrada en las partidas elegidas. No se registró pago ni crédito automáticamente.");
  });
 }
 return <div className="space-y-4 min-w-0">
  <section className="rounded-lg border p-3 space-y-2"><h3 className="font-semibold">Material disponible para devolver</h3><p className="text-sm text-muted-foreground">Elegí una recepción original y la cantidad física que sale. Si esa partida se agotó, no se descuenta mercadería de otra compra.</p>
    {candidates.isLoading?<DataState variant="loading" title="Consultando partidas"/>:candidates.isError?<DataState variant="error" title="No se pudieron verificar las partidas" actionLabel="Reintentar" onAction={()=>void candidates.refetch()}/>:<><div className="border rounded-lg divide-y">{candidates.data?.rows.map(row=><div key={row.id} className="flex flex-wrap items-center gap-2 p-2.5 text-sm"><input type="checkbox" aria-label={"Devolver "+row.name+" "+row.sku} disabled={!canEdit||busy||pending||row.remaining_qty<=0} checked={selected.some(x=>x.item.id===row.id)} onChange={()=>toggle(row)}/><div className="flex-1 min-w-32"><b>{row.name}</b><p className="text-xs text-muted-foreground">{row.sku} · {row.reference||"Recepción"} · {row.order_number?"OC #"+row.order_number:"Compra directa"}</p></div><span className="tabular-nums">{row.remaining_qty} {row.unit} disponibles</span><StatusBadge tone={row.remaining_qty>0?"success":"muted"}>{row.remaining_qty>0?"Disponible":"Agotado"}</StatusBadge></div>)}{!candidates.data?.rows.length&&<p className="p-3 text-sm text-muted-foreground">Sin recepciones verificadas.</p>}</div>
      {(candidates.data?.total??0)>20&&<div className="flex items-center gap-2 justify-end"><Button variant="outline" size="sm" disabled={page===1||pending} onClick={()=>setPage(n=>n-1)}>Anterior</Button><span className="text-xs">{page} / {Math.ceil((candidates.data?.total??0)/20)}</span><Button variant="outline" size="sm" disabled={page*20>=(candidates.data?.total??0)||pending} onClick={()=>setPage(n=>n+1)}>Siguiente</Button></div>}</>}
  </section>
  {!!selected.length&&<section className="border rounded-lg p-3 space-y-3"><h3 className="font-semibold">Revisar devolución</h3><fieldset disabled={busy||pending} className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3"><label className="grid gap-1 text-xs">Referencia de devolución<Input value={reference} onChange={e=>{setReference(e.target.value);setChecked(false);}}/></label><label className="grid gap-1 text-xs">Fecha<Input type="date" value={date} onChange={e=>{setDate(e.target.value);setChecked(false);}}/></label><label className="grid gap-1 text-xs">Motivo<Input value={reason} onChange={e=>{setReason(e.target.value);setChecked(false);}}/></label></div>
      {selected.map(row=><div key={row.item.id} className="rounded border p-2 flex flex-wrap items-center gap-2"><div className="flex-1"><b className="text-sm">{row.item.name}</b><p className="text-xs">{row.item.remaining_qty} {row.item.unit} disponibles de la partida</p></div><label className="grid gap-1 text-xs">Cantidad a devolver ({row.item.unit})<Input className="w-32" type="number" min="0" max={row.item.remaining_qty} step={row.item.unit==="un"?"1":".001"} value={row.quantity} onChange={e=>{setSelected(old=>old.map(x=>x.item.id===row.item.id?{...x,quantity:e.target.value}:x));setChecked(false);}}/></label></div>)}
      <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> Confirmo la salida física al proveedor y las partidas elegidas. Las notas de crédito se registran aparte.</label>
    </fieldset>
    {pending&&<p className="text-xs text-warning">Confirmación pendiente. Reintentá esta misma devolución sin modificar sus datos.</p>}
    <div className="flex flex-wrap gap-2 justify-end"><Button variant="outline" disabled={busy||pending} onClick={reset}>Descartar</Button><Button disabled={busy||!canIssue} onClick={()=>void issue()}>{pending?"Reintentar misma devolución":"Confirmar salida al proveedor"}</Button></div>
  </section>}
  <section className="border rounded-lg p-3 space-y-2"><h3 className="font-semibold">Historial de devoluciones</h3>
   {history.isLoading?<DataState variant="loading" title="Consultando devoluciones"/>:history.isError?<DataState variant="error" title="No se pudo consultar el historial" actionLabel="Reintentar" onAction={()=>void history.refetch()}/>:<>
    <div className="divide-y border rounded-lg">{history.data?.rows.map(h=><div key={h.id} className="p-3 space-y-2"><div className="flex flex-wrap items-center gap-2 text-sm"><div className="flex-1"><b>{h.reference}</b><p className="text-xs text-muted-foreground">{h.return_date} · {h.reason}</p></div><StatusBadge tone={h.status==="ISSUED"?"success":"muted"}>{h.status==="ISSUED"?"Devuelto":"Anulado"}</StatusBadge>{canEdit&&h.status==="ISSUED"&&<>{canCredit&&<Button size="sm" variant="outline" disabled={busy||pending||dirty} onClick={()=>{setLink(h);setCreditId("");}}>Vincular nota de crédito</Button>}<Button size="sm" variant="outline" disabled={busy||pending||dirty||!!h.credits?.some(c=>!c.cancelled_at)} onClick={()=>{setCancel(h);setCancelReason("");setCancelCheck(false);}}>Anular devolución</Button></>}</div><div className="text-xs">{h.lines?.map(l=><p key={l.id}>{l.item_name} · {l.sku}: {l.quantity} {l.stock_unit}</p>)}{h.credits?.map(c=><p key={c.id}>Nota de crédito {c.reference} · {c.currency} {c.amount.toLocaleString("es-AR")}{c.cancelled_at?" · Anulada":""}</p>)}</div></div>)}{!history.data?.rows.length&&<p className="p-3 text-sm text-muted-foreground">Sin devoluciones.</p>}</div>
    {(history.data?.total??0)>20&&<div className="flex items-center gap-2 justify-end"><Button variant="outline" size="sm" disabled={historyPage===1||busy} onClick={()=>setHistoryPage(n=>n-1)}>Anterior</Button><span className="text-xs">{historyPage} / {Math.ceil((history.data?.total??0)/20)}</span><Button variant="outline" size="sm" disabled={historyPage*20>=(history.data?.total??0)||busy} onClick={()=>setHistoryPage(n=>n+1)}>Siguiente</Button></div>}
   </>}
  </section>
  {link&&<section className="border rounded-lg p-3 space-y-2"><h3 className="font-semibold">Nota de crédito para {link.reference}</h3><p className="text-xs text-muted-foreground">Primero registrá la nota recibida en Cuenta de proveedor. Vincularla no modifica los importes.</p>
   {credits.isLoading?<DataState variant="loading" title="Consultando notas"/>:credits.isError?<DataState variant="error" title="No se pudieron verificar notas" actionLabel="Reintentar" onAction={()=>void credits.refetch()}/>:<select aria-label="Nota de crédito del proveedor" value={creditId} className="border rounded-md bg-background h-9 w-full px-2" onChange={e=>setCreditId(e.target.value)}><option value="">Seleccionar nota de crédito</option>{credits.data?.map(c=><option key={c.id} value={c.id}>{c.credit_reference} · Factura {c.invoice_number} · {c.currency} {c.amount}</option>)}</select>}
   <div className="flex gap-2 justify-end"><Button variant="outline" disabled={busy} onClick={()=>setLink(null)}>Cerrar</Button><Button disabled={!creditId||busy} onClick={()=>void run(async()=>{await linkSupplierReturnCredit(companyId,link.id,creditId);setLink(null);await refresh();setMessage("Nota vinculada sin modificar stock ni deuda.");})}>Vincular</Button></div>
  </section>}
  {cancel&&<section className="border rounded-lg p-3 space-y-2"><h3 className="font-semibold">Anular devolución {cancel.reference}</h3><p className="text-sm">Solamente si el registro fue erróneo o la mercadería regresó físicamente. Se restaura la partida original y no se cancela dinero automáticamente.</p><Input aria-label="Motivo de anulación" value={cancelReason} onChange={e=>{setCancelReason(e.target.value);setCancelCheck(false);}}/><label className="flex gap-2 text-sm"><input type="checkbox" checked={cancelCheck} onChange={e=>setCancelCheck(e.target.checked)}/> Confirmo que corresponde revertir la salida física.</label><div className="flex gap-2 justify-end"><Button variant="outline" disabled={busy} onClick={()=>setCancel(null)}>Cerrar</Button><Button variant="destructive" disabled={busy||!cancelCheck||!cancelReason.trim()} onClick={()=>void run(async()=>{await cancelSupplierReturn(companyId,cancel.id,cancelReason.trim());setCancel(null);await refresh();setMessage("Devolución anulada. La partida y el historial se conservan.");})}>Confirmar anulación</Button></div></section>}
  {error&&<p role="alert" className="border rounded-md p-3 text-sm text-destructive">{error}</p>}{message&&<p role="status" className="border rounded-md p-3 text-sm">{message}</p>}
 </div>;
}
