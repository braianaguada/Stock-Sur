import { Suspense, lazy, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { AppLayout } from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { useToast } from "@/hooks/use-toast";
import { Plus } from "lucide-react";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { QuotesTable } from "@/features/quotes/components/QuotesTable";
import { useQuotesFlow } from "@/features/quotes/hooks/useQuotesFlow";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { Link } from "react-router-dom";
import { canCreateDocumentDraft } from "@/lib/permissions";

const QuoteDetailDialog = lazy(() => import("@/features/quotes/components/QuoteDetailDialog").then((module) => ({ default: module.QuoteDetailDialog })));
const QuoteEditorDialog = lazy(() => import("@/features/quotes/components/QuoteEditorDialog").then((module) => ({ default: module.QuoteEditorDialog })));

function QuotesDialogLoader() {
  return <div className="py-8 text-center text-sm text-muted-foreground">Cargando presupuesto...</div>;
}

export default function QuotesPage() {
  const { settings } = useCompanyBrand();
  const { toast } = useToast();
  const { user, currentCompany, roles, companyRoleCodes, companyPermissionCodes } = useAuth();
  const hasPermission = (code: string) => roles.includes("admin") || roles.includes("superadmin") || companyRoleCodes.includes("admin") || companyPermissionCodes.includes(code);
  const canView = Boolean(currentCompany) && hasPermission("quotes.view");
  const canCreate = canView && hasPermission("quotes.create");
  const canExport = canView && hasPermission("quotes.print");
  const canDelete = canView && hasPermission("quotes.delete");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const restoreFocus = useRef<string | null>(null);
  const {
    addLine,
    currentCompanyId,
    customers,
    deleteMutation,
    detailDialogOpen,
    dialogOpen,
    exportPDF,
    exportingId,
    form,
    isLoading,
    quotesError, retryQuotes,
    lines,
    openCreate,
    quoteLines,
    quoteLinesLoading, quoteLinesError, retryQuoteLines, selectedQuote,
    quoteToDelete,
    quotes,
    removeLine,
    saveMutation,
    search,
    setDetailDialogOpen,
    setDialogOpen,
    setForm,
    setQuoteToDelete,
    setSearch,
    setSelectedQuoteId,
    updateLine,
  } = useQuotesFlow({
    appName: settings.app_name,
    currentCompanyId: canView ? currentCompany?.id ?? null : null,
    userId: user?.id ?? null,
    toast,
  });
  const pagination = usePaginationSlice({ items: quotes, page, pageSize });
  const closeDetail = (open: boolean) => {
    setDetailDialogOpen(open);
    if (!open) {
      setSelectedQuoteId(null);
      // The lazy dialog unmounts when closed; restore to the current row node,
      // even if the table re-rendered while the portal was open.
      const targetId = restoreFocus.current;
      window.setTimeout(() => { if (targetId && document.activeElement === document.body && !document.querySelector('[role="dialog"][data-state="open"]')) document.getElementById(targetId)?.focus(); }, 100);
    }
  };

  return (
    <AppLayout>
      <PageContainer archetype="workspace" className="page-shell domain-commercial">
        <PageHeader title="Presupuestos" description="Consultá las cotizaciones de este módulo. La nueva versión de presupuestos se encuentra en Documentos." actions={<>{canCreate ? <Button variant="outline" onClick={openCreate}>Nuevo en formato anterior</Button> : null}{currentCompany && canCreateDocumentDraft(roles) ? <Button asChild><Link to="/documents?new=quick-budget"><Plus /> Presupuesto rápido</Link></Button> : null}</>} />
        {!currentCompany ? <CompanyAccessNotice description="Seleccioná una empresa activa para ver y crear presupuestos." /> : !canView ? <CompanyAccessNotice title="Sin permiso para ver presupuestos anteriores" description="Solicitá el acceso a quien administra la empresa." /> : null}
        {canView ? <>
        <FilterToolbar><div className="min-w-0 flex-1"><ClearableSearchInput aria-label="Buscar presupuestos" placeholder="Buscar cliente o número…" value={search} onValueChange={(value) => { setSearch(value); setPage(1); }} disabled={!currentCompanyId} /></div></FilterToolbar>
        <div className="rounded-lg border bg-card">
          <QuotesTable
            quotes={pagination.pagedItems}
            isLoading={isLoading}
            isError={quotesError}
            hasSearch={Boolean(search.trim())}
            exportingId={exportingId}
            canExport={canExport}
            canDelete={canDelete}
            onRetry={() => void retryQuotes()}
            onView={(quote, trigger) => {
              restoreFocus.current = trigger.id;
              setSelectedQuoteId(quote.id);
              setDetailDialogOpen(true);
            }}
            onExport={exportPDF}
            onDelete={setQuoteToDelete}
          />
          {!isLoading && !quotesError && quotes.length > 0 ? <DataTablePagination page={pagination.page} totalPages={pagination.totalPages} totalItems={quotes.length} rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd} pageSize={pageSize} pageSizeOptions={[10, 20, 50, 100]} onPageChange={setPage} onPageSizeChange={(value) => { setPageSize(value); setPage(1); }} itemLabel="presupuestos" /> : null}
        </div>
        </> : null}
      </PageContainer>

      {dialogOpen && canCreate ? (
        <Suspense fallback={<QuotesDialogLoader />}>
          <QuoteEditorDialog
            open={dialogOpen}
            customers={customers}
            form={form}
            lines={lines}
            isSaving={saveMutation.isPending}
            onOpenChange={setDialogOpen}
            onFormChange={setForm}
            onAddLine={addLine}
            onLineChange={updateLine}
            onRemoveLine={removeLine}
            onSubmit={() => saveMutation.mutate()}
          />
        </Suspense>
      ) : null}

      <ConfirmDeleteDialog
        open={!!quoteToDelete && canDelete}
        onOpenChange={(open) => {
          if (!open) setQuoteToDelete(null);
        }}
        title="Eliminar presupuesto"
        description={quoteToDelete ? `Se eliminará el presupuesto #${quoteToDelete.quote_number} y sus líneas de forma permanente.` : ""}
        isPending={deleteMutation.isPending}
        waitForResult
        onConfirm={() => {
          if (!quoteToDelete || !canDelete) return;
          deleteMutation.mutate(quoteToDelete.id);
        }}
      />

      {detailDialogOpen && selectedQuote ? (
        <Suspense fallback={<QuotesDialogLoader />}>
          <QuoteDetailDialog open={detailDialogOpen} onOpenChange={closeDetail} onReturnFocus={() => { if (restoreFocus.current) document.getElementById(restoreFocus.current)?.focus(); }} quote={selectedQuote} lines={quoteLines} isLoading={quoteLinesLoading} isError={quoteLinesError} onRetry={() => void retryQuoteLines()} exporting={Boolean(exportingId)} canExport={canExport} onExport={() => { if (canExport) void exportPDF(selectedQuote); }} />
        </Suspense>
      ) : null}
    </AppLayout>
  );
}
