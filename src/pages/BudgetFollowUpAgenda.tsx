import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CalendarClock, ChevronRight, Download, RefreshCw, Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { DataState } from "@/components/common/DataState";
import { MetricCard, MetricGrid, MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DocumentConfirmationDialog } from "@/features/documents/components/DocumentConfirmationDialog";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { getNavigationRisk } from "@/hooks/use-navigation-risk";
import { formatBusinessDate } from "@/lib/formatters";
import { queryKeys } from "@/lib/query-keys";
import { loadAgenda } from "@/features/budget-follow-up/api";
import { BudgetFollowUpPanel } from "@/features/budget-follow-up/BudgetFollowUpPanel";
import { agendaCustomer, agendaNumber, agendaPageCsv, trackingLabels, trackingTones } from "@/features/budget-follow-up/presentation";
import type { AgendaBudget, AgendaFilter } from "@/features/budget-follow-up/types";

const PAGE_SIZES = [10, 25, 50, 100] as const;
const FILTERS: {value: AgendaFilter; label: string}[] = [
  {value:"PENDING",label:"Pendientes"}, {value:"DUE",label:"Contactos para hoy o atrasados"},
  {value:"OVERDUE",label:"Contacto atrasado"}, {value:"DUE_TODAY",label:"Contactar hoy"},
  {value:"EXPIRED",label:"Vencidos"}, {value:"UPCOMING",label:"En seguimiento"},
  {value:"UNSCHEDULED",label:"Sin seguimiento"}, {value:"RESOLVED",label:"Resueltos"},
  {value:"DRAFT",label:"Borradores"}, {value:"ALL",label:"Todos"},
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const dateValue = (value: string | null) => value && datePattern.test(value) ? value : "";
function pageNumber(value:string|null) { const n=Number(value); return Number.isSafeInteger(n)&&n>=1?n:1; }
function exportPage(rows: AgendaBudget[]) {
  const url=URL.createObjectURL(new Blob([agendaPageCsv(rows)],{type:"text/csv;charset=utf-8"}));
  const anchor=document.createElement("a"); anchor.href=url; anchor.download="seguimiento-presupuestos-pagina.csv";
  anchor.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function BudgetFollowUpAgenda() {
  const auth = useAuth();
  const scope = [auth.actorUser?.id,auth.user?.id,auth.impersonationMeta?.impersonationId,auth.currentCompany?.id].join(":");
  return <AppLayout><PageContainer archetype="workspace" className="space-y-5">
    {auth.loading || auth.switchingCompany ? <DataState variant="loading" title="Cargando empresa..." /> :
      !auth.currentCompany || auth.currentCompany.status !== "ACTIVE" || !auth.user ? <CompanyAccessNotice description="Necesitás una empresa activa para consultar presupuestos." /> :
      <AgendaWorkspace key={scope} companyId={auth.currentCompany.id} scope={scope} />}
  </PageContainer></AppLayout>;
}

function AgendaWorkspace({companyId, scope}:{companyId:string;scope:string}) {
  const navigate=useNavigate();
  const {toast}=useToast();
  const [params,setParams]=useSearchParams();
  const search=params.get("q")?.slice(0,150) ?? "";
  const [searchDraft,setSearchDraft]=useState(search);
  useEffect(()=>setSearchDraft(search),[search]);
  const state=FILTERS.find(f=>f.value===params.get("estado"))?.value ?? "PENDING";
  const from=dateValue(params.get("desde")), to=dateValue(params.get("hasta"));
  const requestedPage=pageNumber(params.get("p"));
  const requestedSize=Number(params.get("cantidad"));
  const pageSize=PAGE_SIZES.find(s=>s===requestedSize) ?? 10;
  const selectedId=params.get("presupuesto") && UUID.test(params.get("presupuesto")!) ? params.get("presupuesto") : null;
  const invalidRange=Boolean(from&&to&&from>to);
  const agenda=useQuery({
    queryKey:[...queryKeys.documents.budgetFollowUps(companyId),scope,search,state,from,to,requestedPage,pageSize,selectedId],
    queryFn:({signal})=>loadAgenda({companyId,search,state,from,to,page:requestedPage,pageSize,selectedId},signal),
    enabled:!invalidRange, staleTime:0, refetchOnWindowFocus:true, refetchInterval:60_000, retry:0,
  });
  const data=agenda.isError||invalidRange ? null : agenda.data;
  const [pendingNavigation,setPendingNavigation]=useState<(() => void)|null>(null);
  const detailsRef=useRef<HTMLDivElement>(null);
  const scrollOnSelect=useRef(false);
  const selected=data?.selected ?? data?.rows.find(r=>r.id===selectedId) ?? null;
  useEffect(()=>{
    if(selected && scrollOnSelect.current) { scrollOnSelect.current=false; detailsRef.current?.scrollIntoView({block:"start",behavior:"instant"}); }
  },[selected]);
  const guarded=(action:()=>void)=>{
    const risk=getNavigationRisk();
    if(risk==="busy") {toast({title:"Esperá a que termine la operación"});return;}
    if(risk==="dirty"){setPendingNavigation(()=>action);return;}
    action();
  };
  const update=(values:Record<string,string|null>, resetPage=false)=>{
    const next=new URLSearchParams(params);
    Object.entries(values).forEach(([k,v])=>v===null||v===""?next.delete(k):next.set(k,v));
    if(resetPage)next.delete("p");
    setParams(next);
  };
  const select=(id:string)=>guarded(()=>{ scrollOnSelect.current=window.matchMedia("(max-width: 1279px)").matches; update({presupuesto:id}); });
  const columns: ColumnDef<AgendaBudget,unknown>[] = [
    {id:"number",header:"Presupuesto",cell:({row})=><PrimaryCell title={agendaNumber(row.original)} metadata={formatBusinessDate(row.original.issue_date)} />},
    {id:"customer",header:"Cliente",cell:({row})=><PrimaryCell title={agendaCustomer(row.original)} />},
    {id:"state",header:"Seguimiento",cell:({row})=><div className="space-y-1"><StatusBadge tone={trackingTones[row.original.trackingState]}>{trackingLabels[row.original.trackingState]}</StatusBadge>{row.original.trackingState==="RESOLVED"?<p className="text-xs text-muted-foreground">{row.original.status}</p>:null}</div>},
    {id:"contact",header:"Contacto",cell:({row})=><span className="whitespace-nowrap tabular-nums text-sm">{row.original.followUp?.next_contact_on ? formatBusinessDate(row.original.followUp.next_contact_on) : "—"}</span>},
    {id:"total",header:"Importe",meta:{className:"text-right"},cell:({row})=><MoneyCell value={row.original.total}/>},
    {id:"actions",header:"Acciones",cell:({row})=><Button variant="ghost" size="sm" onClick={()=>select(row.original.id)} aria-label={`Ver seguimiento ${agendaNumber(row.original)}`}>{row.original.trackingState==="UNSCHEDULED"&&data?.can_edit?"Agendar":"Ver"} <ChevronRight className="h-4 w-4"/></Button>},
  ];
  const summary=data?.summary;
  const due=(summary?.overdue??0)+(summary?.due_today??0);
  const totalPages=Math.max(1,Math.ceil((data?.total??0)/pageSize));
  const page=data?.page??requestedPage;
  const openDocument=()=>{if(selected)guarded(()=>navigate(`/documents?document_id=${encodeURIComponent(selected.id)}`));};
  return <>
    <PageHeader eyebrow="Documentos / Seguimiento comercial" title="Agenda de presupuestos"
      description="Organizá próximos contactos y oportunidades sin volver a cargar documentos."
      tabs={[{value:"documents",label:"Comprobantes"},{value:"agenda",label:"Seguimiento"},{value:"history",label:"Historial"}]}
      activeTab={state==="RESOLVED"?"history":"agenda"} variant="workspace"
      onTabChange={value=>guarded(()=>{if(value==="documents")navigate("/documents"); else update({estado:value==="history"?"RESOLVED":"PENDING",presupuesto:null},true);})}
      actions={<><Button variant="outline" disabled={!data?.rows.length} onClick={()=>exportPage(data?.rows??[])}><Download className="h-4 w-4" /> Exportar página</Button><Button disabled={!data||!data.rows.some(r=>r.status==="ENVIADO")||!data.can_edit} onClick={()=>{const first=data?.rows.find(r=>r.trackingState==="UNSCHEDULED")??data?.rows.find(r=>r.status==="ENVIADO");if(first)select(first.id);}}><CalendarClock className="h-4 w-4"/> Agendar contacto</Button></>} />
    {summary ? <MetricGrid>
      <MetricCard label="Contactar hoy o atrasados" value={due} format="plain" tone="warning" helper={`${summary.overdue} atrasados · ${summary.due_today} hoy`} />
      <MetricCard label="Vencidos" value={summary.expired} format="plain" tone="warning" helper="Sin contacto pendiente hoy" />
      <MetricCard label="Sin seguimiento" value={summary.unscheduled} format="plain" helper="Listos para agendar" />
      <MetricCard label="Importe pendiente de presupuesto" value={summary.pending_amount} helper="Cotizaciones, no ventas" />
    </MetricGrid> : null}
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
      <Card className="min-w-0 overflow-hidden border-border shadow-none self-start">
        <CardContent className="space-y-3 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Próximos contactos</h2><p className="text-xs text-muted-foreground">Por urgencia, prioridad y fecha de contacto.</p></div><Button size="sm" variant="ghost" onClick={()=>void agenda.refetch()} disabled={agenda.isFetching||invalidRange} aria-label="Actualizar agenda"><RefreshCw className="h-4 w-4"/></Button></div>
          <FilterToolbar className="grid grid-cols-1 sm:grid-cols-2">
            <form className="min-w-0 space-y-1 sm:col-span-2" onSubmit={e=>{e.preventDefault();guarded(()=>update({q:searchDraft},true));}}><Label htmlFor="agenda-search">Buscar cliente o número</Label><div className="flex gap-2"><Input id="agenda-search" maxLength={150} value={searchDraft} onChange={e=>setSearchDraft(e.target.value)} placeholder="Buscar cliente o número"/><Button variant="outline" type="submit" size="icon" aria-label="Buscar"><Search className="h-4 w-4"/></Button></div></form>
            <div className="min-w-0 space-y-1"><Label htmlFor="agenda-state">Seguimiento</Label><Select value={state} onValueChange={value=>guarded(()=>update({estado:value},true))}><SelectTrigger id="agenda-state"><SelectValue/></SelectTrigger><SelectContent>{FILTERS.map(f=><SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1"><Label>Fecha de emisión</Label><div className="flex flex-wrap gap-2 sm:flex-nowrap"><Input className="min-w-0" aria-label="Desde emisión" type="date" value={from} onChange={e=>guarded(()=>update({desde:e.target.value},true))}/><Input className="min-w-0" aria-label="Hasta emisión" type="date" value={to} onChange={e=>guarded(()=>update({hasta:e.target.value},true))}/></div></div>
            <Button variant="ghost" size="sm" className="justify-self-start" onClick={()=>guarded(()=>{setSearchDraft("");update({q:null,estado:null,desde:null,hasta:null},true);})}>Limpiar filtros</Button>
          </FilterToolbar>
        </CardContent>
        <DataTable tableId="budget-follow-up-agenda" pattern="list" mobile={{primary:"number",labels:{customer:"Cliente",state:"Seguimiento",contact:"Próximo contacto",total:"Importe"},wide:["customer","state"]}}
          columns={columns} data={data?.rows??[]} rowClassName={row=>row.id===selectedId?"bg-muted/45":""} getRowId={row=>row.id} density="compact"
          isLoading={!invalidRange&&agenda.isPending} loadingMessage="Consultando agenda..." errorMessage={invalidRange?"La fecha desde no puede superar hasta.":agenda.isError?"No se pudo cargar la agenda. Verificá el acceso o intentá nuevamente.":undefined}
          onRetry={invalidRange?undefined:()=>void agenda.refetch()} emptyMessage="No hay presupuestos para estos filtros." />
        {data?<DataTablePagination page={page} totalPages={totalPages} totalItems={data.total}
          rangeStart={data.total===0?0:(page-1)*pageSize+1} rangeEnd={Math.min(data.total,page*pageSize)} pageSize={pageSize} pageSizeOptions={PAGE_SIZES}
          onPageChange={p=>guarded(()=>update({p:String(p)}))} onPageSizeChange={n=>guarded(()=>update({cantidad:String(n)},true))} itemLabel="presupuestos"/>:null}
      </Card>
      <div ref={detailsRef} className="min-w-0 scroll-mt-20">
        {selected && data ? <BudgetFollowUpPanel key={`${scope}:${selected.id}`} row={selected} companyId={companyId} scope={scope} today={data.today} canEdit={data.can_edit}
          onRefresh={()=>agenda.refetch()} onClose={()=>guarded(()=>update({presupuesto:null}))} onOpenDocument={openDocument}/> :
          <Card className="border-border shadow-none"><CardContent className="p-4"><DataState variant={selectedId&&agenda.isFetching?"loading":"empty"} title={selectedId&&data?"Presupuesto no disponible":selectedId&&agenda.isFetching?"Cargando detalle...":"Seleccioná un presupuesto"} description="Acá podés revisar su próximo contacto, prioridad y nota interna."/></CardContent></Card>}
      </div>
    </div>
    <DocumentConfirmationDialog open={pendingNavigation!==null} title="¿Descartar los cambios de seguimiento?" description="La nota, fecha o prioridad que todavía no guardaste se perderán." confirmLabel="Descartar cambios" onOpenChange={open=>{if(!open)setPendingNavigation(null);}} onConfirm={()=>{const action=pendingNavigation;setPendingNavigation(null);action?.();}}/>
  </>;
}
