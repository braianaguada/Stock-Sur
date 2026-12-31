import { Suspense, lazy, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { AppLayout } from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { useToast } from "@/hooks/use-toast";
import { Plus } from "lucide-react";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { QuotesTable } from "@/features/quotes/components/QuotesTable";
import { useQuotesFlow } from "@/features/quotes/hooks/useQuotesFlow";
import { NativeHtmlPrintWorkspace } from "@/features/documents/components/NativeHtmlPrintWorkspace";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { Link } from "react-router-dom";
import { canCreateDocumentDraft } from "@/lib/permissions";

const QuoteDetailDialog = lazy(() => import("@/features/quotes/components/QuoteDetailDialog").then(module => ({ default: module.QuoteDetailDialog })));

export default function QuotesPage() {
  const { settings } = useCompanyBrand();
  const { toast } = useToast();
  const { currentCompany, roles, companyRoleCodes, companyPermissionCodes } = useAuth();
  const hasPermission = (code: string) => roles.includes("admin") || roles.includes("superadmin") || companyRoleCodes.includes("admin") || companyPermissionCodes.includes(code);
  const canView = Boolean(currentCompany) && hasPermission("quotes.view");
  const canExport = canView && hasPermission("quotes.print");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const restoreFocus = useRef<string | null>(null);
  const {
    currentCompanyId, detailDialogOpen, exportPDF, exportingId, printJob, closePrintJob, isPrintCurrent,
    isLoading, quotesError, retryQuotes, quoteLines, quoteLinesLoading, quoteLinesError, retryQuoteLines,
    selectedQuote, quotes, search, setDetailDialogOpen, setSearch, setSelectedQuoteId,
  } = useQuotesFlow({ appName: settings.app_name, currentCompanyId: canView ? currentCompany?.id ?? null : null, toast });
  const pagination = usePaginationSlice({ items: quotes, page, pageSize });
  const closeDetail = (open: boolean) => {
    setDetailDialogOpen(open);
    if (!open) {
      setSelectedQuoteId(null);
      const targetId = restoreFocus.current;
      window.setTimeout(() => { if (targetId && document.activeElement === document.body && !document.querySelector('[role="dialog"][data-state="open"]')) document.getElementById(targetId)?.focus(); }, 100);
    }
  };
  return (
    <AppLayout>
      <PageContainer archetype="workspace" className="page-shell domain-commercial">
        <PageHeader title="Presupuestos anteriores" description="Archivo histórico de solo lectura. Creá todos los presupuestos nuevos en Documentos." actions={currentCompany && canCreateDocumentDraft(roles) && hasPermission("documents.create") ? <Button asChild><Link to="/documents?new=quick-budget"><Plus /> Presupuesto nuevo</Link></Button> : undefined} />
        {!currentCompany ? <CompanyAccessNotice description="Seleccioná una empresa activa para consultar presupuestos anteriores." /> : !canView ? <CompanyAccessNotice title="Sin permiso para ver presupuestos anteriores" description="Solicitá el acceso a quien administra la empresa." /> : null}
        {canView ? <>
          <FilterToolbar><div className="min-w-0 flex-1"><ClearableSearchInput aria-label="Buscar presupuestos" placeholder="Buscar cliente o número." value={search} onValueChange={value => { setSearch(value); setPage(1); }} disabled={!currentCompanyId} /></div></FilterToolbar>
          <div className="rounded-lg border bg-card">
            <QuotesTable quotes={pagination.pagedItems} isLoading={isLoading} isError={quotesError} hasSearch={Boolean(search.trim())} exportingId={exportingId} canExport={canExport} canDelete={false} onRetry={() => void retryQuotes()} onView={(quote, trigger) => {restoreFocus.current=trigger.id;setSelectedQuoteId(quote.id);setDetailDialogOpen(true);}} onExport={exportPDF} onDelete={() => undefined} />
            {!isLoading && !quotesError && quotes.length > 0 ? <DataTablePagination page={pagination.page} totalPages={pagination.totalPages} totalItems={quotes.length} rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd} pageSize={pageSize} pageSizeOptions={[10,20,50,100]} onPageChange={setPage} onPageSizeChange={value => {setPageSize(value);setPage(1);}} itemLabel="presupuestos" /> : null}
          </div>
        </> : null}
      </PageContainer>
      {detailDialogOpen && selectedQuote ? <Suspense fallback={<div className="py-8 text-center text-sm text-muted-foreground">Cargando presupuesto…</div>}>
        <QuoteDetailDialog open={detailDialogOpen} onOpenChange={closeDetail} onReturnFocus={() => {if(restoreFocus.current)document.getElementById(restoreFocus.current)?.focus();}} quote={selectedQuote} lines={quoteLines} isLoading={quoteLinesLoading} isError={quoteLinesError} onRetry={() => void retryQuoteLines()} exporting={Boolean(exportingId)} canExport={canExport} onExport={() => {if(canExport)void exportPDF(selectedQuote);}} />
      </Suspense> : null}
      {printJob && isPrintCurrent() && <NativeHtmlPrintWorkspace job={printJob} isCurrent={isPrintCurrent} onClose={closePrintJob} />}
    </AppLayout>
  );
}
