import { useState } from "react";
import { Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { CustomerAccountDialog } from "@/features/customers/components/CustomerAccountDialog";
import { CustomerFormDialog } from "@/features/customers/components/CustomerFormDialog";
import { CustomersDataTable } from "@/features/customers/components/CustomersDataTable";
import type { Customer } from "@/features/customers/types";
import { useCustomersPage } from "@/features/customers/hooks/useCustomersPage";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export default function CustomersPage() {
  const { currentCompany, user } = useAuth();
  const { toast } = useToast();
  const [accountCustomer, setAccountCustomer] = useState<Customer | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(10);
  const {
    customerToDelete,
    customers,
    customersError,
    refetchCustomers,
    dialogOpen,
    editing,
    form,
    isLoading,
    saveMutation,
    validateFiscalMutation,
    deleteMutation,
    search,
    setCustomerToDelete,
    setDialogOpen,
    setForm,
    setSearch,
    openCreate,
    openEdit,
  } = useCustomersPage({
    companyId: currentCompany?.id,
    userId: user?.id,
    toast,
  });
  const pagination = usePaginationSlice({ items: customers, page, pageSize });

  return (
    <AppLayout>
      <PageContainer className="page-shell">
        {!currentCompany ? (
          <div className="surface-card-muted max-w-2xl px-5 py-4 text-sm text-foreground">
            Seleccioná una empresa para gestionar sus clientes.
          </div>
        ) : null}

        <PageHeader
          eyebrow="Base comercial"
          title="Clientes"
          actions={(
            <Button onClick={openCreate} disabled={!currentCompany}>
              <Plus className="h-4 w-4" /> Nuevo cliente
            </Button>
          )}
        />

        <FilterToolbar>
          <div className="min-w-0 flex-1"><ClearableSearchInput aria-label="Buscar clientes" placeholder="Buscar nombre, CUIT, correo o teléfono…" value={search} onValueChange={(value) => { setSearch(value); setPage(1); }} /></div>
          <Button variant="outline" asChild><Link to="/customers/occasional">Cliente ocasional · seguimiento</Link></Button>
        </FilterToolbar>
        <p className="text-xs text-muted-foreground">Cliente ocasional / Consumidor Final: no aplica Factura A ni cuenta corriente.</p>

        <Card className="min-w-0 overflow-hidden border-0 bg-transparent shadow-none md:border md:border-border/70 md:bg-card">
          <CustomersDataTable
            customers={pagination.pagedItems}
            isLoading={isLoading}
            error={customersError}
            onRetry={() => void refetchCustomers()}
            onViewAccount={setAccountCustomer}
            onEdit={openEdit}
            onDelete={setCustomerToDelete}
          />
        {!customersError && !isLoading ? <DataTablePagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          rangeStart={pagination.rangeStart}
          rangeEnd={pagination.rangeEnd}
          pageSize={pageSize}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          onPageChange={setPage}
          onPageSizeChange={(value) => {
            setPage(1);
            setPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number]);
          }}
          itemLabel="clientes"
        /> : null}
        </Card>
      </PageContainer>

      <CustomerFormDialog
        open={dialogOpen}
        editingCustomer={editing}
        form={form}
        isSaving={saveMutation.isPending}
        isValidatingFiscal={validateFiscalMutation.isPending}
        onOpenChange={setDialogOpen}
        onFormChange={setForm}
        onSubmit={() => saveMutation.mutate()}
        onValidateFiscal={() => validateFiscalMutation.mutate()}
      />

      <ConfirmDeleteDialog
        open={!!customerToDelete}
        onOpenChange={(open) => {
          if (!open) setCustomerToDelete(null);
        }}
        title="Eliminar cliente"
        description={customerToDelete ? `Esta accion eliminara a "${customerToDelete.name}" de forma permanente.` : ""}
        waitForResult
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (!customerToDelete) return;
          if (!deleteMutation.isPending) deleteMutation.mutate(customerToDelete.id, { onSuccess: () => setCustomerToDelete(null) });
        }}
      />

      <CustomerAccountDialog
        open={!!accountCustomer}
        companyId={currentCompany?.id}
        customer={accountCustomer}
        onOpenChange={(open) => {
          if (!open) setAccountCustomer(null);
        }}
        onToast={toast}
      />
    </AppLayout>
  );
}
