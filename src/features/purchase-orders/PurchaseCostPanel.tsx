import {useEffect,useMemo,useRef,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {DataState} from "@/components/common/DataState";
import {StatusBadge,MetricCard,MetricGrid} from "@/components/common/VisualSystem";
import {AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogHeader,AlertDialogTitle} from "@/components/ui/alert-dialog";
import {invalidatePricingQueries,invalidateStockQueries} from "@/lib/invalidate";
import {readPurchaseEvidence,suggestReceiptHeader} from "./intake-ocr";
import {allocateMoney,amount,roundArs,cents} from "./invoice-cost-model";
import {applyInvoiceBaseCost,costInvoiceKeys,getInvoiceCostHistory,listCostCandidates,openInvoiceSource,postInvoiceCost,uploadInvoiceEvidence,type CostCandidate,type CostExpense,type InvoiceHistory,type InvoiceSource} from "./invoice-cost-api";

const money=(v:number)=>v.toLocaleString("es-AR",{style:"currency",currency:"ARS",maximumFractionDigits:2});
const display=(v:number|null)=>v===null?"Sin confirmar":money(v);
type Allocation={item:CostCandidate;net:string;supplier:string;outside:string};
type ExpenseDraft={id:string;reference:string;payee:string;category:string;amount:string;tax:string};
type Props={companyId:string;supplierId:string;userId:string;canEdit:boolean;canPrice:boolean;onRisk:(value:{dirty:boolean;busy:boolean})=>void};
const safeMessage=(err:unknown)=>{const msg=err instanceof Error?err.message:"";return msg.length>0&&msg.length<250&&!/function|relation|constraint|column|SQL|schema/i.test(msg)?msg:"No se pudo verificar la operación. Reintentá sin cambiar el comprobante.";};

export function PurchaseCostPanel({companyId,supplierId,userId,canEdit,canPrice,onRisk}:Props){
 const qc=useQueryClient(),fileRef=useRef<HTMLInputElement>(null),running=useRef(false);
 const [page,setPage]=useState(1);
 const query=useQuery({queryKey:costInvoiceKeys.list(companyId,supplierId,page),queryFn:()=>listCostCandidates(companyId,supplierId,page)});
 const [selected,setSelected]=useState<Allocation[]>([]);
 const [source,setSource]=useState<InvoiceSource|null>(null);
 const [revision,setRevision]=useState(0),[invoiceId,setInvoiceId]=useState("");
 const [history,setHistory]=useState<InvoiceHistory|null>(null);
 const [number,setNumber]=useState(""),[date,setDate]=useState(""),[currency,setCurrency]=useState<"ARS"|"USD">("ARS");
 const [rate,setRate]=useState("1"),[net,setNet]=useState(""),[vat,setVat]=useState("0"),[supplierCharges,setSupplierCharges]=useState("0");
 const [expenses,setExpenses]=useState<ExpenseDraft[]>([]),[reason,setReason]=useState(""),[extracted,setExtracted]=useState("");
 const [busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [openConfirm,setOpenConfirm]=useState(false),[priceConfirm,setPriceConfirm]=useState<CostCandidate|null>(null),[original,setOriginal]=useState("");

 const draftKey="purchase-cost-draft:"+companyId+":"+supplierId+":"+userId;
 const [restored,setRestored]=useState(false),[discardOpen,setDiscardOpen]=useState(false);
 useEffect(()=>{
  try{
   const raw=sessionStorage.getItem(draftKey);
   if(raw){const v=JSON.parse(raw);if(v.version===1&&Array.isArray(v.selected)&&Array.isArray(v.expenses)){
      setSelected(v.selected);setSource(v.source??null);setRevision(v.revision??0);setInvoiceId(v.invoiceId??"");
      setNumber(v.number??"");setDate(v.date??"");setCurrency(v.currency==="USD"?"USD":"ARS");setRate(v.rate??"1");
      setNet(v.net??"");setVat(v.vat??"0");setSupplierCharges(v.supplierCharges??"0");setExpenses(v.expenses);setReason(v.reason??"");setExtracted(v.extracted??"");setDirty(true);
   }}
  }catch{sessionStorage.removeItem(draftKey);}
  setRestored(true);
 },[draftKey]);
 useEffect(()=>{
   if(!restored)return;
   if(!dirty){sessionStorage.removeItem(draftKey);return;}
   try{sessionStorage.setItem(draftKey,JSON.stringify({version:1,selected,source,revision,invoiceId,number,date,currency,rate,net,vat,supplierCharges,expenses,reason,extracted}));}
   catch{/* Data remains visible in memory; do not claim draft persisted. */}
 },[restored,dirty,draftKey,selected,source,revision,invoiceId,number,date,currency,rate,net,vat,supplierCharges,expenses,reason,extracted]);

 const nums=[amount(net),amount(vat),amount(supplierCharges)],exchange=currency==="ARS"?1:Number(rate);
 const exchangeValid=Number.isFinite(exchange)&&exchange>0&&exchange<=1e9;
 const invoiceNet=nums[0]===null||!exchangeValid?null:roundArs(nums[0],exchange);
 const invoiceVat=nums[1]===null||!exchangeValid?null:roundArs(nums[1],exchange);
 const invoiceCharges=nums[2]===null||!exchangeValid?null:roundArs(nums[2],exchange);
 const outsideTotal=expenses.every(x=>amount(x.amount)!==null)?expenses.reduce((a,x)=>a+cents(amount(x.amount)!),0)/100:null;
 const outsideTax=expenses.every(x=>amount(x.tax)!==null)?expenses.reduce((a,x)=>a+cents(amount(x.tax)!),0)/100:null;
 const selectedTotals=useMemo(()=>["net","supplier","outside"].map(key=>selected.every(x=>amount(x[key as "net"|"supplier"|"outside"])!==null)?selected.reduce((a,x)=>a+cents(amount(x[key as "net"|"supplier"|"outside"])!),0)/100:null),[selected]);
 const goodTotals=invoiceNet!==null&&invoiceCharges!==null&&outsideTotal!==null&&selectedTotals.every(x=>x!==null)&&cents(invoiceNet)===cents(selectedTotals[0]!)&&cents(invoiceCharges)===cents(selectedTotals[1]!)&&cents(outsideTotal)===cents(selectedTotals[2]!);
 const expenseValid=expenses.every(e=>e.reference.trim()&&e.payee.trim()&&e.category.trim()&&amount(e.amount)!==null&&amount(e.tax)!==null);
 const canPost=canEdit&&!!source&&selected.length>0&&goodTotals&&invoiceVat!==null&&expenseValid&&!!number.trim()&&!!date&&(revision===0||!!reason.trim());
 useEffect(()=>{onRisk({dirty,busy});return()=>onRisk({dirty:false,busy:false});},[dirty,busy,onRisk]);
 function edit(fn:()=>void){fn();setDirty(true);setError("");}
 async function run(fn:()=>Promise<void>){if(running.current)return;running.current=true;setBusy(true);setError("");setMessage("");try{await fn();}catch(err){setError(safeMessage(err));}finally{running.current=false;setBusy(false);}}
 async function refresh(){await Promise.all([qc.invalidateQueries({queryKey:costInvoiceKeys.all(companyId)}),invalidateStockQueries(qc),invalidatePricingQueries(qc)]);}
 function toggle(row:CostCandidate){
  if(revision||row.invoice_id)return;
  edit(()=>setSelected(old=>old.some(x=>x.item.id===row.id)?old.filter(x=>x.item.id!==row.id):[...old,{item:row,net:"",supplier:"0",outside:"0"}]));
 }
 function patch(id:string,key:"net"|"supplier"|"outside",value:string){edit(()=>setSelected(old=>old.map(x=>x.item.id===id?{...x,[key]:value}:x)));}
 function distribute(){
  try{if(invoiceCharges===null||outsideTotal===null||selected.some(x=>amount(x.net)===null))throw new Error("Completá el neto por renglón y los gastos.");
   const weights=selected.map(x=>amount(x.net)!);const a=allocateMoney(invoiceCharges,weights),b=allocateMoney(outsideTotal,weights);
   edit(()=>setSelected(old=>old.map((x,i)=>({...x,supplier:String(a[i]),outside:String(b[i])}))));
  }catch(err){setError(safeMessage(err));}
 }
 async function upload(file:File){await run(async()=>{
  const src=await uploadInvoiceEvidence(companyId,supplierId,file);setSource(src);setDirty(true);
  try{const result=await readPurchaseEvidence(file,setMessage),header=suggestReceiptHeader(result.lines);setExtracted(result.text);
   if(header.documentType==="REMITO")setMessage("El original parece un remito. Verificá que sea la factura antes de confirmar.");
   if(header.documentNumber)setNumber(old=>old||header.documentNumber!);if(header.documentDate)setDate(old=>old||header.documentDate!);
   if(!result.complete)setMessage("Lectura parcial. Comprobá todas las cifras en el documento original.");
  }catch{setMessage("Original guardado; lectura no disponible. Revisá manualmente.");}
 });}
 async function loadExisting(row:CostCandidate){
  if(!row.invoice_id||dirty||busy)return;
  await run(async()=>{
   const h=await getInvoiceCostHistory(companyId,row.invoice_id!);const current=h.events[0];if(!current)throw new Error("No se pudo verificar la revisión.");
   // Load exact candidates from pages; no fabricated historical row.
   const all:CostCandidate[]=[];let n=1;for(;;){const rs=await listCostCandidates(companyId,supplierId,n,row.invoice_id);all.push(...rs.rows);if(all.length>=rs.total||!rs.rows.length)break;n++;if(n>100)throw new Error("Demasiados renglones para localizar la factura.");}
   const allocations=current.lines.map(l=>{const item=all.find(x=>x.id===l.receipt_line_id);if(!item)throw new Error("No se pudo verificar la partida histórica.");return {item,net:String(l.net_ars),supplier:String(l.supplier_charges_ars),outside:String(l.outside_charges_ars)};});
   setHistory(h);setRevision(h.invoice.current_revision);setInvoiceId(h.invoice.id);setSource({receiptIntakeId:h.invoice.receipt_intake_id,costEvidenceId:h.invoice.cost_evidence_id,fileName:"Original de factura",path:h.source_path});
   setNumber(h.invoice.invoice_number);setDate(current.issue_date);setCurrency(current.currency);setRate(String(current.exchange_rate));setNet(String(current.source_net));setVat(String(current.source_vat));setSupplierCharges(String(current.source_supplier_charges));setExpenses(current.expenses.map(e=>({id:crypto.randomUUID(),reference:e.reference!,payee:e.payee!,category:e.category!,amount:String(e.amount_ars),tax:String(e.tax_ars??0)})));setSelected(allocations);setReason("");setExtracted("");setOriginal("");setDirty(false);
  });
 }
 function reset(){setSelected([]);setSource(null);setHistory(null);setRevision(0);setInvoiceId("");setNumber("");setDate("");setCurrency("ARS");setRate("1");setNet("");setVat("0");setSupplierCharges("0");setExpenses([]);setReason("");setExtracted("");setOriginal("");setDirty(false);}
 async function post(){
  setOpenConfirm(false);if(!source||!canPost)return;
  await run(async()=>{
   const expenseRows:CostExpense[]=expenses.map(e=>({reference:e.reference.trim(),payee:e.payee.trim(),category:e.category.trim(),amount_ars:amount(e.amount)!,tax_ars:amount(e.tax)!}));
   const result=await postInvoiceCost({companyId,supplierId,source,number:number.trim(),date,currency,rate:exchange,net:nums[0]!,vat:nums[1]!,supplierCharges:nums[2]!,expenses:expenseRows,
    lines:selected.map(x=>({receipt_line_id:x.item.id,net_ars:amount(x.net)!,supplier_charges_ars:amount(x.supplier)!,outside_charges_ars:amount(x.outside)!})).sort((a,b)=>a.receipt_line_id.localeCompare(b.receipt_line_id)),revision,reason});
   reset();await refresh();setMessage("Factura conciliada. Revisión "+result.revision+" registrada sin modificar cantidades, Caja ni precios de lista.");
  });
 }
 async function applyCost(){const row=priceConfirm;setPriceConfirm(null);if(!row||!row.valuation_event_id)return;await run(async()=>{await applyInvoiceBaseCost(companyId,row.item_id,row.valuation_event_id!,row.base_cost);await refresh();setMessage("Costo base actualizado. Las listas calculadas se actualizan automáticamente y los precios personalizados se conservan.");});}
 return <div className="min-w-0 space-y-4">
  <section className="rounded-lg border p-3 space-y-2">
   <div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-semibold">Recepciones y costos reales</h3><p className="text-xs text-muted-foreground">Elegí renglones recibidos. Una factura no vuelve a ingresar existencias. Los gastos deben corresponder al documento.</p></div><span className="text-xs text-muted-foreground">{query.data?.total??"—"} renglones</span></div>
   {query.isLoading?<DataState variant="loading" title="Consultando recepciones"/>:query.isError?<DataState variant="error" title="No se pudieron consultar las recepciones" actionLabel="Reintentar" onAction={()=>void query.refetch()}/>:<>
    <div className="rounded-md border divide-y">{query.data?.rows.map(row=><div key={row.id} className="grid grid-cols-[auto_minmax(0,1fr)] sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 p-3 text-sm items-center">
     <input aria-label={"Elegir "+row.name+" "+row.sku} type="checkbox" checked={selected.some(x=>x.item.id===row.id)} disabled={!canEdit||busy||!!row.invoice_id||revision>0} onChange={()=>toggle(row)}/>
     <div><b className="break-words">{row.name}</b><p className="text-xs text-muted-foreground break-words">SKU {row.sku} · {row.order_number?"OC #"+row.order_number:"Compra directa"} · {row.reference||new Date(row.received_at).toLocaleDateString("es-AR")}</p><p className="text-xs">{row.stock_quantity} {row.unit} recibidos · {row.remaining_qty} {row.unit} disponibles</p></div>
     <div className="col-start-2 sm:col-start-auto"><span className="text-xs text-muted-foreground block">Costo original / costo puesto</span><b className="tabular-nums">{display(row.original_unit_cost)} / {display(row.landed_unit_cost??row.original_unit_cost)}</b></div>
     <div className="col-start-2 sm:col-start-auto flex flex-wrap gap-1"><StatusBadge tone={row.invoice_id?"success":"warning"}>{row.invoice_id?"Conciliado":"Por conciliar"}</StatusBadge>{row.invoice_id&&<Button variant="outline" size="sm" disabled={busy||dirty} onClick={()=>void loadExisting(row)}>Ver factura</Button>}{canPrice&&row.valuation_event_id&&row.is_latest_purchase&&<Button variant="outline" size="sm" onClick={()=>setPriceConfirm(row)} disabled={busy||dirty||row.net_unit_cost===row.base_cost}>Actualizar costo base</Button>}</div>
    </div>)}
    {!query.data?.rows.length&&<p className="p-3 text-sm text-muted-foreground">Sin recepciones para este proveedor. Primero registrá la entrega física.</p>}</div>
    {(query.data?.total??0)>20&&<div className="flex gap-2 justify-end items-center"><Button variant="outline" size="sm" disabled={page===1||busy} onClick={()=>setPage(n=>n-1)}>Anterior</Button><span>{page} / {Math.ceil((query.data?.total??0)/20)}</span><Button variant="outline" size="sm" disabled={page*20>=(query.data?.total??0)||busy} onClick={()=>setPage(n=>n+1)}>Siguiente</Button></div>}
   </>}
  </section>
  {(selected.length>0||source||history)&&<section className="rounded-lg border p-3 space-y-4">
   <div className="flex items-start justify-between gap-2"><div><h3 className="font-semibold">{revision?"Factura conciliada · revisión "+revision:"Conciliar factura y gastos"}</h3><p className="text-xs text-muted-foreground">El IVA recuperable no forma parte del costo de mercadería. Los gastos ya incluidos no se cargan nuevamente.</p></div><Button type="button" size="sm" variant="outline" disabled={busy||dirty} onClick={reset}>Nueva conciliación</Button></div>
   {error&&<p role="alert" className="rounded-md border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}{message&&<p role="status" className="rounded-md border p-3 text-sm">{message}</p>}
   <div className="flex flex-wrap gap-2 items-center"><input type="file" ref={fileRef} className="sr-only" accept="application/pdf,image/jpeg,image/png,image/webp" aria-label="Cargar factura privada" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void upload(f);}}/>
    {canEdit&&!revision&&<Button variant="outline" type="button" onClick={()=>fileRef.current?.click()} disabled={busy}>Cargar factura PDF/foto</Button>}{source&&<span className="text-sm break-all">{source.fileName}</span>}
    {source?.path&&<Button variant="outline" size="sm" disabled={busy} onClick={()=>void run(async()=>setOriginal(await openInvoiceSource(source.path)))}>Ver original privado</Button>}{original&&<a href={original} target="_blank" rel="noopener noreferrer" className="underline text-sm text-primary">Abrir original</a>}
   </div>
   {!!extracted&&<details className="rounded border p-2 text-sm"><summary>Texto leído localmente (solo referencia)</summary><pre className="whitespace-pre-wrap break-words max-h-48 overflow-y-auto text-xs">{extracted}</pre></details>}
   <fieldset disabled={!canEdit||busy} className="space-y-3 min-w-0">
    <div className="grid gap-2 grid-cols-1 sm:grid-cols-3">
     <label className="grid gap-1 text-xs font-medium">Número de factura<Input value={number} disabled={revision>0} onChange={e=>edit(()=>setNumber(e.target.value))}/></label>
     <label className="grid gap-1 text-xs font-medium">Fecha<Input type="date" value={date} onChange={e=>edit(()=>setDate(e.target.value))}/></label>
     <label className="grid gap-1 text-xs font-medium">Moneda<select value={currency} className="h-9 border rounded-md bg-background px-2" onChange={e=>edit(()=>{setCurrency(e.target.value as "ARS"|"USD");setRate(e.target.value==="ARS"?"1":"");})}><option>ARS</option><option>USD</option></select></label>
     {currency==="USD"&&<label className="grid gap-1 text-xs font-medium">Tipo de cambio documentado<Input type="number" step="any" min="0" value={rate} onChange={e=>edit(()=>setRate(e.target.value))}/></label>}
     <label className="grid gap-1 text-xs font-medium">Mercadería neta ({currency})<Input type="number" min="0" step="0.01" value={net} onChange={e=>edit(()=>setNet(e.target.value))}/></label>
     <label className="grid gap-1 text-xs font-medium">IVA recuperable ({currency})<Input type="number" min="0" step="0.01" value={vat} onChange={e=>edit(()=>setVat(e.target.value))}/></label>
     <label className="grid gap-1 text-xs font-medium">Otros cargos de factura, netos ({currency})<Input type="number" min="0" step="0.01" value={supplierCharges} onChange={e=>edit(()=>setSupplierCharges(e.target.value))}/></label>
    </div>
    <div className="rounded-md border p-3 space-y-2"><div className="flex justify-between items-center gap-2"><h4 className="font-semibold text-sm">Gastos externos no incluidos</h4><Button size="sm" variant="outline" onClick={()=>edit(()=>setExpenses(old=>[...old,{id:crypto.randomUUID(),reference:"",payee:"",category:"Flete",amount:"",tax:"0"}]))}>Agregar gasto</Button></div>
     {expenses.map(e=><div key={e.id} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_1fr_auto] gap-2">{(["reference","payee","category","amount","tax"] as const).map((k,i)=><label className="grid gap-1 text-xs" key={k}>{["Referencia","Pagadero a","Concepto","Importe neto ARS","IVA recuperable ARS"][i]}<Input value={e[k]} type={(k==="amount"||k==="tax")?"number":"text"} min={(k==="amount"||k==="tax")?0:undefined} step={(k==="amount"||k==="tax")?"0.01":undefined} onChange={event=>edit(()=>setExpenses(old=>old.map(x=>x.id===e.id?{...x,[k]:event.target.value}:x)))}/></label>)}<Button variant="ghost" onClick={()=>edit(()=>setExpenses(old=>old.filter(x=>x.id!==e.id)))}>Quitar</Button></div>)}
     {!expenses.length&&<p className="text-xs text-muted-foreground">Sin gastos externos registrados. No se suman porcentajes estimados.</p>}
    </div>
    <div className="space-y-2"><div className="flex flex-wrap justify-between gap-2 items-center"><h4 className="font-semibold text-sm">Imputación por partida (ARS)</h4><Button variant="outline" size="sm" onClick={distribute}>Distribuir cargos por neto</Button></div>
     {selected.map(row=><div key={row.item.id} className="border rounded-lg p-3 space-y-2"><b className="text-sm">{row.item.name} · {row.item.stock_quantity} {row.item.unit}</b><p className="text-xs text-muted-foreground">Costo al recibir: {display(row.item.original_unit_cost)} / {row.item.unit} · saldo actual {row.item.remaining_qty}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">{(["net","supplier","outside"] as const).map((k,i)=><label key={k} className="grid gap-1 text-xs">{["Neto mercadería","Cargos factura","Gastos externos"][i]}<Input type="number" min="0" step="0.01" value={row[k]} onChange={e=>patch(row.item.id,k,e.target.value)}/></label>)}<div className="text-sm"><span className="block text-xs text-muted-foreground">Costo puesto / {row.item.unit}</span><b>{[row.net,row.supplier,row.outside].every(x=>amount(x)!==null)?money((amount(row.net)!+amount(row.supplier)!+amount(row.outside)!)/row.item.stock_quantity):"Sin confirmar"}</b></div></div>
     </div>)}
    </div>
    {revision>0&&<label className="grid gap-1 text-xs">Motivo de la corrección<Input value={reason} onChange={e=>edit(()=>setReason(e.target.value))}/></label>}
   </fieldset>
   <MetricGrid columns={4}><MetricCard label="Mercadería neta" value={invoiceNet??"Sin confirmar"}/><MetricCard label="IVA recuperable" value={invoiceVat??"Sin confirmar"}/><MetricCard label="Gastos imputables netos" value={invoiceCharges===null||outsideTotal===null?"Sin confirmar":invoiceCharges+outsideTotal}/><MetricCard label="Total documento proveedor" value={invoiceNet===null||invoiceVat===null||invoiceCharges===null?"Sin confirmar":invoiceNet+invoiceVat+invoiceCharges}/></MetricGrid><p className="text-xs text-muted-foreground">Gastos externos documentados: {outsideTotal===null||outsideTax===null?"Sin confirmar":money(outsideTotal+outsideTax)} (incluido IVA recuperable si corresponde). Estos importes todavía no representan pagos.</p>
   <p className={"text-sm "+(goodTotals?"text-emerald-700":"text-muted-foreground")}>{goodTotals?"Imputación coincide con factura y gastos.":"Los renglones deben sumar exactamente las cifras de la factura y los gastos."}</p>
   <div className="flex flex-wrap gap-2 justify-end"><Button variant="outline" disabled={busy} onClick={()=>{if(dirty)setDiscardOpen(true);else reset();}}>Descartar revisión</Button><Button disabled={busy||!canPost||!dirty} onClick={()=>setOpenConfirm(true)}>{revision?"Confirmar nueva revisión":"Confirmar factura y costos"}</Button></div>
   {!!history&&<details className="rounded border p-3"><summary className="text-sm font-medium">Historial · {history.events.length} revisiones</summary>{history.events.map(e=><div key={e.id} className="border-t py-2 mt-2 text-sm"><b>Revisión {e.revision} · {e.issue_date}</b><p className="text-xs">Mercadería: {money(e.net_ars)} · gastos: {money(e.supplier_charges_ars+e.outside_charges_ars)} · {e.correction_reason||"Confirmación original"}</p></div>)}</details>}
   {invoiceId&&<span className="sr-only">Factura vinculada {invoiceId}</span>}
  </section>}
  {!selected.length&&!source&&(message||error)&&<p role={error?"alert":"status"} className="text-sm">{error||message}</p>}
  <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Descartar esta revisión</AlertDialogTitle><AlertDialogDescription>No se guardará ninguna imputación. El original privado reservado permanece disponible para reintentar con el mismo archivo.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Seguir revisando</AlertDialogCancel><AlertDialogAction onClick={()=>{setDiscardOpen(false);reset();}}>Descartar</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  <AlertDialog open={openConfirm} onOpenChange={setOpenConfirm}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Confirmar factura y costo real</AlertDialogTitle><AlertDialogDescription>Conservarás los costos originales y la revisión documentada. Se ajusta únicamente la valuación de las partidas recibidas. No ingresa mercadería nuevamente, ni se registra pago, ni se modifica el precio de venta. Las unidades ya consumidas conservan su trazabilidad histórica.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Revisar</AlertDialogCancel><AlertDialogAction onClick={()=>void post()}>Confirmar costos</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  <AlertDialog open={!!priceConfirm} onOpenChange={v=>{if(!v)setPriceConfirm(null);}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Actualizar costo base de venta</AlertDialogTitle><AlertDialogDescription>{priceConfirm&&("Costo actual: "+display(priceConfirm.base_cost)+" · último neto de compra: "+display(priceConfirm.net_unit_cost)+". Se recalculan las fórmulas de listas sin tocar precios personalizados ni valuación histórica. No se suma nuevamente el flete real.")}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={()=>void applyCost()}>Actualizar listas</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
 </div>;
}
