import { Suspense, lazy } from "react";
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

const QuoteDetailDialog = lazy(() => import("@/features/quotes/components/QuoteDetailDialog").then((module) => ({ default: module.QuoteDetailDialog })));
const QuoteEditorDialog = lazy(() => import("@/features/quotes/components/QuoteEditorDialog").then((module) => ({ default: module.QuoteEditorDialog })));

function QuotesDialogLoader() {
  return <div className="py-8 text-center text-sm text-muted-foreground">Cargando presupuesto...</div>;
}

export default function QuotesPage() {
  const { settings } = useCompanyBrand();
  const { toast } = useToast();
  const { user, currentCompany } = useAuth();
  const {
    addLine,
    currentCompanyId,
    customers,
    deleteMutation,
    detailDialogOpen,
    dialogOpen,
    exportPDF,
    form,
    isLoading,
    lines,
    openCreate,
    quoteLines,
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
    currentCompanyId: currentCompany?.id ?? null,
    userId: user?.id ?? null,
    toast,
  });

  return (
    <AppLayout>
      <PageContainer archetype="workspace" className="page-shell domain-commercial">
        <PageHeader title="Presupuestos" description="Crear y exportar presupuestos" actions={<Button onClick={openCreate} disabled={!currentCompanyId}><Plus /> Nuevo presupuesto</Button>} />
        {!currentCompanyId ? <CompanyAccessNotice description="Seleccioná una empresa activa para ver y crear presupuestos." /> : null}
        <FilterToolbar><div className="w-full max-w-lg"><ClearableSearchInput aria-label="Buscar presupuestos" placeholder="Buscar cliente o número…" value={search} onValueChange={setSearch} disabled={!currentCompanyId} /></div></FilterToolbar>
        <div className="rounded-lg border bg-card">
          <QuotesTable
            quotes={quotes}
            isLoading={isLoading}
            onView={(quote) => {
              setSelectedQuoteId(quote.id);
              setDetailDialogOpen(true);
            }}
            onExport={exportPDF}
            onDelete={setQuoteToDelete}
          />
        </div>
      </PageContainer>

      {dialogOpen ? (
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
        open={!!quoteToDelete}
        onOpenChange={(open) => {
          if (!open) setQuoteToDelete(null);
        }}
        title="Eliminar presupuesto"
        description={quoteToDelete ? `Esta accion eliminara el presupuesto #${quoteToDelete.quote_number} de forma permanente.` : ""}
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (!quoteToDelete) return;
          deleteMutation.mutate(quoteToDelete.id);
          setQuoteToDelete(null);
        }}
      />

      {detailDialogOpen ? (
        <Suspense fallback={<QuotesDialogLoader />}>
          <QuoteDetailDialog open={detailDialogOpen} onOpenChange={setDetailDialogOpen} lines={quoteLines} />
        </Suspense>
      ) : null}
    </AppLayout>
  );
}
