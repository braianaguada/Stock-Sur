import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { DateRangeFields, ListFilterDialog, FilterChip } from "@/components/common/ListFilterDialog";
import { isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarClock, CircleDollarSign, WalletCards } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { MetricCard, MetricGrid, MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { useAuth } from "@/contexts/AuthContext";
import { useCustomerAccountCustomers } from "@/features/customer-account/hooks/useCustomerAccountCustomers";
import { useCustomerAccountStatement } from "@/features/customer-account/hooks/useCustomerAccountStatement";
import { AccountReconciliationNotice } from "@/features/customer-account/components/AccountReconciliationNotice";
import { AccountActions } from "@/features/customer-account/components/AccountActions";
import type { AccountStatementRow, AccountStatementStatus } from "@/features/customer-account/lib/accountStatement";
import { customerIdFromAccountParams } from "@/features/customer-account/lib/routes";
import { formatBusinessDate, todayBusinessDateInputValue } from "@/lib/formatters";
import { formatMoney, formatDateTime } from "@/lib/formatters";

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

const statusLabels: Record<AccountStatementStatus, string> = {
  pending: "Pendiente",
  partial: "Parcial",
  paid: "Pagado",
  overdue: "Vencido",
  payment: "Cobro",
  adjustment: "Ajuste / reversión",
};

const statusTone: Record<AccountStatementStatus, "default" | "success" | "warning" | "danger" | "info"> = {
  pending: "warning",
  partial: "info",
  paid: "success",
  overdue: "danger",
  payment: "success",
  adjustment: "info",
};

function todayDate() {
  return todayBusinessDateInputValue();
}

function downloadInternalReceipt(company:string,row:AccountStatementRow){
  const lines=[company,"COMPROBANTE INTERNO DE COBRO · No fiscal · No ingreso de Caja",`Cliente: ${row.customer_name??"—"}`,`Fecha operativa: ${formatBusinessDate(row.business_date)}`,`Importe: ${formatMoney(row.credit)}`,`Concepto: ${row.description??"Cobro manual"}`,`Identificador de movimiento: ${row.id}`,`Registrado: ${row.created_at?formatDateTime(row.created_at):"—"}`];
  const blob=new Blob([lines.join("\n")],{type:"text/plain;charset=utf-8"});
  const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`cobro-interno-${row.id}.txt`;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
}

export default function CustomerAccountPage() {
  const { currentCompany, companyPermissionCodes, user } = useAuth();
  const preferences = tablePreferenceScope("account", currentCompany?.id, user?.id);
  const [params, setParams] = useSearchParams();
  const customerId = customerIdFromAccountParams(params);
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? todayDate();
  const validStatuses = ["all","pending","partial","paid","overdue","payment","adjustment"] as const;
  const statusRaw = params.get("status");
  const status = validStatuses.includes(statusRaw as typeof validStatuses[number]) ? statusRaw as typeof validStatuses[number] : "all";
  const search = params.get("q") ?? "";
  const [searchDraft,setSearchDraft]=useState(search);
  const rawPage=Number(params.get("page")||"1");
  const page=Number.isSafeInteger(rawPage)&&rawPage>0?rawPage:1;
  const change=useCallback((patch:Record<string,string|null>)=>setParams(old=>{
    const next=new URLSearchParams(old);
    for(const [key,v] of Object.entries(patch)){
      if(v)next.set(key,v);
      else next.delete(key);
    }
    return next;
  },{replace:true}),[setParams]);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [draftFilters,setDraftFilters]=useState({from,to,status});
  const filterCount=Number(Boolean(from||to!==todayDate()))+Number(status!=="all");
  useEffect(()=>setSearchDraft(search),[search]);
  useEffect(()=>{if(searchDraft===search)return;const timer=setTimeout(()=>change({q:searchDraft,page:null}),250);return()=>clearTimeout(timer);},[change,searchDraft,search]);
  const setPage=useCallback((value:number)=>change({page:String(value)}),[change]);
  const [pageSize, setPageSize] = useScopedTablePreference(preferences, "page-size", 25, isOneOf(PAGE_SIZE_OPTIONS));

  const filters = useMemo(() => ({
    customerId: customerId === "all" ? null : customerId,
    from: from || null,
    to: to || null,
    status,
    search,
  }), [customerId, from, search, status, to]);

  const statementQuery = useCustomerAccountStatement(currentCompany?.id, filters, page, pageSize);
  const customersQuery = useCustomerAccountCustomers(currentCompany?.id);
  const rows = statementQuery.data?.rows ?? [];
  const total=statementQuery.data?.total ?? rows.length;
  const totalPages=Math.max(1,Math.ceil(total/pageSize));
  const summary = statementQuery.data?.summary ?? { balance: 0, overdueDebt: 0, notDueDebt: 0, estimatedDebt: 0, periodPayments: 0, movementsCount: 0 };
  const customers = customersQuery.data ?? [];
  const reconciliationPending=(summary.unallocatedAdjustments??0)>0||(summary.uncertainDebt??0)>0;
  const selectedAccountUncertain=customerId!=="all"&&reconciliationPending;
  const columns = useMemo<ColumnDef<AccountStatementRow, unknown>[]>(() => [
    { accessorKey: "business_date", header: "Fecha", meta:{className:"w-[108px] whitespace-nowrap",cellClassName:"whitespace-nowrap tabular-nums"}, cell: ({ row }) => <div><p>{formatBusinessDate(row.original.business_date)}</p>{row.original.created_at&&<small title={`Registro: ${formatDateTime(row.original.created_at)} · ID ${row.original.id}`} className="block text-[11px] text-muted-foreground">{new Intl.DateTimeFormat("es-AR",{timeZone:"America/Argentina/Buenos_Aires",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(row.original.created_at))} · reg.</small>}</div> },
    { accessorKey: "reference", header: "Concepto / referencia", cell: ({ row }) => {
      const r=row.original; const title=r.document?.id?<Link className="font-semibold text-primary break-words hover:underline" to={`/documents?document_id=${r.document.id}`}>{r.reference}</Link>:r.cashSale?.business_date?<Link className="font-semibold text-primary break-words hover:underline" to={`/cash?date=${r.cashSale.business_date}&view=1`}>{r.reference}</Link>:r.reference;
      return <div className="space-y-0.5"><PrimaryCell title={title} metadata={[customerId==="all"?r.customer_name:null,r.origin_label,r.description].filter(Boolean).join(" · ")} />
        {r.origin_type==="MANUAL"&&r.entry_type==="CREDIT"&&r.status==="payment"&&<Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={()=>downloadInternalReceipt(currentCompany?.name??"Stock Sur",r)}>Comprobante interno</Button>}
        {r.metadata?.reverses_entry_id&&<span className="text-xs text-muted-foreground">Reversión de {String(r.metadata.reverses_entry_id).slice(0,8)}</span>}</div>;
    }},
    { accessorKey: "due_date", header: "Vencimiento", meta:{className:"w-[112px] whitespace-nowrap",cellClassName:"whitespace-nowrap tabular-nums"}, cell: ({ row }) => row.original.due_date ? <PrimaryCell title={formatBusinessDate(row.original.due_date)} metadata={row.original.allocation_uncertain&&row.original.outstanding>0?(row.original.due_kind==="confirmed"?"Fecha registrada · por conciliar":"Fecha estimada · por conciliar"):row.original.due_kind==="confirmed"?"Confirmado":"Estimado"} /> : "—" },
    { accessorKey: "debit", header: () => <div className="text-right">Débito</div>, cell: ({ row }) => row.original.debit > 0 ? <MoneyCell value={row.original.debit} /> : <div className="text-right">-</div> },
    { accessorKey: "credit", header: () => <div className="text-right">Crédito</div>, cell: ({ row }) => row.original.credit > 0 ? <MoneyCell value={row.original.credit} className={row.original.status==="payment"?"text-success":undefined} /> : <div className="text-right">-</div> },
    { accessorKey: "running_balance", header: () => <div className="text-right">Saldo</div>, cell: ({ row }) => <MoneyCell value={row.original.running_balance} /> },
    { accessorKey: "outstanding", header: () => <div className="text-right">Pendiente</div>, cell: ({ row }) => row.original.entry_type === "DEBIT" ? <div className="space-y-0.5 text-right"><MoneyCell value={row.original.outstanding}/>{row.original.allocation_uncertain&&row.original.outstanding>0&&<span className="block text-xs text-muted-foreground">Provisional</span>}</div> : <div className="text-right">-</div> },
    { accessorKey: "status", header: "Estado", cell: ({ row }) => <StatusBadge tone={row.original.allocation_uncertain&&row.original.outstanding>0?"warning":statusTone[row.original.status]}>{row.original.allocation_uncertain&&row.original.outstanding>0?"Por conciliar":statusLabels[row.original.status]}</StatusBadge> },
  ], [currentCompany?.name,customerId]);

  useEffect(() => { if(!statementQuery.isLoading&&!statementQuery.isError&&statementQuery.data&&page>totalPages)setPage(totalPages); },[page,totalPages,statementQuery.isLoading,statementQuery.isError,statementQuery.data,setPage]);
  const handleCustomerChange=(value:string)=>change({customerId:value==="all"?null:value,customer_id:null,page:null});

  return (
    <AppLayout>
      <PageContainer archetype="workspace" className="page-shell">
        <PageHeader
          eyebrow="Clientes"
          title="Estado de cuenta"
          variant="workspace"
          actions={currentCompany && companyPermissionCodes.includes("customers.edit") ? <div className="flex flex-wrap gap-2"><AccountActions key={currentCompany.id} companyId={currentCompany.id} customers={customers} selectedCustomerId={customerId} /></div> : undefined}
        />

        <FilterToolbar>
          <Select value={customerId} onValueChange={handleCustomerChange}>
            <SelectTrigger aria-label="Cliente" className="w-full min-w-0 md:w-[260px]">
              <SelectValue placeholder="Cliente" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los clientes</SelectItem>
              {customers.map((customer) => (
                <SelectItem key={customer.id} value={customer.id}>{customer.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="min-w-0 w-full md:w-auto md:flex-[1_1_15rem]"><ClearableSearchInput aria-label="Buscar movimientos de cuenta" placeholder="Buscar factura, remito o referencia…" value={searchDraft} onValueChange={setSearchDraft} /></div>
          <ListFilterDialog open={filtersOpen} onOpenChange={open=>{if(open)setDraftFilters({from,to,status});setFiltersOpen(open);}} count={filterCount}
            onClear={()=>setDraftFilters({from:"",to:todayDate(),status:"all"})}
            applyDisabled={Boolean(draftFilters.from&&draftFilters.from>draftFilters.to)||!draftFilters.to}
            onApply={()=>{change({from:draftFilters.from||null,to:draftFilters.to===todayDate()?null:draftFilters.to,status:draftFilters.status==="all"?null:draftFilters.status,page:null});setFiltersOpen(false);}}>
            <DateRangeFields label="Período" from={draftFilters.from} to={draftFilters.to} onFromChange={value=>setDraftFilters(d=>({...d,from:value}))} onToChange={value=>setDraftFilters(d=>({...d,to:value}))}/>
            <div className="space-y-1"><label htmlFor="account-status" className="text-xs text-muted-foreground">Estado del movimiento</label>
            <Select value={draftFilters.status} onValueChange={(value)=>setDraftFilters(d=>({...d,status:value as typeof d.status}))}>
              <SelectTrigger id="account-status"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los estados</SelectItem>
                <SelectItem value="pending">Pendiente</SelectItem>
                <SelectItem value="partial">Parcial</SelectItem>
                <SelectItem value="paid">Pagado</SelectItem>
                <SelectItem value="overdue">Vencido confirmado</SelectItem>
                <SelectItem value="payment">Cobros</SelectItem>
                <SelectItem value="adjustment">Ajustes / reversiones</SelectItem>
              </SelectContent>
            </Select></div>
          </ListFilterDialog>
          {(searchDraft.trim() || customerId !== "all" || filterCount>0) && <Button type="button" variant="ghost" onClick={() => {setSearchDraft("");change({q:null,customerId:null,customer_id:null,status:null,from:null,to:null,page:null});}}>Limpiar</Button>}
          {filterCount>0&&<div className="flex w-full flex-wrap gap-2">
          {(from||to!==todayDate())&&<FilterChip label={`Período: ${from?formatBusinessDate(from):"Inicio"} – ${formatBusinessDate(to)}`} onRemove={()=>change({from:null,to:null,page:null})}/>}
          {status!=="all"&&<FilterChip label={statusLabels[status]} onRemove={()=>change({status:null,page:null})}/>}
          </div>}
        </FilterToolbar>

        {!statementQuery.isError && !statementQuery.isLoading ? <MetricGrid>
          <MetricCard label="Saldo total" value={summary.balance} helper={`Al ${formatBusinessDate(to)} · no cambia por búsqueda`} tone="info" icon={<WalletCards className="h-5 w-5" />} />
          <MetricCard
            label={selectedAccountUncertain?"Vencido por verificar":reconciliationPending?"Vencido en cuentas verificadas":"Vencido confirmado"}
            value={selectedAccountUncertain?"—":summary.overdueDebt}
            helper={reconciliationPending?(selectedAccountUncertain?"Conciliación pendiente":"Excluye las cuentas por conciliar"):undefined}
            tone={selectedAccountUncertain?"warning":"danger"}
            icon={<CalendarClock className="h-5 w-5" />}
          />
          <MetricCard
            label={selectedAccountUncertain?"A vencer por verificar":reconciliationPending?"A vencer en cuentas verificadas":"A vencer confirmado"}
            value={selectedAccountUncertain?"—":summary.notDueDebt}
            helper={selectedAccountUncertain?"Conciliación pendiente":`Sin fecha confirmada: ${formatMoney(summary.estimatedDebt??0)}${reconciliationPending?" · sólo cuentas verificadas":""}`}
            tone="warning"
            icon={<CalendarClock className="h-5 w-5" />}
          />
          <MetricCard
            label="Cobros del período"
            value={summary.periodPayments}
            tone="success"
            icon={<CircleDollarSign className="h-5 w-5" />}
          />
        </MetricGrid> : <p role={statementQuery.isError ? "alert" : "status"} className="text-sm text-muted-foreground">{statementQuery.isError ? "No se pudo calcular el saldo." : "Calculando saldos…"}</p>}

        {!statementQuery.isError&&!statementQuery.isLoading&&reconciliationPending&&<AccountReconciliationNotice summary={summary} action={<Button size="sm" variant="outline" onClick={()=>{setSearchDraft("");change({status:"adjustment",from:null,q:null,page:null});}}>Revisar ajustes</Button>}/>}
        <p className="text-xs text-muted-foreground">Los cobros manuales reducen la cuenta corriente, pero no registran ingresos de Caja. Los créditos por devolución y las reversiones se distinguen de los cobros.</p>
        {statementQuery.data?.filteredSummary&&!statementQuery.isError&&<p className="text-xs text-muted-foreground">Movimientos filtrados: débito {formatMoney(statementQuery.data.filteredSummary.debit)} · crédito {formatMoney(statementQuery.data.filteredSummary.credit)} · {reconciliationPending?"pendiente (incluye importes provisionales)":"pendiente"} {formatMoney(statementQuery.data.filteredSummary.outstanding)}</p>}
        <Card className="min-w-0 border-border/70 shadow-none">
          <h2 className="sr-only">Movimientos de cuenta</h2>
          <CardContent className="min-w-0 p-0">
            <DataTable tableId="customer-account-ledger" pattern="ledger" columns={columns} data={rows} isLoading={statementQuery.isLoading} emptyMessage="No hay movimientos para mostrar con los filtros actuales." errorMessage={statementQuery.isError ? "No se pudieron cargar los movimientos" : undefined} onRetry={() => void statementQuery.refetch()} getRowId={(row) => row.id} density="compact" className="[&_th]:px-2 [&_td]:px-2" mobile={{primary:"reference",labels:{business_date:"Fecha",due_date:"Vencimiento",debit:"Débito",credit:"Crédito",running_balance:"Saldo",outstanding:"Pendiente",status:"Estado"}}} />
          </CardContent>

        {!statementQuery.isError&&!statementQuery.isLoading&&<DataTablePagination
          page={page}
          totalPages={totalPages}
          totalItems={total}
          rangeStart={total?(page-1)*pageSize+1:0}
          rangeEnd={Math.min(total,page*pageSize)}
          pageSize={pageSize}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          onPageChange={setPage}
          onPageSizeChange={(value) => setPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number])}
          itemLabel="movimientos"
        />}
        </Card>
      </PageContainer>
    </AppLayout>
  );
}
