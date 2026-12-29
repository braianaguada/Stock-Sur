import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { searchIncludes } from "@/lib/search";
import { tablePreferenceScope, useScopedTablePreference, isOneOf, isShortCatalogSearch } from "@/hooks/useScopedTablePreference";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateSupplierQueries } from "@/lib/invalidate";
import { queryKeys } from "@/lib/query-keys";
import type {
  MappingColumnOption,
  MappingPreviewRow,
  MappingSelection,
} from "@/features/suppliers/components/ColumnMappingModal";
import type { PdfMappingSelection } from "@/features/suppliers/components/PdfMappingModal";
import { useSupplierImportFlow } from "@/features/suppliers/hooks/useSupplierImportFlow";
import { useSupplierOrderActions } from "@/features/suppliers/hooks/useSupplierOrderActions";
import {
  useCreateSupplierPurchaseOrder,
  useSupplierPurchaseOrders,
} from "@/features/purchase-orders/hooks";
import type { SupplierPurchaseOrder } from "@/features/purchase-orders/types";
import { deleteSupplier, restoreSupplier, saveSupplier } from "@/features/suppliers/mutations";
import {
  fetchSupplierCatalogLines,
  fetchSupplierPricing,
  fetchSupplierCatalogVersions,
  fetchSupplierCatalogs,
  fetchSupplierReorderContext,
  fetchSuppliers,
} from "@/features/suppliers/queries";
import { previousComparableOffers } from "@/features/suppliers/catalog-history";
import { buildSupplierReorderSuggestions } from "@/features/suppliers/reorderSuggestions";
import {
  buildSupplierFormState,
  createCatalogDialogState,
  createEmptySupplierForm,
  groupSupplierVersionsByCatalog,
  selectSupplierCatalogVersionId,
} from "@/features/suppliers/state";
import type {
  CatalogLine,
  ExtractionReviewLine,
  NormalizeDiagnostics,
  OrderLine,
  ParsePdfProgress,
  Supplier,
  SupplierCatalog,
  SupplierCatalogVersion,
  SupplierFormState,
} from "@/features/suppliers/types";

const EMPTY_SUPPLIERS: Supplier[] = [];
const EMPTY_CATALOGS: SupplierCatalog[] = [];
const EMPTY_CATALOG_VERSIONS: SupplierCatalogVersion[] = [];
const EMPTY_CATALOG_LINES: CatalogLine[] = [];

type ToastFn = (options: { title: string; description?: string; variant?: "default" | "destructive" }) => void;

type UseSuppliersPageOptions = {
  companyId: string | null | undefined;
  actorId:string;
  identityScope?:string;
  canViewStock?: boolean;
  toast: ToastFn;
};

