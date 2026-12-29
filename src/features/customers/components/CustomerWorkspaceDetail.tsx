import { useQuery } from "@tanstack/react-query";
import { useSearchParams, Link } from "react-router-dom";
import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { supabase } from "@/integrations/supabase/client";
import { serviceDb } from "@/features/services/db";
import type { ServiceDocument } from "@/features/services/types";
import { useCustomerAccountStatement } from "@/features/customer-account/hooks/useCustomerAccountStatement";
import { AccountReconciliationNotice } from "@/features/customer-account/components/AccountReconciliationNotice";
import { customerAccountPath } from "@/features/customer-account/lib/routes";
import { queryKeys } from "@/lib/query-keys";
import { formatBusinessDate, formatMoney } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { MetricCard, MetricGrid, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import type { Customer } from "@/features/customers/types";

type Props = { companyId: string; customerId: string; canEdit: boolean; canViewDocuments: boolean; canViewCash: boolean; onBack: () => void; onEdit: (c: Customer) => void };
type Activity = { id: string; date: string; label: string; description: string; status: string; amount: number; currency: string; href: string };
const PAGE_SIZE = 15;
const commercialNames: Record<string,string> = { PRESUPUESTO:"Presupuesto", REMITO:"Remito", REMITO_DEVOLUCION:"Remito de devolución" };
const statusNames: Record<string,string> = { DRAFT:"Borrador", SENT:"Enviado", APPROVED:"Aprobado", REJECTED:"Rechazado", CANCELLED:"Anulado", BORRADOR:"Borrador", EMITIDO:"Emitido", ENVIADO:"Enviado", APROBADO:"Aprobado", RECHAZADO:"Rechazado", ANULADO:"Anulado", PENDIENTE_COMPROBANTE:"Pendiente comprobante", REGISTRADA:"Registrada", ANULADA:"Anulada", COMPLETADA:"Completada" };
export function CustomerWorkspaceDetail({companyId,customerId,canEdit,canViewDocuments,canViewCash,onBack,onEdit}:Props) {
  const [params,setParams]=useSearchParams();
  const allTabs=[{label:"Documentos",value:"documents", visible:canViewDocuments},{label:"Servicios",value:"services",visible:canViewDocuments},{label:"Caja",value:"cash",visible:canViewCash},{label:"Cuenta corriente",value:"account",visible:true},{label:"Contacto",value:"contact",visible:true}].filter(t=>t.visible);
  const tab=allTabs.find(t=>t.value===params.get("tab"))?.value ?? allTabs[0].value;
  const pageRaw=Number(params.get("activityPage")||"1");
  const page=Number.isSafeInteger(pageRaw)&&pageRaw>=1?pageRaw:1;
  const change=(nextTab:string,nextPage=1)=>setParams(old=>{const p=new URLSearchParams(old);p.set("tab",nextTab);p.set("activityPage",String(nextPage));return p;},{replace:true});
  const customerQuery=useQuery({
    queryKey:[...queryKeys.customers.list(companyId,"workspace-detail"),customerId],
    queryFn:async()=>{
      const {data,error}=await supabase.from("customers").select("*, customer_fiscal_profiles(*)").eq("company_id",companyId).eq("id",customerId).eq("is_occasional",false).single();
      if(error) throw error;
      return {...data,fiscal_profile:(Array.isArray(data.customer_fiscal_profiles)?data.customer_fiscal_profiles[0]:null)} as unknown as Customer;
    },
  });
  const accountQuery=useCustomerAccountStatement(companyId,{customerId},1,5);
  const activity=useQuery({
    queryKey:[...queryKeys.customers.list(companyId,"workspace-activity"), customerId, tab,page],
    enabled:((tab==="documents"||tab==="services")&&canViewDocuments)||(tab==="cash"&&canViewCash),
    queryFn:async():Promise<{rows:Activity[];total:number}>=>{
      const start=(page-1)*PAGE_SIZE;
      if(tab==="cash"){
        const {data,count,error}=await supabase.from("cash_sales").select("id,business_date,receipt_reference,payment_method,status,amount_total",{count:"exact"}).eq("company_id",companyId).eq("customer_id",customerId).order("business_date",{ascending:false}).order("id").range(start,start+PAGE_SIZE-1);
        if(error) throw error;
        return {total:count??0,rows:(data??[]).map(r=>({id:r.id,date:r.business_date,label:r.receipt_reference||"Venta de caja",description:r.payment_method.replace(/_/g," "),status:r.status,amount:Number(r.amount_total),currency:"ARS",href:`/cash?date=${r.business_date}&view=1`}))};
      }
      if(tab==="services"){
        const {data,count,error}=await serviceDb.from("service_documents").select("id,issue_date,number,reference,type,status,total,currency",{count:"exact"}).eq("company_id",companyId).eq("customer_id",customerId).order("issue_date",{ascending:false}).order("id").range(start,start+PAGE_SIZE-1) as unknown as {data:ServiceDocument[]|null;count:number|null;error:Error|null};
        if(error) throw error;
        return {total:count??0,rows:((data??[]) as ServiceDocument[]).map(r=>({id:r.id,date:r.issue_date,label:`${r.type==="QUOTE"?"Presupuesto de servicio":"Documento"} #${r.number}`,description:r.reference??"Servicio",status:r.status,amount:Number(r.total),currency:r.currency,href:`/services/documents?document_id=${r.id}`}))};
      }
      const {data,count,error}=await supabase.from("documents").select("id,doc_type,issue_date,point_of_sale,document_number,status,total,payment_terms",{count:"exact"}).eq("company_id",companyId).eq("customer_id",customerId).order("issue_date",{ascending:false}).order("id").range(start,start+PAGE_SIZE-1);
      if(error) throw error;
      return {total:count??0,rows:(data??[]).map(r=>({id:r.id,date:r.issue_date,label:`${commercialNames[r.doc_type]??r.doc_type} ${r.document_number==null?"(sin número)":`${String(r.point_of_sale).padStart(4,"0")}-${String(r.document_number).padStart(8,"0")}`}`,description:r.payment_terms??"Sin condición registrada",status:r.status,amount:Number(r.total),currency:"ARS",href:`/documents?document_id=${r.id}`}))};
    }
  });
  const columns=useMemo<ColumnDef<Activity,unknown>[]>(()=>[
    {accessorKey:"date",header:"Fecha",cell:({row})=>formatBusinessDate(row.original.date)},
    {accessorKey:"label",header:"Referencia",cell:({row})=><PrimaryCell title={row.original.label} metadata={row.original.description}/>},
    {accessorKey:"status",header:"Estado",cell:({row})=><StatusBadge tone={["ANULADO","ANULADA","REJECTED","RECHAZADO","CANCELLED"].includes(row.original.status)?"danger":["EMITIDO","APROBADO","APPROVED","REGISTRADA","COMPLETADA"].includes(row.original.status)?"success":"muted"}>{statusNames[row.original.status]??row.original.status}</StatusBadge>},
    {accessorKey:"amount",header:()=> <div className="text-right">Importe</div>,cell:({row})=><div className="text-right tabular-nums">{formatMoney(row.original.amount,row.original.currency)}</div>},
    {id:"actions",header:"",cell:({row})=><Button asChild variant="ghost" size="sm"><Link to={row.original.href}>Abrir</Link></Button>},
  ],[]);
  const customer=customerQuery.data;
  const summary=accountQuery.data?.summary;
  const reconciliationPending=(summary?.unallocatedAdjustments??0)>0||(summary?.uncertainDebt??0)>0;
  if(!customer) return <><Button variant="ghost" onClick={onBack}>← Clientes</Button><Card className="p-5"><p role={customerQuery.isError?"alert":"status"}>{customerQuery.isError?"No se pudo abrir la ficha. Verificá el acceso o reintentá.":"Cargando ficha…"}</p>{customerQuery.isError&&<Button onClick={()=>void customerQuery.refetch()} variant="outline">Reintentar</Button>}</Card></>;
  return <>
    <PageHeader eyebrow="Clientes / Ficha comercial" title={customer.name} description={[customer.cuit,customer.phone].filter(Boolean).join(" · ") || "Cliente identificado"}
      meta={<StatusBadge tone={customer.archived_at?"muted":"success"}>{customer.archived_at?"Oculto del listado":"Visible"}</StatusBadge>}
      actions={<><Button variant="outline" onClick={onBack}>← Clientes</Button>{canEdit&&<Button onClick={()=>onEdit(customer)}>Editar ficha</Button>}</>}/>
    {summary&&!accountQuery.isError ? <MetricGrid>
      <MetricCard label="Saldo de cuenta" value={summary.balance} tone="info"/>
      <MetricCard label={reconciliationPending?"Vencido por verificar":"Vencido confirmado"} value={reconciliationPending?"—":summary.overdueDebt} helper={reconciliationPending?"Conciliación pendiente":undefined} tone={reconciliationPending?"warning":"danger"}/>
      <MetricCard label={reconciliationPending?"Deuda sin fecha por verificar":"Sin vencimiento confirmado"} value={reconciliationPending?"—":summary.estimatedDebt??0} helper={reconciliationPending?"Conciliación pendiente":undefined} tone="warning"/>
      <MetricCard label="Plazo habitual" value={customer.account_due_days===0?"Contado":`${customer.account_due_days} días`} helper="No cambia plazos específicos" />
    </MetricGrid> : <p role={accountQuery.isError?"alert":"status"}>{accountQuery.isError?"Saldo no verificado.":"Consultando saldo…"}</p>}
    {summary&&!accountQuery.isError&&reconciliationPending&&<AccountReconciliationNotice summary={summary} action={<Button asChild variant="outline" size="sm"><Link to={customerAccountPath(customerId)+"&status=adjustment"}>Revisar ajustes</Link></Button>}/>}
    <div className="flex flex-wrap gap-1 border-b" role="navigation" aria-label="Ficha comercial">
      {allTabs.map(t=><Button key={t.value} variant={tab===t.value?"secondary":"ghost"} aria-current={tab===t.value?"page":undefined} onClick={()=>change(t.value)}>{t.label}</Button>)}
    </div>
    {tab==="contact" ? <Card className="grid gap-3 p-4 sm:grid-cols-2">
      {[["Nombre",customer.name],["CUIT",customer.cuit],["Teléfono",customer.phone],["Correo",customer.email],["Plazo habitual",`${customer.account_due_days} días`]].map(([label,value])=><div key={label}><p className="text-xs text-muted-foreground">{label}</p><p className="break-words">{value||"—"}</p></div>)}
    </Card> : tab==="account" ? <Card className="space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Últimos movimientos</h2><Button asChild><Link to={customerAccountPath(customerId)}>Estado de cuenta completo</Link></Button></div>
      {accountQuery.isError?<div role="alert">No se pudieron cargar los movimientos. <Button variant="outline" onClick={()=>void accountQuery.refetch()}>Reintentar</Button></div>:accountQuery.isLoading?<p role="status">Cargando…</p>:(!accountQuery.data?.rows.length?<p className="text-muted-foreground">Sin movimientos.</p>:accountQuery.data.rows.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-3"><div><p>{r.reference}</p><small className="text-muted-foreground">{formatBusinessDate(r.business_date)} · {r.origin_label}</small></div><b className="tabular-nums">{r.debit?"+":"−"} {formatMoney(r.amount)}</b></div>))}
      <p className="text-xs text-muted-foreground">Los cobros manuales reducen la cuenta corriente sin registrar un ingreso de Caja.</p>
    </Card> : <Card className="min-w-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 p-3"><h2 className="font-semibold">{allTabs.find(t=>t.value===tab)?.label}</h2></div>
      <DataTable tableId="customer-activity" pattern="list" mobile={{primary:"label",labels:{date:"Fecha",status:"Estado",amount:"Importe"}}}
        columns={columns} data={activity.data?.rows??[]} getRowId={r=>r.id} isLoading={activity.isLoading}
        errorMessage={activity.isError?"No se pudieron cargar las operaciones":undefined} onRetry={()=>void activity.refetch()} emptyMessage="Sin operaciones en esta sección." />
      {!activity.isError&&!activity.isLoading&&<DataTablePagination page={page} totalPages={Math.max(1,Math.ceil((activity.data?.total??0)/PAGE_SIZE))} totalItems={activity.data?.total??0} rangeStart={activity.data?.total?(page-1)*PAGE_SIZE+1:0} rangeEnd={Math.min(page*PAGE_SIZE,activity.data?.total??0)} onPageChange={n=>change(tab,n)} itemLabel="registros"/>}
    </Card>}
  </>;
}
