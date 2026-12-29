import { useSupplierCart } from "@/features/suppliers/hooks/useSupplierCart";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { Suspense, lazy, useEffect, useState } from "react";
import { Plus, Scale } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { SuppliersTable } from "@/features/suppliers/components/SuppliersTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { useSuppliersPage } from "@/features/suppliers/hooks/useSuppliersPage";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import type { SupplierComparisonOffer } from "@/features/suppliers/comparison/domain";

const SupplierFormDialog = lazy(async () => {
  const module = await import("@/features/suppliers/components/SupplierFormDialog");
  return { default: module.SupplierFormDialog };
});

const SupplierCatalogDialog = lazy(async () => {
  const module = await import("@/features/suppliers/components/SupplierCatalogDialog");
  return { default: module.SupplierCatalogDialog };
});

const SupplierDropDetailDialog = lazy(async () => {
  const module = await import("@/features/suppliers/components/SupplierDropDetailDialog");
  return { default: module.SupplierDropDetailDialog };
});

const SupplierExtractionReviewDialog = lazy(async () => {
  const module = await import("@/features/suppliers/components/SupplierExtractionReviewDialog");
  return { default: module.SupplierExtractionReviewDialog };
});

const SupplierComparison = lazy(async () => {
  const module = await import("@/features/suppliers/components/SupplierComparison");
  return { default: module.SupplierComparison };
});

const ColumnMappingModal = lazy(async () => {
  const module = await import("@/features/suppliers/components/ColumnMappingModal");
  return { default: module.ColumnMappingModal };
});

const PdfMappingModal = lazy(async () => {
  const module = await import("@/features/suppliers/components/PdfMappingModal");
  return { default: module.PdfMappingModal };
});

function SupplierDialogLoader() {
  return (
    <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
      Cargando proveedor...
    </div>
  );
}