export function useSuppliersPage({
  companyId,
  actorId,
  identityScope=actorId,
  canViewStock = false,
  toast,
}: UseSuppliersPageOptions) {
  const [search, setSearch] = useState("");
  const scope = tablePreferenceScope("supplier-directory",companyId,identityScope);
  const [statusFilter,setStatusFilter] = useScopedTablePreference<"active"|"inactive"|"all">(scope,"status","active",isOneOf(["active","inactive","all"] as const));
  const [params,setParams] = useSearchParams();
  const paramRef = useRef(params); paramRef.current=params;
  const requestedSupplierId=params.get("supplier");
  const supplierId=requestedSupplierId && /^[0-9a-f-]{36}$/i.test(requestedSupplierId) ? requestedSupplierId : null;
  const requestedVersionId=params.get("version");
  const rawTab=params.get("tab");
  const catalogUiTab:"carga"|"historial"|"catalogo"|"pedidos"|"contacto"=rawTab==="carga" || rawTab==="historial" || rawTab==="pedidos" || rawTab==="contacto" ? rawTab : "catalogo";
  const patchParams=useCallback((patch:Record<string,string|null>,replace=true)=>{
    const next=new URLSearchParams(paramRef.current);
    for(const [key,value] of Object.entries(patch)) {if(value===null)next.delete(key);else next.set(key,value);}
    if(next.toString()!==paramRef.current.toString()){paramRef.current=next;setParams(next,{replace});}
  },[setParams]);
  const supplierQuery=useQuery({queryKey:["supplier-workspace-detail",companyId,supplierId],queryFn:()=>fetchSupplierPricing(companyId!,supplierId!),enabled:Boolean(companyId&&supplierId)});
  const selectedSupplier=supplierQuery.data??null;
  const catalogDialogOpen=Boolean(requestedSupplierId);
  const setActiveVersionId=(value:string|null)=>{if(paramRef.current.get("supplier")===supplierId)patchParams({version:value});};
  const setCatalogUiTab=(value:"carga"|"historial"|"catalogo"|"pedidos"|"contacto")=>{if(paramRef.current.get("supplier")===supplierId)patchParams({tab:value});};
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [supplierToDelete, setSupplierToDelete] = useState<Supplier | null>(null);
  const [catalogSearch,setCatalogSearch] = useScopedTablePreference<string>(tablePreferenceScope("supplier-catalog-search",companyId,identityScope&&supplierId?identityScope+":"+supplierId:null),"product-search","",isShortCatalogSearch);
  const [orderItems, setOrderItems] = useState<Record<string, OrderLine>>({});
  const [lineQuantities, setLineQuantities] = useState<Record<string, number>>({});
  const [form, setForm] = useState<SupplierFormState>(createEmptySupplierForm);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [documentTitle, setDocumentTitle] = useState("");
  const [documentNotes, setDocumentNotes] = useState("");
  const [selectedCatalogId, setSelectedCatalogId] = useState("new");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dropDetailOpen, setDropDetailOpen] = useState(false);
  const [lastDiagnostics, setLastDiagnostics] = useState<NormalizeDiagnostics | null>(null);
  const [mappingModalOpen, setMappingModalOpen] = useState(false);
  const [mappingModalColumns, setMappingModalColumns] = useState<MappingColumnOption[]>([]);
  const [mappingModalPreviewRows, setMappingModalPreviewRows] = useState<MappingPreviewRow[]>([]);
  const [mappingModalSuggested, setMappingModalSuggested] = useState<Omit<MappingSelection, "remember">>({
    descriptionColumn: "",
    priceColumn: "",
    currencyColumn: null,
    supplierCodeColumn: null,
  });
  const [mappingModalConfidence, setMappingModalConfidence] = useState(0);
  const [pdfMappingOpen, setPdfMappingOpen] = useState(false);
  const [pdfMappingHeaders, setPdfMappingHeaders] = useState<string[]>([]);
  const [pdfMappingRows, setPdfMappingRows] = useState<string[][]>([]);
  const [pdfMappingSuggested, setPdfMappingSuggested] = useState<Omit<PdfMappingSelection, "remember">>({
    descriptionColumn: "col_1",
    priceColumn: "col_2",
    codeColumn: null,
    taxColumn: null,
    preferPriceAtEnd: true,
    filterRowsWithoutPrice: true,
  });
  const [pdfProgress, setPdfProgress] = useState<ParsePdfProgress | null>(null);
  const [extractionReviewOpen, setExtractionReviewOpen] = useState(false);
  const [extractionReviewLines, setExtractionReviewLines] = useState<ExtractionReviewLine[]>([]);
  const [lastPurchaseOrder, setLastPurchaseOrder] = useState<SupplierPurchaseOrder | null>(null);

  const xlsxMappingResolverRef = useRef<((value: MappingSelection | null) => void) | null>(null);
  const pdfMappingResolverRef = useRef<((value: PdfMappingSelection | null) => void) | null>(null);
  const qc = useQueryClient();
  const deferredSearch = useDeferredValue(search);
  const trimmedDeferredSearch = deferredSearch.trim();
  const deferredCatalogSearch = useDeferredValue(catalogSearch);
  const trimmedDeferredCatalogSearch = deferredCatalogSearch.trim();

  const resetCatalogDialogState = useCallback(() => {
    const nextState = createCatalogDialogState();
    setOrderItems(nextState.orderItems);
    setLineQuantities(nextState.lineQuantities);
    setLastDiagnostics(nextState.lastDiagnostics);
    setPdfProgress(nextState.pdfProgress);
    setSelectedCatalogId(nextState.selectedCatalogId);
    setSelectedFile(nextState.selectedFile);
    setExtractionReviewOpen(false);
    setExtractionReviewLines([]);
    setLastPurchaseOrder(null);
  }, []);

  const previousSupplierRef=useRef(supplierId);
  useEffect(()=>{if(previousSupplierRef.current!==supplierId){previousSupplierRef.current=supplierId;resetCatalogDialogState();}},[supplierId,resetCatalogDialogState]);
  const previousCompanyIdRef = useRef(companyId ?? null);
  useEffect(() => {
    const nextCompanyId = companyId ?? null;
    if (previousCompanyIdRef.current === nextCompanyId) return;

    const previous=previousCompanyIdRef.current;
    previousCompanyIdRef.current = nextCompanyId;
    resetCatalogDialogState();
    if(previous && nextCompanyId) patchParams({supplier:null,version:null,tab:null});
  }, [companyId, resetCatalogDialogState,patchParams]);

  const suppliersQuery = useQuery({
    queryKey: queryKeys.suppliers.list(companyId ?? null, trimmedDeferredSearch, statusFilter),
    enabled: Boolean(companyId),
    queryFn: () => fetchSuppliers({
      companyId: companyId!,
      statusFilter,
      search: trimmedDeferredSearch,
    }),
  });

  const catalogsQuery = useQuery({
    queryKey: queryKeys.suppliers.catalogs(companyId ?? null, selectedSupplier?.id),
    enabled: Boolean(companyId && selectedSupplier),
    queryFn: () => fetchSupplierCatalogs(companyId!, selectedSupplier!.id),
  });

  const catalogVersionsQuery = useQuery({
    queryKey: queryKeys.suppliers.catalogVersions(companyId ?? null, selectedSupplier?.id),
    enabled: Boolean(companyId && selectedSupplier),
    queryFn: () => fetchSupplierCatalogVersions(companyId!, selectedSupplier!.id),
  });

  const catalogVersions = catalogVersionsQuery.data ?? EMPTY_CATALOG_VERSIONS;
  const activeVersionId = catalogVersionsQuery.isSuccess
    ? requestedVersionId
      ? catalogVersions.some(v=>v.id===requestedVersionId)?requestedVersionId:null
      : selectSupplierCatalogVersionId(catalogVersions,null)
    : null;
  const activeCatalogLinesQuery = useQuery({
    queryKey: queryKeys.suppliers.catalogLines(companyId ?? null, activeVersionId, ""),
    enabled: Boolean(companyId && activeVersionId),
    queryFn: () => fetchSupplierCatalogLines({
      companyId: companyId!,
      versionId: activeVersionId!,
      search: "",
    }),
  });
  const activeVersionForHistory=catalogVersions.find(v=>v.id===activeVersionId);
  const sameSourceVersions=activeVersionForHistory?catalogVersions.filter(v=>v.catalog_id===activeVersionForHistory.catalog_id):[];
  const activePosition=sameSourceVersions.findIndex(v=>v.id===activeVersionId);
  const previousVersion=activePosition>=0?sameSourceVersions[activePosition+1]:null;
  const previousVersionQuery=useQuery({
    queryKey:queryKeys.suppliers.catalogLines(companyId??null,previousVersion?.id??null,""),
    enabled:Boolean(companyId&&previousVersion),
    queryFn:()=>fetchSupplierCatalogLines({companyId:companyId!,versionId:previousVersion!.id,search:""}),
  });
  const offerHistory=useMemo(()=>previousComparableOffers(activeCatalogLinesQuery.data??EMPTY_CATALOG_LINES,previousVersionQuery.data??EMPTY_CATALOG_LINES),[activeCatalogLinesQuery.data,previousVersionQuery.data]);
  const reorderContextQuery = useQuery({
    queryKey: queryKeys.suppliers.reorderSuggestions(companyId ?? null, activeVersionId),
    enabled: Boolean(canViewStock && companyId && activeVersionId && catalogDialogOpen),
    queryFn: () => fetchSupplierReorderContext({
      companyId: companyId!,
      versionId: activeVersionId!,
    }),
  });
  const purchaseOrdersQuery = useSupplierPurchaseOrders(
    selectedSupplier ? companyId ?? null : null,
    selectedSupplier?.id,
  );
  const createPurchaseOrderMutation = useCreateSupplierPurchaseOrder();

  const suppliers = suppliersQuery.data ?? EMPTY_SUPPLIERS;
  const catalogs = catalogsQuery.data ?? EMPTY_CATALOGS;
  const activeCatalogLines = useMemo(()=> (activeCatalogLinesQuery.data??EMPTY_CATALOG_LINES).filter(line=>!trimmedDeferredCatalogSearch||searchIncludes([line.product_name,line.raw_description,line.presentation_raw,line.supplier_code,line.additional_description].filter(Boolean).join(" "),trimmedDeferredCatalogSearch)),[activeCatalogLinesQuery.data,trimmedDeferredCatalogSearch]);
  const stockRows = reorderContextQuery.data?.stockRows ?? [];
  const reorderSuggestions = useMemo(
    () => reorderContextQuery.data
      ? buildSupplierReorderSuggestions(
        reorderContextQuery.data.lines,
        reorderContextQuery.data.stockRows,
      )
      : [],
    [reorderContextQuery.data],
  );

  const catalogsById = useMemo(
    () => new Map(catalogs.map((catalog) => [catalog.id, catalog])),
    [catalogs],
  );
  const catalogVersionsById = useMemo(
    () => new Map(catalogVersions.map((version) => [version.id, version])),
    [catalogVersions],
  );
  const catalogTitleById = useMemo(
    () => new Map(catalogs.map((catalog) => [catalog.id, catalog.title])),
    [catalogs],
  );
  const activeVersion = useMemo(
    () => (activeVersionId ? catalogVersionsById.get(activeVersionId) ?? null : null),
    [activeVersionId, catalogVersionsById],
  );
  const versionsByCatalog = useMemo(
    () => groupSupplierVersionsByCatalog(catalogVersions),
    [catalogVersions],
  );


  const {
    closeMappingModal,
    closePdfMappingModal,
    confirmMappingModal,
    confirmPdfMappingModal,
    confirmImportMutation,
    recoverSupplierImport,releaseSupplierAttempt,supplierAttemptPending,
    uploadCatalogMutation,
  } = useSupplierImportFlow({
    currentCompanyId: companyId ?? null,
    actorId,
    selectedSupplier,
    selectedFile,
    selectedCatalogId,
    documentTitle,
    documentNotes,
    catalogsById,
    queryClient: qc,
    setDocumentTitle,
    setDocumentNotes,
    setSelectedCatalogId,
    setSelectedFile,
    setPdfProgress,
    setLastDiagnostics,
    setExtractionReviewOpen,
    setExtractionReviewLines,
    setActiveVersionId,
    setCatalogUiTab,
    setOrderItems,
    setLineQuantities,
    setMappingModalOpen,
    setMappingModalColumns,
    setMappingModalPreviewRows,
    setMappingModalSuggested,
    setMappingModalConfidence,
    setPdfMappingOpen,
    setPdfMappingHeaders,
    setPdfMappingRows,
    setPdfMappingSuggested,
    xlsxMappingResolverRef,
    pdfMappingResolverRef,
    toast,
  });

  const {
    addToOrder,
    addSuggestionsToOrder,
    copyOrderMessage,
    emailLink,
    goToPurchaseOrder,
    goToPurchaseOrders,
    openEmail,
    openWhatsApp,
    orderLines,
    orderTotalsByCurrency,
    removeOrderItem,
    updateLineQuantity,
    updateOrderQuantity,
  } = useSupplierOrderActions({
    selectedSupplier,
    activeVersion,
    catalogTitleById,
    orderItems,
    lineQuantities,
    setOrderItems,
    setLineQuantities,
    toast,
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error("Necesitas una empresa activa para guardar proveedores.");
      await saveSupplier({
        companyId,
        form,
        editingId: editing?.id ?? null,
      });
    },
    onSuccess: async () => {
      await invalidateSupplierQueries(qc, companyId!);
      await qc.invalidateQueries({queryKey:["supplier-workspace-detail",companyId]});
      await qc.invalidateQueries({queryKey:["supplier-directory-versions",companyId]});
      setDialogOpen(false);
      setEditing(null);
      setForm(createEmptySupplierForm());
      setShowAdvanced(false);
      toast({ title: editing ? "Proveedor actualizado" : "Proveedor creado" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo guardar el proveedor",
        description: error instanceof Error ? error.message : "Error desconocido",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (supplierId: string) => {
      if (!companyId) throw new Error("Necesitás una empresa activa para desactivar proveedores.");
      await deleteSupplier(companyId, supplierId);
    },
    onSuccess: async () => {
      await invalidateSupplierQueries(qc, companyId!);
      toast({ title: "Proveedor desactivado" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo desactivar el proveedor",
        description: error instanceof Error ? error.message : "Error desconocido",
        variant: "destructive",
      });
    },
  });

  const restoreMutation = useMutation({
    mutationFn: async (supplierId: string) => {
      if (!companyId) throw new Error("Necesitas una empresa activa para restaurar proveedores.");
      await restoreSupplier(companyId, supplierId);
    },
    onSuccess: async () => {
      await invalidateSupplierQueries(qc, companyId!);
      toast({ title: "Proveedor restaurado" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo restaurar el proveedor",
        description: error instanceof Error ? error.message : "Error desconocido",
        variant: "destructive",
      });
    },
  });

  const openCreate = () => {
    setEditing(null);
    setForm(createEmptySupplierForm());
    setShowAdvanced(false);
    setDialogOpen(true);
  };

  const openEdit = (supplier: Supplier) => {
    setEditing(supplier);
    setForm(buildSupplierFormState(supplier));
    setDialogOpen(true);
  };

  const openCatalog = (supplier: Supplier) => {
    resetCatalogDialogState();
    patchParams({supplier:supplier.id,version:null,tab:"catalogo",view:null},false);
  };

  const onCatalogDialogOpenChange = (open: boolean) => {
    if(!open){resetCatalogDialogState();patchParams({supplier:null,version:null,tab:null},false);}
  };

  const onCatalogVersionSelect = (versionId: string) => {
    patchParams({version:versionId,tab:"catalogo"});
    setOrderItems({});
    setLineQuantities({});
  };

  const onExtractionReviewLineChange = (lineId: string, patch: Partial<ExtractionReviewLine>) => {
    setExtractionReviewLines((previousLines) =>
      previousLines.map((line) => (line.id === lineId ? { ...line, ...patch } : line)),
    );
  };

  const onRemoveExtractionReviewLine = (lineId: string) => {
    setExtractionReviewLines((previousLines) => previousLines.filter((line) => line.id !== lineId));
  };

  const onCreatePurchaseOrder = () => {
    if (!companyId || !selectedSupplier || !activeVersionId || orderLines.length === 0) return;
    createPurchaseOrderMutation.mutate({
      companyId,
      supplierId: selectedSupplier.id,
      catalogVersionId: activeVersionId,
      lines: orderLines.map((line) => ({ catalogLineId: line.id, quantity: line.quantity })),
    }, {
      onSuccess: (order) => {
        setLastPurchaseOrder(order);
        setOrderItems({});
        setLineQuantities({});
        toast({ title: `Orden #${order.order_number} generada` });
      },
      onError: (error: unknown) => toast({
        title: "No se pudo generar la orden",
        description: error instanceof Error ? error.message : "Error desconocido",
        variant: "destructive",
      }),
    });
  };

  return {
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
    form,
    goToPurchaseOrder,
    goToPurchaseOrders,
    isCatalogLoading: activeCatalogLinesQuery.isLoading,
    isReorderSuggestionsLoading: reorderContextQuery.isLoading,
    isHistoryLoading: catalogVersionsQuery.isLoading,
    historyError: catalogVersionsQuery.isError || catalogsQuery.isError,
    retryHistory:()=>{void catalogVersionsQuery.refetch();void catalogsQuery.refetch();},
    supplierLoading: supplierQuery.isLoading,
    supplierError: Boolean(catalogDialogOpen && !supplierQuery.isLoading && (!selectedSupplier || supplierQuery.isError)),
    retrySupplier:()=>void supplierQuery.refetch(),
    stockRows,
    stockAvailable:reorderContextQuery.isSuccess,
    reorderError: reorderContextQuery.isError,
    offerHistory,
    previousVersion,
    offerHistoryLoading:previousVersionQuery.isLoading && Boolean(previousVersion),
    offerHistoryError:previousVersionQuery.isError,
    isLoading: suppliersQuery.isLoading,
    suppliersError: suppliersQuery.isError,
    retrySuppliers: () => suppliersQuery.refetch(),
    catalogError: activeCatalogLinesQuery.isError,
    retryCatalog: () => activeCatalogLinesQuery.refetch(),
    lastDiagnostics,
    lineQuantities,
    mappingModalColumns,
    mappingModalConfidence,
    mappingModalOpen,
    mappingModalPreviewRows,
    mappingModalSuggested,
    onCatalogDialogOpenChange,
    onCatalogVersionSelect,
    onCopyOrderMessage: copyOrderMessage,
    onConfirmExtractionImport: () => confirmImportMutation.mutate(extractionReviewLines),
    onExtractionReviewLineChange,
    onOpenEmail: openEmail,
    onOpenWhatsApp: openWhatsApp,
    onRemoveExtractionReviewLine,
    onRemoveOrderItem: removeOrderItem,
    onRestoreSupplier: (supplierId: string) => restoreMutation.mutate(supplierId),
    onUpdateLineQuantity: updateLineQuantity,
    onUpdateOrderQuantity: updateOrderQuantity,
    openCatalog,
    openCreate,
    openEdit,
    orderLines,
    orderTotalsByCurrency,
    purchaseOrders: purchaseOrdersQuery.data ?? [],
    reorderSuggestions,
    isPurchaseOrdersLoading: purchaseOrdersQuery.isLoading,
    isCreatingPurchaseOrder: createPurchaseOrderMutation.isPending,
    lastPurchaseOrder,
    onCreatePurchaseOrder,
    pdfMappingHeaders,
    pdfMappingOpen,
    pdfMappingRows,
    pdfMappingSuggested,
    pdfProgress,
    extractionImportPending: confirmImportMutation.isPending,
    extractionReviewLines,
    extractionReviewOpen,
    confirmImportMutation,
    recoverSupplierImport,releaseSupplierAttempt,supplierAttemptPending,
    saveMutation,
    search,
    selectedCatalogId,
    selectedFile,
    selectedSupplier,
    supplierEmailLink: emailLink,
    setCatalogSearch,
    setCatalogUiTab,
    setDialogOpen,
    setDocumentNotes,
    setDocumentTitle,
    setDropDetailOpen,
    setExtractionReviewLines,
    setExtractionReviewOpen,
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
  };
}
