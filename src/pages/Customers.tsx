import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { MetricCard, MetricGrid } from "@/components/common/VisualSystem";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { CustomerFormDialog } from "@/features/customers/components/CustomerFormDialog";
import { CustomersDataTable } from "@/features/customers/components/CustomersDataTable";
import { CustomerWorkspaceDetail } from "@/features/customers/components/CustomerWorkspaceDetail";
import { useCustomersPage } from "@/features/customers/hooks/useCustomersPage";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;
const asPositive = (value: string | null, fallback: number) => {
  const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : fallback;
};

export default function CustomersPage() {
  const { currentCompany, user, companyPermissionCodes } = useAuth();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const canEdit = companyPermissionCodes.includes("customers.edit");
  const canCreate = companyPermissionCodes.includes("customers.create");
  const search = params.get("q") ?? "";
  const [searchDraft,setSearchDraft]=useState(search);
  const state = ["active","archived","all"].includes(params.get("state") ?? "") ? params.get("state")! : "active";
  const page = asPositive(params.get("page"), 1);
  const size = asPositive(params.get("size"), 25);
  const pageSize = PAGE_SIZE_OPTIONS.includes(size as typeof PAGE_SIZE_OPTIONS[number]) ? size : 25;
  const selectedCustomerId = params.get("customerId");
  const change = useCallback((patch: Record<string, string | null>, replace = true) => {
    setParams((old) => {
      const next = new URLSearchParams(old);
      for (const [key,value] of Object.entries(patch)) {
        if (value) next.set(key,value);
        else next.delete(key);
      }
      return next;
    }, { replace });
  }, [setParams]);
  useEffect(()=>setSearchDraft(search),[search]);
  useEffect(()=>{if(searchDraft===search)return;const timer=setTimeout(()=>change({q:searchDraft,page:null}),250);return()=>clearTimeout(timer);},[change,searchDraft,search]);
  const {
    customerToDelete, customers, total, summary, customersError, refetchCustomers, dialogOpen, editing,
    form, isLoading, saveMutation, validateFiscalMutation, deleteMutation,
    setCustomerToDelete, setDialogOpen, setForm, openCreate, openEdit,
  } = useCustomersPage({
    companyId: currentCompany?.id, userId: user?.id, toast, search, setSearch: (value) => change({q:value,page:null}), state, page, pageSize,
  });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    if (!isLoading && !customersError && summary && page > totalPages) change({page:String(totalPages)});
  }, [change, isLoading, customersError, summary, page, totalPages]);
  return (
    <AppLayout>
      <PageContainer className="page-shell">
        {!currentCompany ? <p role="status">Seleccioná una empresa para gestionar sus clientes.</p> : selectedCustomerId ? (
          <CustomerWorkspaceDetail key={currentCompany.id + ":" + selectedCustomerId} companyId={currentCompany.id} customerId={selectedCustomerId}
            canEdit={canEdit} canViewDocuments={companyPermissionCodes.includes("documents.view")} canViewCash={companyPermissionCodes.includes("cash.view")}
            onBack={() => change({customerId:null,tab:null,activityPage:null},false)} onEdit={openEdit} />
        ) : <>
          <PageHeader eyebrow="Base comercial" title="Clientes" description="Contactos, historial comercial y cuentas."
            actions={canCreate ? <Button onClick={openCreate}><Plus className="h-4 w-4" /> Nuevo cliente</Button> : undefined} />
          {summary && !customersError && !isLoading ? <MetricGrid>
            <MetricCard label="Clientes visibles" value={summary.active} format="plain" />
            <MetricCard label="Con saldo deudor" value={summary.debtors} format="plain" />
            <MetricCard label="Saldo deudor total" value={summary.receivable} helper="Incluye clientes ocultos con deuda" tone="info" />
            <MetricCard label="Ocultos del listado" value={summary.archived} format="plain" />
          </MetricGrid> : <p role={customersError ? "alert" : "status"} className="text-sm text-muted-foreground">{customersError ? "No se pudo verificar el resumen de clientes." : "Consultando clientes…"}</p>}
          <FilterToolbar>
            <div className="min-w-0 flex-1"><ClearableSearchInput aria-label="Buscar clientes" placeholder="Buscar nombre, CUIT, correo o teléfono…" value={searchDraft} onValueChange={setSearchDraft} /></div>
            <Select value={state} onValueChange={(value) => change({state:value === "active" ? null : value,page:null})}>
              <SelectTrigger aria-label="Estado" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="active">Visibles</SelectItem><SelectItem value="archived">Ocultos</SelectItem><SelectItem value="all">Todos</SelectItem></SelectContent>
            </Select>
            {(searchDraft || state !== "active") && <Button variant="ghost" onClick={() => {setSearchDraft("");change({q:null,state:null,page:null});}}>Limpiar</Button>}
            <Button variant="outline" asChild><Link to="/customers/occasional">Cliente ocasional · seguimiento</Link></Button>
          </FilterToolbar>
          <Card className="min-w-0 overflow-hidden border-0 bg-transparent shadow-none md:border md:border-border/70 md:bg-card">
            <CustomersDataTable customers={customers} isLoading={isLoading} error={customersError} onRetry={() => void refetchCustomers()}
              canEdit={canEdit} onViewAccount={(customer) => change({customerId:customer.id},false)} onEdit={openEdit} onDelete={setCustomerToDelete} />
            {!customersError && !isLoading && <DataTablePagination page={page} totalPages={totalPages} totalItems={total}
              rangeStart={total ? (page-1)*pageSize+1 : 0} rangeEnd={Math.min(total,page*pageSize)} pageSize={pageSize}
              pageSizeOptions={PAGE_SIZE_OPTIONS} onPageChange={(n) => change({page:String(n)})}
              onPageSizeChange={(value) => change({page:null,size:String(value)})} itemLabel="clientes" />}
          </Card>
          <p className="text-xs text-muted-foreground">Cliente ocasional / Consumidor Final: solo contado, sin Factura A ni cuenta corriente. Ocultar un cliente afecta sólo este listado; conserva sus operaciones, referencias y saldos.</p>
        </>}
      </PageContainer>
      <CustomerFormDialog open={dialogOpen} editingCustomer={editing} form={form} isSaving={saveMutation.isPending}
        isValidatingFiscal={validateFiscalMutation.isPending} onOpenChange={setDialogOpen} onFormChange={setForm}
        onSubmit={() => saveMutation.mutate()} onValidateFiscal={() => validateFiscalMutation.mutate()} />
      <ConfirmDeleteDialog open={!!customerToDelete} onOpenChange={(open) => { if (!open) setCustomerToDelete(null); }}
        title={customerToDelete?.archived_at ? "Volver a mostrar cliente" : "Ocultar cliente del listado"}
        description={customerToDelete ? customerToDelete.archived_at ? `Se mostrará nuevamente a "${customerToDelete.name}" en el listado principal.` : `"${customerToDelete.name}" se ocultará del listado principal. Podrás consultarlo desde Ocultos; conservará sus documentos, movimientos, saldo y referencias históricas y seguirá disponible para operaciones.` : ""}
        confirmLabel={customerToDelete?.archived_at ? "Mostrar" : "Ocultar del listado"} tone="neutral"
        waitForResult isPending={deleteMutation.isPending}
        onConfirm={() => { if (customerToDelete && canEdit && !deleteMutation.isPending) deleteMutation.mutate({id:customerToDelete.id,archive:!customerToDelete.archived_at},{onSuccess:() => setCustomerToDelete(null)}); }} />
    </AppLayout>
  );
}
