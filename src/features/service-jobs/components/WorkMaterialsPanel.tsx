import { loadMaterialCostCoverage, summarizeMaterialCostCoverage, materialCostLabel, coverageLabel } from "@/features/stock/material-cost-coverage";
import { useState, useDeferredValue } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { serviceDb } from "@/features/services/db";
import { searchInternalMaterialItems, type InternalMaterialItem } from "@/features/documents/internal-material";
import { buildItemDisplayName } from "@/lib/item-display";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card,CardContent,CardHeader,CardTitle } from "@/components/ui/card";
import { StatusBadge,MetricCard,MetricGrid } from "@/components/common/VisualSystem";
import { DataState } from "@/components/common/DataState";
import { EntityDialog } from "@/components/common/EntityDialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from "@/components/ui/select";
import { Table,TableBody,TableCell,TableHead,TableHeader,TableRow } from "@/components/ui/table";
import { fetchAllWorkMaterialRows, formatMaterialQuantity, summarizeWorkMaterials, type WorkMaterialRow } from "../lib/workMaterials";
import type { ServiceWithTechnicians } from "../types";
const materialLabel=(item:InternalMaterialItem)=>buildItemDisplayName({name:item.name,sku:item.sku,brand:item.brand,model:item.model,attributes:item.attributes,characteristics_v2:item.characteristics_v2});
const label=(r:WorkMaterialRow)=>r.document_number ? `${String(r.point_of_sale).padStart(4,"0")}-${String(r.document_number).padStart(8,"0")}` : "Borrador";
export function WorkMaterialsPanel({companyId, jobId, services=[], readonly=false, pointOfSale=1, technicians=[], allowStandaloneConfirmation=false}:{
  companyId:string; jobId?:string; services?:ServiceWithTechnicians[]; readonly?:boolean; pointOfSale?:number;
  technicians?:{id:string;name:string}[]; allowStandaloneConfirmation?:boolean;
}) {
  const auth=useAuth();const navigate=useNavigate();const {toast}=useToast();const qc=useQueryClient();
  const has=(permission:string)=>auth.companyRoleCodes?.includes("admin") || auth.companyPermissionCodes?.includes(permission);
  const canRead=Boolean(has("documents.view") && has("customers.view"));
  const canConfirm=Boolean(!readonly && jobId && has("customers.edit") && has("stock.view"));
  const canVerify=(row:WorkMaterialRow)=>canConfirm||Boolean(allowStandaloneConfirmation&&!jobId&&row.job_id===null&&has("customers.edit")&&has("stock.view"));
  const canCreate=Boolean(!readonly && jobId && has("customers.edit") && has("documents.create") && has("stock.view"));
  const canIssue=Boolean(!readonly && jobId && has("documents.issue"));
  const canEdit=Boolean(!readonly && jobId && has("customers.edit") && has("documents.edit") && has("stock.view"));
  const [serviceId,setServiceId]=useState("");const [technicianId,setTechnicianId]=useState("");
  type DraftItem={item_id:string;description:string;unit:string|null;quantity:string};
  const [draftId,setDraftId]=useState<string|null>(null); const [itemSearch,setItemSearch]=useState("");
  const deferredSearch=useDeferredValue(itemSearch.trim());
  const [draftItems,setDraftItems]=useState<DraftItem[]>([]); const [issueId,setIssueId]=useState<string|null>(null);
  const [creating,setCreating]=useState(false);const [verification,setVerification]=useState<WorkMaterialRow|null>(null);
  const [amount,setAmount]=useState("");const [reason,setReason]=useState("");const [filter,setFilter]=useState("ALL");const [purpose,setPurpose]=useState("ALL");const [destinationSearch,setDestinationSearch]=useState(""); const [page,setPage]=useState(1);
  const query=useQuery({queryKey:["service-jobs","work-materials",companyId,jobId??null],enabled:canRead,queryFn: async()=>{
    return fetchAllWorkMaterialRows(async(after,size)=>{
      const {data,error}=await serviceDb.rpc("work_material_rows",{p_company_id:companyId,p_job_id:jobId??null,
        p_after_document_id:after?.documentId??null,p_after_line_id:after?.lineId??null,p_limit:size});
      if(error)throw error;
      return (data??[]) as WorkMaterialRow[];
    });
  }});
  const moduleAvailable=query.isSuccess;
  const missingModule=query.isError && typeof query.error==="object" && query.error!==null &&
    "code" in query.error && query.error.code==="PGRST202";
  const unavailableMessage=missingModule
    ? "El módulo de materiales todavía no está habilitado en esta base. No se pueden registrar retiros."
    : "No se pudo comprobar la disponibilidad de materiales. Reintentá antes de registrar cambios.";
  const refresh=()=>qc.invalidateQueries({queryKey:["service-jobs","work-materials",companyId]});
  const itemQuery=useQuery({queryKey:["work-material-item-search-v2",companyId,deferredSearch],enabled:creating&&deferredSearch.length>=2,queryFn:()=>searchInternalMaterialItems(companyId,deferredSearch)});
  const validDraft=draftItems.length>0&&draftItems.every(r=>r.quantity.trim()&&Number.isFinite(Number(r.quantity.replace(",",".")))&&Number(r.quantity.replace(",","."))>0);
  const doCreate=useMutation({mutationFn:async()=>{
    if(!moduleAvailable)throw new Error(unavailableMessage);
    const lines=draftItems.map(r=>({item_id:r.item_id,quantity:Number(r.quantity.replace(",","."))}));
    if(draftId){const {error}=await serviceDb.rpc("save_work_material_lines",{p_document_id:draftId,p_lines:lines});if(error)throw error;return draftId;}
    const {data,error}=await serviceDb.rpc("create_work_material_withdrawal",{p_service_id:serviceId,p_technician_id:technicianId,p_point_of_sale:pointOfSale,p_lines:lines});
    if(error) throw error;
    if(typeof data!=="string") throw new Error("No se confirmó el borrador");
    return data;
  },onSuccess:()=>{setCreating(false);void refresh();void qc.invalidateQueries({queryKey:["documents"]});toast({title:"Retiro en borrador guardado"});},
    onError:e=>toast({title:"No se pudo crear el retiro",description:e.message,variant:"destructive"})});
  const issue=useMutation({mutationFn: async()=>{
    if(!moduleAvailable)throw new Error(unavailableMessage);
    if(!issueId)throw new Error("Seleccioná un retiro");const {error}=await serviceDb.rpc("issue_document",{p_document_id:issueId});if(error)throw error;
  },onSuccess:()=>{setIssueId(null);void qc.invalidateQueries();toast({title:"Retiro emitido"});},onError:e=>toast({title:"No se pudo emitir",description:e.message,variant:"destructive"})});
  const confirm=useMutation({mutationFn:async()=>{
    if(!moduleAvailable)throw new Error(unavailableMessage);
    if(!verification?.line_id)throw new Error("Seleccioná una línea");
    const {error}=await serviceDb.rpc("confirm_work_material",{p_line_id:verification.line_id,p_consumed:Number(amount.replace(",",".")),p_reason:reason});
    if(error)throw error;
  },onSuccess:()=>{setVerification(null);void refresh();toast({title:"Consumo verificado"});},
    onError:e=>toast({title:"No se pudo verificar el consumo",description:e.message,variant:"destructive"})});
  const rows=(query.data??[]).filter(r=>(filter==="ALL"||r.technician_id===filter)&&(purpose==="ALL"||(purpose==="DIRECT"?!r.job_id:Boolean(r.job_id)))&&(!destinationSearch.trim()||[r.job_title,r.service_title,r.description,label(r)].filter(Boolean).join(" ").toLocaleLowerCase("es").includes(destinationSearch.trim().toLocaleLowerCase("es"))));
  const stats=summarizeWorkMaterials(rows); const active=rows.filter(r=>r.document_status==="EMITIDO"&&r.line_id);
  const docs=Array.from(new Map(rows.map(r=>[r.document_id,r])).values());
  const visibleLineIds=new Set(active.map(r=>r.line_id));
  const activeDocIds=new Set(active.map(r=>r.document_id));
  const partiallyVisibleDocs=new Set((query.data??[]).filter(r=>r.line_id&&!visibleLineIds.has(r.line_id)).map(r=>r.document_id));
  const completeDocs=docs.filter(d=>d.document_status==="EMITIDO"&&activeDocIds.has(d.document_id)&&!partiallyVisibleDocs.has(d.document_id)).map(d=>d.document_id);
  const canViewCosts=Boolean(has("stock.view")&&canRead);
  const actualCosts=useQuery({queryKey:["work-material-cost-coverage",companyId,auth.user?.id,completeDocs.join(",")],enabled:canViewCosts&&moduleAvailable&&completeDocs.length>0,retry:false,queryFn:()=>loadMaterialCostCoverage(companyId,completeDocs,true)});
  const costCoverage=summarizeMaterialCostCoverage(completeDocs.map(id=>({id})),actualCosts.isError?undefined:actualCosts.data);
  const pageSize=25, totalPages=Math.max(1,Math.ceil(active.length/pageSize)), currentPage=Math.min(page,totalPages);
  const visibleActive=active.slice((currentPage-1)*pageSize,currentPage*pageSize);
  const currentService=services.find(s=>s.id===serviceId);
  const names=new Map(technicians.map(t=>[t.id,t.name])); const open=(r:WorkMaterialRow)=>navigate(`/documents?document_id=${encodeURIComponent(r.document_id)}`);
  if(!canRead)return <DataState variant="error" title="No tenés permisos para consultar materiales de trabajos" />;
  return <Card className="min-w-0 border-border/70 shadow-none"><CardHeader className="gap-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><CardTitle>Materiales {jobId?"del trabajo":"a cargo"}</CardTitle><p className="text-sm text-muted-foreground">Saldo histórico, independiente del período de actividad.</p></div>
      <div className="flex gap-2"><Button variant="outline" size="sm" onClick={()=>{void query.refetch();if(completeDocs.length&&canViewCosts)void actualCosts.refetch();}} disabled={query.isFetching}>Actualizar</Button>
      {canCreate&&<Button size="sm" disabled={!moduleAvailable} onClick={()=>{setDraftId(null);setDraftItems([]);setItemSearch("");setServiceId("");setTechnicianId("");setCreating(true)}}>Nuevo retiro interno</Button>}</div>
    </div>
    {!jobId&&<div className="grid gap-2 sm:grid-cols-3"><Select value={filter} onValueChange={value=>{setFilter(value);setPage(1)}}><SelectTrigger aria-label="Filtrar material a cargo por técnico" className="max-w-xs"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ALL">Todos los técnicos</SelectItem>{technicians.map(t=><SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent></Select>
      <Select value={purpose} onValueChange={value=>{setPurpose(value);setPage(1);}}><SelectTrigger aria-label="Filtrar por vínculo"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ALL">Todos los retiros</SelectItem><SelectItem value="DIRECT">Sin trabajo asociado</SelectItem><SelectItem value="LINKED">Vinculados a trabajo</SelectItem></SelectContent></Select>
      <Input aria-label="Buscar destino o material" placeholder="Buscar destino o material" value={destinationSearch} onChange={e=>{setDestinationSearch(e.target.value);setPage(1);}}/>
      </div>}
  </CardHeader><CardContent className="grid min-w-0 gap-3">
  {query.isLoading?<DataState variant="loading" title="Cargando materiales"/>:query.isError?<DataState variant="error" title={missingModule?"Módulo de materiales aún no disponible":"No se pudieron cargar materiales"} description={unavailableMessage} actionLabel={missingModule?"Comprobar disponibilidad":"Reintentar"} onAction={()=>void query.refetch()}/>:<>
    <MetricGrid className="grid-cols-2 xl:grid-cols-4">
      <MetricCard label="Retiros emitidos" value={stats.withdrawals} format="plain"/>
      <MetricCard label="Líneas entregadas" value={stats.lines} format="plain"/>
      <MetricCard label="Por verificar" value={stats.pendingLines} format="plain"/>
      {canViewCosts&&<><MetricCard label="Costo de consumo verificado" value={stats.confirmedCost===null?"No disponible":stats.confirmedCost} format={stats.confirmedCost===null?"plain":"currency"} helper="Sólo consumo con costo unitario inequívoco"/>
      {completeDocs.length>0&&<MetricCard label="Costo neto de retiros" value={actualCosts.isLoading?"Consultando":actualCosts.isError?"Sin verificar":materialCostLabel(costCoverage)} helper={coverageLabel(costCoverage)+" · Entregas menos devoluciones; no equivale al consumo."} format="plain"/>}</>}
    </MetricGrid>
    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">Lo no devuelto no se presume consumido. Confirmar consumo no vuelve a mover stock ni registra caja.</p>
    {active.length===0?<DataState variant="empty" title="Sin materiales emitidos" description={stats.drafts?"Hay retiros en borrador por revisar.":"Los retiros emitidos aparecerán aquí."}/>:<>
      <div className="hidden md:block"><Table tableId="work-material-reconciliation" pattern="ledger" data-density="compact"><TableHeader><TableRow><TableHead>Material / retiro</TableHead><TableHead className="text-right">Entregado</TableHead><TableHead className="text-right">Devuelto</TableHead><TableHead className="text-right">Consumo real</TableHead><TableHead className="text-right">Sin verificar</TableHead><TableHead>Estado</TableHead><TableHead>Acciones</TableHead></TableRow></TableHeader><TableBody>
        {visibleActive.map(r=><TableRow key={r.line_id}><TableCell className="max-w-[220px] whitespace-normal"><p className="font-medium">{r.description}</p><p className="text-xs text-muted-foreground">{!jobId&&`${r.job_title} · `}{r.service_title} · {names.get(r.technician_id)??"Técnico"} · {label(r)}</p></TableCell>{[r.delivered,r.returned,r.consumed,r.pending].map((v,i)=><TableCell key={i} className="text-right tabular-nums whitespace-nowrap">{formatMaterialQuantity(v,r.unit)}</TableCell>)}<TableCell><StatusBadge tone={r.pending===0?"success":"warning"}>{r.pending===0?"Verificado":"Por verificar"}</StatusBadge></TableCell><TableCell><div className="flex flex-wrap gap-1"><Button size="sm" variant="ghost" onClick={()=>open(r)}>Ver remito</Button>{canVerify(r)&&<Button size="sm" variant="outline" onClick={()=>{setVerification(r);setAmount(String(r.consumed));setReason("")}}>Verificar</Button>}</div></TableCell></TableRow>)}
      </TableBody></Table></div>
      <div className="grid gap-2 md:hidden">{visibleActive.map(r=><div className="rounded-lg border p-3" key={r.line_id}><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="break-words font-medium">{r.description}</p><p className="text-xs text-muted-foreground">{r.service_title} · {label(r)}</p></div><StatusBadge tone={r.pending===0?"success":"warning"}>{r.pending===0?"Verificado":"Por verificar"}</StatusBadge></div><div className="mt-3 grid grid-cols-2 gap-2 text-sm">{["Entregado","Devuelto","Consumo real","Sin verificar"].map((k,i)=><div key={k}><p className="text-xs text-muted-foreground">{k}</p><b>{formatMaterialQuantity([r.delivered,r.returned,r.consumed,r.pending][i],r.unit)}</b></div>)}</div><div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>open(r)}>Ver remito</Button>{canVerify(r)&&<Button size="sm" onClick={()=>{setVerification(r);setAmount(String(r.consumed));setReason("")}}>Verificar</Button>}</div></div>)}</div>
      <div className="flex flex-wrap justify-between items-center gap-2 text-sm text-muted-foreground"><span>{(currentPage-1)*pageSize+1}–{Math.min(currentPage*pageSize,active.length)} de {active.length} líneas</span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>Anterior</Button><Button variant="outline" size="sm" disabled={currentPage===totalPages} onClick={()=>setPage(currentPage+1)}>Siguiente</Button></div></div>
    </>}
    {docs.length>0&&<section aria-label="Retiros"><h3 className="text-sm font-semibold">Retiros asociados</h3><div className="divide-y rounded-lg border">{docs.map(r=><div className="flex flex-wrap items-center justify-between gap-2 p-3" key={r.document_id}><div><p className="font-medium">{label(r)} · {r.service_title}</p><p className="text-xs text-muted-foreground">{names.get(r.technician_id)??"Técnico"}</p></div><StatusBadge tone={r.document_status==="EMITIDO"?"success":"muted"}>{r.document_status==="EMITIDO"?"Emitido":r.document_status==="BORRADOR"?"Borrador":"Anulado"}</StatusBadge><Button size="sm" variant="outline" onClick={()=>open(r)}>{r.document_status==="BORRADOR"?"Ver borrador":"Ver / devolver"}</Button>
      {r.document_status==="BORRADOR"&&(canEdit||canCreate)&&<Button size="sm" variant="outline" onClick={()=>{setDraftId(r.document_id);setServiceId(r.service_id??"");setTechnicianId(r.technician_id);setDraftItems(rows.filter(x=>x.document_id===r.document_id&&x.item_id).map(x=>({item_id:x.item_id!,description:x.description??"",unit:x.unit,quantity:String(x.draft_quantity??0)})));setItemSearch("");setCreating(true)}}>Editar materiales</Button>}
      {r.document_status==="BORRADOR"&&canIssue&&<Button size="sm" onClick={()=>setIssueId(r.document_id)}>Emitir</Button>}</div>)}</div></section>}
  </>}
  </CardContent>
  <EntityDialog open={creating} onOpenChange={open=>{if(!open&&!doCreate.isPending)setCreating(false)}} busy={doCreate.isPending} title={draftId?"Editar retiro interno":"Nuevo retiro interno"} footer={<><Button variant="outline" disabled={doCreate.isPending} onClick={()=>setCreating(false)}>Cancelar</Button><Button disabled={!moduleAvailable||!serviceId||!technicianId||!validDraft||doCreate.isPending} onClick={()=>doCreate.mutate()}>Guardar borrador</Button></>}>
    {!moduleAvailable&&<DataState variant="error" title={unavailableMessage} actionLabel="Reintentar" onAction={()=>void query.refetch()}/>}
    <p className="text-sm text-muted-foreground">Entregá materiales al técnico para este trabajo. No registra una venta. El stock solo cambia al emitir el remito.</p>
    <Label htmlFor="work-service">Servicio</Label><Select value={serviceId} disabled={Boolean(draftId)} onValueChange={v=>{setServiceId(v);setTechnicianId("")}}><SelectTrigger id="work-service"><SelectValue placeholder="Elegir servicio"/></SelectTrigger><SelectContent>{services.map(s=><SelectItem value={s.id} key={s.id}>{s.title}</SelectItem>)}</SelectContent></Select>
    <Label htmlFor="work-tech">Técnico receptor</Label><Select value={technicianId} onValueChange={setTechnicianId} disabled={!currentService||Boolean(draftId)}><SelectTrigger id="work-tech"><SelectValue placeholder="Elegir técnico asignado"/></SelectTrigger><SelectContent>{(currentService?.technicianIds??[]).filter(id=>names.has(id)).map(id=><SelectItem value={id} key={id}>{names.get(id)}</SelectItem>)}</SelectContent></Select>
    {currentService&&!currentService.technicianIds.length&&<p className="text-sm text-muted-foreground">Asigná un técnico activo al servicio antes de crear el retiro.</p>}
    <Label htmlFor="work-items">Materiales del catálogo</Label><Input id="work-items" placeholder="Buscar código o descripción (2 caracteres)" value={itemSearch} onChange={e=>setItemSearch(e.target.value)}/>
    {itemQuery.isError&&<p className="text-sm text-destructive">No se pudo buscar. <Button variant="ghost" onClick={()=>void itemQuery.refetch()}>Reintentar</Button></p>}
    {itemQuery.isFetching&&<p className="text-sm text-muted-foreground">Buscando…</p>}
    {itemQuery.data?.length===0&&deferredSearch.length>=2&&<p className="text-sm text-muted-foreground">Sin resultados.</p>}
    <div className="max-h-40 overflow-auto divide-y">{(itemQuery.data??[]).map(item=><div key={item.id} className="flex items-center gap-2 justify-between py-1"><div className="min-w-0 text-sm"><p className="break-words">{materialLabel(item)}</p><p className="text-xs text-muted-foreground">{item.sku} · {item.unit} · {item.stock===null?"Stock sin verificar":`Stock ${formatMaterialQuantity(item.stock,item.unit)}`}</p></div><Button size="sm" variant="outline" disabled={draftItems.some(x=>x.item_id===item.id)} onClick={()=>{setDraftItems(old=>[...old,{item_id:item.id,description:materialLabel(item),unit:item.unit,quantity:"1"}]);setItemSearch("")}}>Agregar</Button></div>)}</div>
    <div className="divide-y">{draftItems.map(item=><div className="flex flex-wrap items-center gap-2 py-2" key={item.item_id}><span className="min-w-0 flex-1 break-words text-sm">{item.description} · {item.unit}</span><Input aria-label={`Cantidad ${item.description}`} inputMode="decimal" className="w-24" value={item.quantity} onChange={e=>setDraftItems(old=>old.map(x=>x.item_id===item.item_id?{...x,quantity:e.target.value}:x))}/><Button variant="ghost" size="sm" onClick={()=>setDraftItems(old=>old.filter(x=>x.item_id!==item.item_id))}>Quitar</Button></div>)}</div>
  </EntityDialog>
  <EntityDialog open={Boolean(issueId)} title="Emitir retiro de materiales" busy={issue.isPending} onOpenChange={open=>{if(!open&&!issue.isPending)setIssueId(null)}} footer={<><Button variant="outline" disabled={issue.isPending} onClick={()=>setIssueId(null)}>Cancelar</Button><Button disabled={!moduleAvailable||issue.isPending} onClick={()=>issue.mutate()}>Emitir retiro</Button></>}>
    {!moduleAvailable&&<DataState variant="error" title={unavailableMessage} actionLabel="Reintentar" onAction={()=>void query.refetch()}/>}
    <p className="text-sm">La emisión descuenta stock una sola vez. No registra ingreso, cobro, deuda ni facturación. Revisá las cantidades antes de emitir.</p>
  </EntityDialog>
  <EntityDialog open={Boolean(verification)} onOpenChange={open=>{if(!open&&!confirm.isPending)setVerification(null)}} busy={confirm.isPending} title="Confirmar consumo real" footer={<><Button variant="outline" disabled={confirm.isPending} onClick={()=>setVerification(null)}>Cancelar</Button><Button disabled={!moduleAvailable||confirm.isPending||!amount.trim()||!reason.trim()||!Number.isFinite(Number(amount.replace(",",".")))||Number(amount.replace(",","."))<0||Number(amount.replace(",","."))>Number(verification?.delivered??0)-Number(verification?.returned??0)} onClick={()=>confirm.mutate()}>Confirmar</Button></>}>
    {!moduleAvailable&&<DataState variant="error" title={unavailableMessage} actionLabel="Reintentar" onAction={()=>void query.refetch()}/>}
    <p className="text-sm">{verification?.description} · Cantidad máxima: {formatMaterialQuantity(Number(verification?.delivered??0)-Number(verification?.returned??0),verification?.unit??null)}</p><p className="text-sm text-muted-foreground">Ingresá el consumo total acreditado de esta línea. No es una salida nueva de stock.</p>
    <Label htmlFor="work-amount">Consumo real total *</Label><Input id="work-amount" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/>
    <Label htmlFor="work-reason">Evidencia u observación *</Label><Textarea id="work-reason" value={reason} onChange={e=>setReason(e.target.value)}/>
  </EntityDialog></Card>;
}