export default function SuppliersPage() {
  const { currentCompany, user } = useAuth();
  const preferences = tablePreferenceScope("suppliers", currentCompany?.id, user?.id);
  const { toast } = useToast();
  const cart = useSupplierCart();
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [cartNotice,setCartNotice] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useScopedTablePreference<number>(preferences, "page-size", 20, isOneOf([20, 50, 100]));
  const [comparisonSelection, setComparisonSelection] = useState<SupplierComparisonOffer[]>([]);
  useEffect(() => {
    setComparisonSelection([]);
  }, [currentCompany?.id]);
  const {
    activeCatalogLines,
    activeVersion,
    activeVersionId,
    addToOrder,
    addSuggestionsToOrder,
    catalogDialogOpen,
    catalogSearch,
    catalogTitleById,
    catalogUiTab,
    catalogs,
    closeMappingModal,
    closePdfMappingModal,
    confirmMappingModal,
    confirmPdfMappingModal,
    deleteMutation,
    dialogOpen,
    documentNotes,
    documentTitle,
    dropDetailOpen,
    editing,
    extractionImportPending,
    recoverSupplierImport,releaseSupplierAttempt,supplierAttemptPending,
    extractionReviewLines,
    extractionReviewOpen,
    form,
    goToPurchaseOrder,
    goToPurchaseOrders,
    isCatalogLoading,
    isHistoryLoading,
    isLoading, suppliersError, retrySuppliers, catalogError, retryCatalog,
    isReorderSuggestionsLoading,
    lastDiagnostics,
    lineQuantities,
    mappingModalColumns,
    mappingModalConfidence,
    mappingModalOpen,
    mappingModalPreviewRows,
    mappingModalSuggested,
    onCatalogDialogOpenChange,
    onCatalogVersionSelect,
    onCopyOrderMessage,
    onConfirmExtractionImport,
    onExtractionReviewLineChange,
    onOpenEmail,
    onOpenWhatsApp,
    onRemoveExtractionReviewLine,
    onRemoveOrderItem,
    onRestoreSupplier,
    onUpdateLineQuantity,
    onUpdateOrderQuantity,
    openCatalog,
    openCreate,
    openEdit,
    orderLines,
    orderTotalsByCurrency,
    purchaseOrders,
    reorderSuggestions,
    isPurchaseOrdersLoading,
    isCreatingPurchaseOrder,
    lastPurchaseOrder,
    onCreatePurchaseOrder,
    pdfMappingHeaders,
    pdfMappingOpen,
    pdfMappingRows,
    pdfMappingSuggested,
    pdfProgress,
    saveMutation,
    search,
    selectedCatalogId,
    selectedFile,
    selectedSupplier,
    setCatalogSearch,
    setCatalogUiTab,
    setDialogOpen,
    setDocumentNotes,
    setDocumentTitle,
    setDropDetailOpen,
    setForm,
    setMappingModalOpen,
    setPdfMappingOpen,
    setSearch,
    setSelectedCatalogId,
    setSelectedFile,
    setShowAdvanced,
    setStatusFilter,
    setSupplierToDelete,
    showAdvanced,
    statusFilter,
    supplierToDelete,
    suppliers,
    uploadCatalogMutation,
    versionsByCatalog,
    setExtractionReviewLines,
    setExtractionReviewOpen,
  } = useSuppliersPage({
    actorId:user?.id??"",
    companyId: currentCompany?.id,
    toast,
  });
  const pagination = usePaginationSlice({ items: suppliers, page, pageSize });

  useEffect(() => setPage(1), [search, statusFilter, currentCompany?.id]);

  return (
    <AppLayout>
      <PageContainer className="page-shell">
        {!currentCompany ? (
          <CompanyAccessNotice description="Necesitas una empresa activa para trabajar con proveedores, catalogos e importaciones." />
        ) : null}

        <PageHeader
          eyebrow="Compras y catalogos"
          title="Proveedores"
          actions={(
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setComparisonOpen(true)} disabled={!currentCompany}>
                <Scale className="mr-2 h-4 w-4" /> Comparar listas
              </Button>
              <Button onClick={openCreate}><Plus className="mr-2 h-4 w-4" /> Nuevo proveedor</Button>
            </div>
          )}
        />

        <FilterToolbar>
          <div className="w-full md:max-w-sm"><ClearableSearchInput aria-label="Buscar proveedores" placeholder="Buscar nombre, contacto o correo…" value={search} onValueChange={setSearch} /></div>
          <div className="w-full md:w-56">
            <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as "active" | "inactive" | "all")}>
              <SelectTrigger aria-label="Filtrar proveedores por estado">
                <SelectValue placeholder="Estado" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Activos</SelectItem>
                <SelectItem value="inactive">Inactivos</SelectItem>
                <SelectItem value="all">Todos</SelectItem>
              </SelectContent>
            </Select>
          </div>
        {(search.trim() || statusFilter !== "active") ? <Button type="button" variant="ghost" onClick={() => { setSearch(""); setStatusFilter("active"); }}>Limpiar filtros</Button> : null}
        </FilterToolbar>

        <SuppliersTable
          suppliers={pagination.pagedItems}
          isLoading={isLoading}
          errorMessage={suppliersError ? "No se pudieron cargar los proveedores." : undefined}
          onRetry={retrySuppliers}
          onOpenCatalog={openCatalog}
          onOpenEdit={openEdit}
          onDelete={setSupplierToDelete}
          onRestore={onRestoreSupplier}
          footer={<DataTablePagination
          {...pagination}
          pageSize={pageSize}
          pageSizeOptions={[20, 50, 100]}
          onPageChange={setPage}
          onPageSizeChange={(nextPageSize) => { setPageSize(nextPageSize); setPage(1); }}
          itemLabel="proveedores"
        />}
        />
      </PageContainer>

      {dialogOpen ? (
        <Suspense fallback={<SupplierDialogLoader />}>
          <SupplierFormDialog
            open={dialogOpen}
            editingName={editing?.name}
            form={form}
            showAdvanced={showAdvanced}
            isSaving={saveMutation.isPending}
            onOpenChange={setDialogOpen}
            onShowAdvancedChange={setShowAdvanced}
            onFormChange={setForm}
            onSubmit={() => saveMutation.mutate()}
          />
        </Suspense>
      ) : null}

      {catalogDialogOpen ? (
        <Suspense fallback={<SupplierDialogLoader />}>
          <SupplierCatalogDialog
            open={catalogDialogOpen}
            onOpenChange={onCatalogDialogOpenChange}
            selectedSupplier={selectedSupplier}
            catalogUiTab={catalogUiTab}
            onCatalogUiTabChange={setCatalogUiTab}
            documentTitle={documentTitle}
            onDocumentTitleChange={setDocumentTitle}
            documentNotes={documentNotes}
            onDocumentNotesChange={setDocumentNotes}
            selectedCatalogId={selectedCatalogId}
            onSelectedCatalogIdChange={setSelectedCatalogId}
            selectedFile={selectedFile}
            onSelectedFileChange={setSelectedFile}
            onUpload={(sheet) => uploadCatalogMutation.mutate(sheet)}
            isUploading={uploadCatalogMutation.isPending}
            pendingImportNotice={supplierAttemptPending?<div className="rounded-lg border border-warning p-3 space-y-2 text-sm"><p>Hay una oferta pendiente de confirmar. Consultá antes de volver a importar.</p><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>recoverSupplierImport.mutate()} disabled={recoverSupplierImport.isPending}>Consultar intento</Button><Button variant="ghost" onClick={()=>void releaseSupplierAttempt().catch(error=>toast({title:"No se pudo verificar el intento",description:String(error),variant:"destructive"}))}>Verificar y liberar</Button></div></div>:undefined}
            pdfProgress={pdfProgress}
            lastDiagnostics={lastDiagnostics}
            onOpenDropDetail={() => setDropDetailOpen(true)}
            catalogs={catalogs}
            isHistoryLoading={isHistoryLoading}
            versionsByCatalog={versionsByCatalog}
            activeVersionId={activeVersionId}
            onSelectVersion={onCatalogVersionSelect}
            activeVersion={activeVersion}
            catalogTitleById={catalogTitleById}
            catalogSearch={catalogSearch}
            onCatalogSearchChange={setCatalogSearch}
            isCatalogLoading={isCatalogLoading}
            catalogError={catalogError}
            retryCatalog={retryCatalog}
            activeCatalogLines={activeCatalogLines}
            lineQuantities={lineQuantities}
            onLineQuantityChange={onUpdateLineQuantity}
            onAddToOrder={addToOrder}
            cartNotice={cartNotice}
            onAddToCart={cart && selectedSupplier && activeVersion && selectedSupplier.is_active ? (line) => {
              cart.add({
                id: line.id, versionId: activeVersion.id, supplierId: selectedSupplier.id, supplierName: selectedSupplier.name,
                listName: activeVersion.title ?? catalogTitleById.get(activeVersion.catalog_id) ?? "Listado",
                description: line.raw_description, normalizedDescription: null, supplierCode: line.supplier_code,
                matchedItemId: line.matched_item_id ?? null, cost: Number(line.cost), currency: line.currency, taxTreatment: line.tax_treatment,
              }, lineQuantities[line.id] ?? 1);
              setCartNotice(`En el carrito: ${line.raw_description}`);
            } : undefined}
            reorderSuggestions={reorderSuggestions}
            isReorderSuggestionsLoading={isReorderSuggestionsLoading}
            onAddReorderSuggestions={addSuggestionsToOrder}
            onViewPurchaseOrder={goToPurchaseOrder}
            onGoToPurchaseOrders={goToPurchaseOrders}
            orderLines={orderLines}
            orderTotalsByCurrency={orderTotalsByCurrency}
            onOrderQuantityChange={onUpdateOrderQuantity}
            onRemoveOrderItem={onRemoveOrderItem}
            onCopyOrderMessage={onCopyOrderMessage}
            onOpenEmail={onOpenEmail}
            onOpenWhatsApp={onOpenWhatsApp}
            purchaseOrders={purchaseOrders}
            isPurchaseOrdersLoading={isPurchaseOrdersLoading}
            isCreatingPurchaseOrder={isCreatingPurchaseOrder}
            lastPurchaseOrder={lastPurchaseOrder}
            onCreatePurchaseOrder={onCreatePurchaseOrder}
          />
        </Suspense>
      ) : null}

      {extractionReviewOpen ? (
        <Suspense fallback={<SupplierDialogLoader />}>
          <SupplierExtractionReviewDialog
            open={extractionReviewOpen}
            onOpenChange={setExtractionReviewOpen}
            fileName={selectedFile?.name ?? null}
            file={selectedFile}
            lines={extractionReviewLines}
            diagnostics={lastDiagnostics}
            isImporting={extractionImportPending}
            blocked={supplierAttemptPending}
            onRecover={()=>recoverSupplierImport.mutate()}
            onRelease={()=>void releaseSupplierAttempt().catch(error=>toast({title:"No se pudo verificar",description:String(error),variant:"destructive"}))}
            companyId={currentCompany?.id??""}
            catalogId={selectedCatalogId==="new"?null:selectedCatalogId}
            onLineChange={onExtractionReviewLineChange}
            onRemoveLine={onRemoveExtractionReviewLine}
            onConfirm={onConfirmExtractionImport}
            onCancel={() => {
              setExtractionReviewLines([]);
              setExtractionReviewOpen(false);
            }}
          />
        </Suspense>
      ) : null}

      <ConfirmDeleteDialog
        open={!!supplierToDelete}
        onOpenChange={(open) => {
          if (!open) setSupplierToDelete(null);
        }}
        title="Desactivar proveedor"
        confirmLabel="Desactivar"
        tone="neutral"
        description={
          supplierToDelete
            ? `El proveedor "${supplierToDelete.name}" dejará de aparecer entre los activos. Se conservarán sus catálogos e historial y podrás reactivarlo.`
            : ""
        }
        waitForResult
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (!supplierToDelete) return;
          if (!deleteMutation.isPending) deleteMutation.mutate(supplierToDelete.id, { onSuccess: () => setSupplierToDelete(null) });
        }}
      />

      {mappingModalOpen ? (
        <Suspense fallback={<SupplierDialogLoader />}>
          <ColumnMappingModal
            open={mappingModalOpen}
            onOpenChange={(open) => {
              if (!open) closeMappingModal();
              else setMappingModalOpen(true);
            }}
            columns={mappingModalColumns}
            previewRows={mappingModalPreviewRows}
            suggestedMapping={mappingModalSuggested}
            confidence={mappingModalConfidence}
            onConfirm={confirmMappingModal}
            onCancel={closeMappingModal}
          />
        </Suspense>
      ) : null}

      {pdfMappingOpen ? (
        <Suspense fallback={<SupplierDialogLoader />}>
          <PdfMappingModal
            open={pdfMappingOpen}
            onOpenChange={(open) => {
              if (!open) closePdfMappingModal();
              else setPdfMappingOpen(true);
            }}
            headers={pdfMappingHeaders}
            rows={pdfMappingRows}
            suggested={pdfMappingSuggested}
            onApply={confirmPdfMappingModal}
            onCancel={closePdfMappingModal}
          />
        </Suspense>
      ) : null}

      {dropDetailOpen ? (
        <Suspense fallback={<SupplierDialogLoader />}>
          <SupplierDropDetailDialog
            open={dropDetailOpen}
            onOpenChange={setDropDetailOpen}
            diagnostics={lastDiagnostics}
          />
        </Suspense>
      ) : null}

      <Dialog open={comparisonOpen} onOpenChange={setComparisonOpen}>
        <DialogContent aria-describedby={undefined} className="h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-6xl overflow-y-auto sm:h-[calc(100dvh-2rem)]">
          <DialogHeader>
            <DialogTitle>Comparación de proveedores</DialogTitle>
          </DialogHeader>
          <Suspense fallback={<SupplierDialogLoader />}>
            <SupplierComparison
              companyId={currentCompany?.id ?? null}
              selectedOffers={cart?.entries ?? comparisonSelection}
              canAdd={Boolean(cart)}
              onOpenCart={cart ? () => { setComparisonOpen(false); cart.open(); } : undefined}
              onRemoveOffer={(offerId) => cart ? cart.remove(offerId) : setComparisonSelection((current) => current.filter((offer) => offer.id !== offerId))}
              onClearSelection={() => cart ? cart.clear() : setComparisonSelection([])}
              onSelectOffer={(offer) => {
                if (!cart) return;
                cart.add(offer);
                // Selected button and tray update immediately; avoid a toast covering mobile modal actions.
              }}
            />
          </Suspense>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
