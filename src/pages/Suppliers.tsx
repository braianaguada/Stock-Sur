import { useSupplierCart } from "@/features/suppliers/hooks/useSupplierCart";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { Suspense, lazy, useEffect, useState, useMemo } from "react";
import { Plus, Scale, ShoppingCart, ArrowLeft } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { DataState } from "@/components/common/DataState";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { validQuantity } from "@/features/suppliers/cart";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { useSupplierPurchaseOrders } from "@/features/purchase-orders/hooks";
import { fetchSuppliers, fetchSupplierDirectoryVersions } from "@/features/suppliers/queries";
import { getEffectiveIdentityKey } from "@/contexts/auth-query-lifecycle";
import { displayStatus } from "@/features/purchase-orders/receipts";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { SuppliersTable } from "@/features/suppliers/components/SuppliersTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { useSuppliersPage } from "@/features/suppliers/hooks/useSuppliersPage";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import type { CatalogLine } from "@/features/suppliers/types";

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
  const { currentCompany, user, actorUser, impersonationMeta, isImpersonating, roles, companyPermissionCodes } = useAuth();
  const identity=getEffectiveIdentityKey({actorUserId:actorUser?.id??null,effectiveUserId:user?.id??null,impersonationId:impersonationMeta?.impersonationId??null});
  const preferences = tablePreferenceScope("suppliers", currentCompany?.id, user?identity:null);
  const canEdit=!isImpersonating && (roles.includes("admin")||roles.includes("superadmin")||companyPermissionCodes.includes("suppliers.edit"));
  const canViewStock=roles.includes("admin")||roles.includes("superadmin")||companyPermissionCodes.includes("stock.view");
  const [searchParams,setSearchParams]=useSearchParams();
  const navigate=useNavigate();
  const comparisonOpen=searchParams.get("view")==="comparison";
  const cartOpen=searchParams.get("view")==="cart";
  const setComparisonOpen=(open:boolean)=>setSearchParams(open?{view:"comparison"}:{});
  const openCartPage=()=>setSearchParams({view:"cart"});
  const { toast } = useToast();
  const cart = useSupplierCart();
  const [cartNotice,setCartNotice] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useScopedTablePreference<number>(preferences, "page-size", 20, isOneOf([20, 50, 100]));

  const {
    activeCatalogLines,
    activeVersion,
    activeVersionId,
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
    isHistoryLoading,historyError,retryHistory,supplierLoading,supplierError,retrySupplier,stockRows,stockAvailable,reorderError,offerHistory,previousVersion,offerHistoryLoading,offerHistoryError,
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
    identityScope:user?identity:"",
    canViewStock,
    companyId: currentCompany?.id,
    toast,
  });
  const [pendingExit,setPendingExit]=useState<(()=>void)|null>(null);
  const routeBusy=Boolean(cart?.busy)||uploadCatalogMutation.isPending||extractionImportPending||recoverSupplierImport.isPending;
  useNavigationRisk({busy:routeBusy,dirty:Boolean(selectedFile||orderLines.length),protectReload:true});
  const requestExit=(action:()=>void)=>{if(routeBusy)return;if(selectedFile||orderLines.length)setPendingExit(()=>action);else action();};
  const directoryVisible=!catalogDialogOpen&&!comparisonOpen&&!cartOpen;
  const companyId=currentCompany?.id??null;
  const directoryVersions=useQuery({queryKey:["supplier-directory-versions",companyId],queryFn:()=>fetchSupplierDirectoryVersions(companyId!),enabled:Boolean(companyId&&directoryVisible),staleTime:0});
  const directorySuppliers=useQuery({queryKey:["suppliers",companyId??"no-company","directory-meta-all"],queryFn:()=>fetchSuppliers({companyId:companyId!,statusFilter:"all",search:""}),enabled:Boolean(companyId&&directoryVisible),staleTime:0});
  const directoryOrders=useSupplierPurchaseOrders(directoryVisible?companyId:null);
  const ordersBySupplier=useMemo(()=>{
    const map=new Map<string,number>();
    for(const order of directoryOrders.data??[])if(displayStatus(order)==="SENT"||displayStatus(order)==="PARTIAL")map.set(order.supplier_id,(map.get(order.supplier_id)??0)+1);
    return map;
  },[directoryOrders.data]);
  const activeSuppliers=(directorySuppliers.data??[]).filter(supplier=>supplier.is_active);
  const hasCompleteOrders=directoryOrders.isSuccess && (directoryOrders.data??[]).every(order=>order.receipt_status!==undefined);
  const [listFilter,setListFilter]=useScopedTablePreference<"all"|"with-list"|"without-list">(preferences,"list-filter","all",isOneOf(["all","with-list","without-list"] as const));
  const visibleSuppliers=listFilter==="all"||!directoryVersions.isSuccess?suppliers:suppliers.filter(supplier=>directoryVersions.data?.has(supplier.id)===(listFilter==="with-list"));
  const pagination = usePaginationSlice({ items: visibleSuppliers, page, pageSize });
  const addCartOffer=(line:CatalogLine,quantity?:number)=>{
    if(!cart||!selectedSupplier?.is_active||!activeVersion||!canEdit)return;
    const requested=quantity??lineQuantities[line.id]??1;
    if(!validQuantity(requested)){toast({title:"Revisá la cantidad",description:"Debe ser una cantidad entera positiva en la presentación de la lista.",variant:"destructive"});return;}
    cart.add({id:line.id,versionId:activeVersion.id,supplierId:selectedSupplier.id,supplierName:selectedSupplier.name,listName:activeVersion.title??catalogTitleById.get(activeVersion.catalog_id)??"Listado",description:line.raw_description,normalizedDescription:null,supplierCode:line.supplier_code,matchedItemId:line.matched_item_id??null,cost:line.cost,currency:line.currency,taxTreatment:line.tax_treatment,presentation:line.presentation_raw,importedContentValue:line.content_value,importedContentUnit:line.content_unit},requested);
    setCartNotice(`Oferta seleccionada: ${line.raw_description}`);
  };
  const selectedIds=useMemo(()=>new Set(cart?.entries.map(entry=>entry.id)??[]),[cart?.entries]);

  useEffect(() => setPage(1), [search, statusFilter, listFilter,currentCompany?.id]);

  return (
    <AppLayout>
      <PageContainer className="page-shell" archetype="workspace">
        {!currentCompany ? (
          <CompanyAccessNotice description="Necesitas una empresa activa para trabajar con proveedores, catalogos e importaciones." />
        ) : null}

        {directoryVisible&&<>
        <PageHeader
          eyebrow="Compras"
          subtitle="Elegí dónde comprar, consultá las listas y retomá los pedidos pendientes."
          title="Proveedores"
          actions={(
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setComparisonOpen(true)} disabled={!currentCompany}>
                <Scale className="mr-2 h-4 w-4" /> Comparar ofertas
              </Button>
              {cart&&<Button variant="outline" onClick={openCartPage}><ShoppingCart className="mr-2 size-4"/>Carrito · {cart.entries.length}</Button>}
              {canEdit&&<Button onClick={openCreate}><Plus className="mr-2 h-4 w-4" /> Nuevo proveedor</Button>}
            </div>
          )}
        />

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[
          ["Proveedores activos",directorySuppliers.isSuccess?activeSuppliers.length:null,"Empresa seleccionada"],
          ["Con lista publicada",directorySuppliers.isSuccess&&directoryVersions.isSuccess?activeSuppliers.filter(s=>directoryVersions.data.has(s.id)).length:null,"Proveedores activos"],
          ["Sin lista publicada",directorySuppliers.isSuccess&&directoryVersions.isSuccess?activeSuppliers.filter(s=>!directoryVersions.data.has(s.id)).length:null,"Requieren una fuente"],
          ["Pedidos abiertos",hasCompleteOrders?Array.from(ordersBySupplier.values()).reduce((a,b)=>a+b,0):null,"Enviados y parciales"]
        ].map(([label,value,detail])=><div key={String(label)} className="rounded-lg border bg-card p-4"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="my-1 text-2xl font-semibold tabular-nums">{value??"—"}</p><p className="text-xs text-muted-foreground">{detail}</p></div>)}</div>
        {(directoryVersions.isError||directoryOrders.isError||directorySuppliers.isError)&&<div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">No se pudieron consultar todos los indicadores. <Button variant="outline" size="sm" onClick={()=>{void directoryVersions.refetch();void directoryOrders.refetch();void directorySuppliers.refetch();}}>Reintentar</Button></div>}
        <FilterToolbar>
          <div className="w-full min-w-0 flex-1"><ClearableSearchInput aria-label="Buscar proveedores" placeholder="Buscar nombre, contacto o correo…" value={search} onValueChange={setSearch} /></div>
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
        <Select value={listFilter} onValueChange={(value:"all"|"with-list"|"without-list")=>setListFilter(value)} disabled={!directoryVersions.isSuccess}><SelectTrigger className="w-full md:w-48" aria-label="Filtrar por lista"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">Todas las listas</SelectItem><SelectItem value="with-list">Con lista</SelectItem><SelectItem value="without-list">Sin lista</SelectItem></SelectContent></Select>
        {(search.trim() || statusFilter !== "active"||listFilter!=="all") ? <Button type="button" variant="ghost" onClick={() => { setSearch(""); setStatusFilter("active");setListFilter("all"); }}>Limpiar filtros</Button> : null}
        </FilterToolbar>

        <SuppliersTable
          suppliers={pagination.pagedItems}
          isLoading={isLoading}
          errorMessage={suppliersError ? "No se pudieron cargar los proveedores." : undefined}
          onRetry={retrySuppliers}
          versions={directoryVersions.data}
          versionsAvailable={directoryVersions.isSuccess}
          orderCounts={ordersBySupplier}
          ordersAvailable={hasCompleteOrders}
          canEdit={canEdit}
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
        <div className="grid gap-3 md:grid-cols-2"><div className="rounded-lg border bg-card p-4"><h2 className="font-semibold">Para resolver</h2><p className="my-2 text-sm text-muted-foreground">Revisá pedidos que todavía no se recibieron.</p><Button variant="outline" onClick={()=>navigate("/purchase-orders")}>Ver órdenes de compra</Button></div><div className="rounded-lg border bg-card p-4"><h2 className="font-semibold">Accesos de compra</h2><div className="mt-3 flex flex-wrap gap-2"><Button variant="outline" onClick={()=>setComparisonOpen(true)}>Comparar ofertas</Button>{cart&&<Button onClick={openCartPage}>Retomar carrito</Button>}</div></div></div>
        </>}
        {comparisonOpen&&!catalogDialogOpen&&<><PageHeader eyebrow="Compras" title="Comparar ofertas" subtitle="Misma unidad, base fiscal y moneda de referencia." actions={<><Button variant="outline" onClick={()=>setComparisonOpen(false)}><ArrowLeft className="mr-1 size-4"/>Proveedores</Button>{cart&&<Button onClick={openCartPage}><ShoppingCart className="mr-1 size-4"/>Carrito · {cart.entries.length}</Button>}</>}/><Suspense fallback={<SupplierDialogLoader/>}><SupplierComparison companyId={companyId} selectedOffers={cart?.entries??[]} canAdd={Boolean(cart&&canEdit)} onOpenCart={cart?openCartPage:undefined} onSelectOffer={(offer,quantity)=>cart?.add(offer,quantity)} onRemoveOffer={id=>cart?.remove(id)} onClearSelection={()=>cart?.clear()}/></Suspense></>}
        {cartOpen&&!catalogDialogOpen&&<><PageHeader eyebrow="Compras" title="Carrito de compras" subtitle="Prepará los borradores por proveedor sin modificar stock ni Caja." actions={<><Button variant="outline" disabled={routeBusy} onClick={()=>setComparisonOpen(true)}>Seguir comparando</Button><Button variant="outline" disabled={routeBusy} onClick={()=>setSearchParams({})}>Proveedores</Button></>}/>{cart?.workspace??<DataState variant="empty" title="Carrito no disponible" description="Necesitás permisos de edición de proveedores."/>}</>}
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

      {catalogDialogOpen && !selectedSupplier ? <div className="space-y-3"><Button variant="outline" onClick={()=>onCatalogDialogOpenChange(false)}>Volver a proveedores</Button>{supplierLoading?<DataState variant="loading" title="Cargando proveedor"/>:supplierError?<DataState variant="error" title="Proveedor no disponible en esta empresa" actionLabel="Reintentar" onAction={retrySupplier}/>:null}</div> : null}
      {catalogDialogOpen && selectedSupplier ? (
        <Suspense fallback={<SupplierDialogLoader />}>
          <SupplierCatalogDialog
            open={catalogDialogOpen}
            onOpenChange={open=>{if(!open)requestExit(()=>onCatalogDialogOpenChange(false));}}
            selectedSupplier={selectedSupplier} companyId={companyId}
            catalogUiTab={catalogUiTab}
            onCatalogUiTabChange={setCatalogUiTab}
            canEdit={canEdit}
            routeBusy={routeBusy}
            canViewStock={canViewStock}
            stockRows={stockRows}
            stockAvailable={stockAvailable}
            reorderError={reorderError}
            offerHistory={offerHistory}
            previousVersion={previousVersion}
            offerHistoryLoading={offerHistoryLoading}
            offerHistoryError={offerHistoryError}
            historyError={historyError}
            retryHistory={retryHistory}
            onEditSupplier={()=>openEdit(selectedSupplier)}
            selectedIds={selectedIds}
            onOpenCart={cart?()=>requestExit(openCartPage):undefined}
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
            cartNotice={cartNotice}
            onAddToCart={cart&&canEdit&&selectedSupplier.is_active?addCartOffer:undefined}
            reorderSuggestions={reorderSuggestions}
            isReorderSuggestionsLoading={isReorderSuggestionsLoading}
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

      </PageContainer>
      <UnsavedChangesDialog open={pendingExit!==null} onOpenChange={open=>{if(!open)setPendingExit(null);}} onDiscard={()=>{const action=pendingExit;setPendingExit(null);setSelectedFile(null);setExtractionReviewOpen(false);action?.();}} description="La carga de lista todavía no se guardó. Si salís, tendrás que volver a elegir y revisar el archivo." actionLabel="Descartar carga"/>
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


    </AppLayout>
  );
}
