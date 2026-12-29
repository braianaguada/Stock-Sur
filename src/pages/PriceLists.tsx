import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef, VisibilityState } from "@tanstack/react-table";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { Label } from "@/components/ui/label";
import { DataTable } from "@/components/data-table/DataTable";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { Eye, Plus, RefreshCcw, Tags, X } from "lucide-react";
import { BasePricesTable } from "@/features/price-lists/components/BasePricesTable";
import { PriceListCreateDialog } from "@/features/price-lists/components/PriceListCreateDialog";
import { PriceListDetailDialog } from "@/features/price-lists/components/PriceListDetailDialog";
import { ServerQuickPriceConsultation } from "@/features/price-lists/components/ServerQuickPriceConsultation";
import { DEFAULT_PRICE_LIST_FORM, PRICE_LIST_STATUS_LABEL, PRICE_LIST_STATUS_TONE } from "@/features/price-lists/constants";
import { resolveConsultListIdForQuery } from "@/features/price-lists/lib/consultation";
import { resolvePriceListsNavigation, type PersistedPriceListsNavigation } from "@/features/price-lists/lib/navigation";
import type { PriceListFormState, PriceListSummary } from "@/features/price-lists/types";
import { usePriceListsData } from "@/features/price-lists/use-price-lists-data";
import { getErrorMessage } from "@/lib/errors";
import { formatDateTime } from "@/features/price-lists/utils";
import { CategoryBadge, InfoBadge, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";

const PAGE_SIZE_OPTIONS = [10, 50, 100, 200] as const;
const PRICE_LISTS_UI_STATE_KEY = "price-lists:ui-state";
const PRICE_BASE_COLUMNS_KEY = "price-lists:base-columns";
const PRICE_DETAIL_COLUMNS_KEY = "price-lists:detail-columns";
const QUICK_PRICE_LIST_KEY = "price-lists:quick-list";
const DEFAULT_BASE_COLUMN_VISIBILITY: VisibilityState = {
  sku: true,
  name: true,
  stock: true,
  attributes: false,
  brand: false,
  model: false,
  category: false,
  previous_base_cost: true,
  base_cost: true,
  cost_variation_pct: true,
  updated_at: true,
  updated_by: false,
};
const DEFAULT_DETAIL_COLUMN_VISIBILITY: VisibilityState = {
  sku: true,
  name: true,
  stock: true,
  attributes: false,
  calculated_price: true,
  price_source: true,
  estimated_margin: true,
  needs_recalculation: true,
  actions: true,
};
const BASE_COLUMN_OPTIONS: Array<{ id: keyof typeof DEFAULT_BASE_COLUMN_VISIBILITY; label: string }> = [
  { id: "sku", label: "SKU" },
  { id: "name", label: "Nombre" },
  { id: "stock", label: "Stock" },
  { id: "attributes", label: "Atributos" },
  { id: "brand", label: "Marca" },
  { id: "model", label: "Modelo" },
  { id: "category", label: "Categoría" },
  { id: "previous_base_cost", label: "Costo anterior" },
  { id: "base_cost", label: "Costo base" },
  { id: "cost_variation_pct", label: "Variación" },
  { id: "updated_at", label: "Última actualización" },
  { id: "updated_by", label: "Usuario" },
];

export default function PriceListsPage() {
  const { currentCompany, user, roles, companyRoleCodes, companyPermissionCodes } = useAuth();
  const canEditPrices = roles.includes("superadmin") || roles.includes("admin") || companyRoleCodes.includes("admin") || companyPermissionCodes.includes("price_lists.edit");
  const preferenceScope = tablePreferenceScope("price-lists", currentCompany?.id, user?.id);
  const { settings: companySettings } = useCompanyBrand();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const storageKey = currentCompany && user
    ? `${PRICE_LISTS_UI_STATE_KEY}:${user.id}:${currentCompany.id}`
    : null;
  const baseColumnsStorageKey = `${PRICE_BASE_COLUMNS_KEY}:${user?.id ?? "anonymous"}:${currentCompany?.id ?? "no-company"}`;
  const detailColumnsStorageKey = `${PRICE_DETAIL_COLUMNS_KEY}:${user?.id ?? "anonymous"}:${currentCompany?.id ?? "no-company"}`;
  const quickListStorageKey = `${QUICK_PRICE_LIST_KEY}:${user?.id ?? "anonymous"}:${currentCompany?.id ?? "no-company"}`;

  const [moduleTab, setModuleTab] = useState("base");
  const [baseSearch, setBaseSearch] = useState("");
  const [basePage, setBasePage] = useState(1);
  const [basePageSize, setBasePageSize] = useScopedTablePreference(preferenceScope, "base-page-size", 10, isOneOf(PAGE_SIZE_OPTIONS));
  const [listSearch, setListSearch] = useState("");
  const [detailSearch, setDetailSearch] = useState("");
  const [detailPage, setDetailPage] = useState(1);
  const [detailPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(10);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [quickDialogOpen, setQuickDialogOpen] = useState(false);
  const [quickListId, setQuickListId] = useState<string | null>(null);
  const [quickListHydratedKey, setQuickListHydratedKey] = useState<string | null>(null);
  const [detailDialogOpen, setDetailDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [recalculateTarget, setRecalculateTarget] = useState<{ id: string; name: string; pending: number | null } | null>(null);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  useEffect(() => { setDetailDialogOpen(false); setCreateDialogOpen(false); setDeleteDialogOpen(false); setSelectedListId(null); setRecalculateTarget(null); }, [preferenceScope]);
  const [detailTab, setDetailTab] = useState("products");
  const [baseColumnsOpen, setBaseColumnsOpen] = useState(false);
  const [detailColumnsOpen, setDetailColumnsOpen] = useState(false);
  const [baseColumnVisibility, setBaseColumnVisibility] = useState<VisibilityState>(DEFAULT_BASE_COLUMN_VISIBILITY);
  const [detailColumnVisibility, setDetailColumnVisibility] = useState<VisibilityState>(DEFAULT_DETAIL_COLUMN_VISIBILITY);
  const [baseColumnsHydrated, setBaseColumnsHydrated] = useState(false);
  const [detailColumnsHydrated, setDetailColumnsHydrated] = useState(false);
  const [uiStateHydratedKey, setUiStateHydratedKey] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState<PriceListFormState>(DEFAULT_PRICE_LIST_FORM);
  const [configDraft, setConfigDraft] = useState<PriceListFormState | null>(null);
  const [stockFilter, setStockFilter] = useScopedTablePreference<"all" | "in_stock" | "no_stock">(preferenceScope, "stock", "all", isOneOf(["all", "in_stock", "no_stock"] as const));
  const itemIdFromQuery = searchParams.get("itemId");
  const tabFromQuery = searchParams.get("tab");
  const alertListId=searchParams.get("listId");
  const isProductSetup = searchParams.get("setup") === "1" && Boolean(itemIdFromQuery);
  const priceRoundingConfig = useMemo(
    () => ({
      enabled: companySettings.price_rounding_enabled,
      increment: companySettings.price_rounding_increment,
    }),
    [companySettings.price_rounding_enabled, companySettings.price_rounding_increment],
  );

  const {
    itemIdentity, stockByItemId, marginSummary, baseQuery, detailQuery, metricsQuery, priceListsQuery,
    pagedBaseRows,
    allPriceLists,
    priceLists,
    profileNameByUserId,
    selectedList,
    selectedListHistory,
    selectedListProducts,
    pagedSelectedListProducts,
    snapshotsByListAndItemId,
    updateBaseCostMutation,
    createListMutation,
    updateListConfigMutation,
    recalculateMutation,
    updateProductOverrideMutation,
    deleteListMutation,
    basePagination,
    detailPagination,
  } = usePriceListsData({
    basePage,
    basePageSize,
    baseSearch,
    detailPage,
    detailPageSize,
    detailSearch,
    listSearch,
    selectedListId, stockFilter, baseEnabled: moduleTab === "base", detailEnabled: detailDialogOpen, itemIdFromQuery, priceRoundingConfig,
  });

  useEffect(() => {
    setUiStateHydratedKey(null);
    if (!storageKey || typeof window === "undefined") return;

    const rawState = sessionStorage.getItem(storageKey);
    let persistedState: PersistedPriceListsNavigation = {};

    if (rawState) {
      try {
        persistedState = JSON.parse(rawState) as PersistedPriceListsNavigation;
      } catch {
        sessionStorage.removeItem(storageKey);
      }
    }

    const resolved = resolvePriceListsNavigation({
      itemId: itemIdFromQuery,
      tab: tabFromQuery,
      persisted: persistedState,
    });
    const selectedSku = itemIdFromQuery && tabFromQuery === "base"
      ? itemIdentity?.sku
      : null;

    setBaseSearch(selectedSku ?? resolved.baseSearch);
    setListSearch(resolved.listSearch);
    setModuleTab(resolved.moduleTab);
    setUiStateHydratedKey(storageKey);
  }, [itemIdentity?.sku, itemIdFromQuery, storageKey, tabFromQuery]);

  useEffect(() => {
    if (!storageKey || uiStateHydratedKey !== storageKey || typeof window === "undefined") return;

    sessionStorage.setItem(
      storageKey,
      JSON.stringify({
        moduleTab,
        baseSearch,
        listSearch,
      }),
    );
  }, [baseSearch, listSearch, moduleTab, storageKey, uiStateHydratedKey]);

  useEffect(() => {
    setBaseColumnsHydrated(false);
    if (typeof window === "undefined") return;
    const raw = localStorage.getItem(baseColumnsStorageKey);
    if (!raw) {
      setBaseColumnVisibility(DEFAULT_BASE_COLUMN_VISIBILITY);
      setBaseColumnsHydrated(true);
      return;
    }

    try {
      const parsed = JSON.parse(raw) as VisibilityState;
      setBaseColumnVisibility({
        ...DEFAULT_BASE_COLUMN_VISIBILITY,
        ...parsed,
      });
      setBaseColumnsHydrated(true);
    } catch {
      localStorage.removeItem(baseColumnsStorageKey);
      setBaseColumnVisibility(DEFAULT_BASE_COLUMN_VISIBILITY);
      setBaseColumnsHydrated(true);
    }
  }, [baseColumnsStorageKey]);

  useEffect(() => {
    setDetailColumnsHydrated(false);
    if (typeof window === "undefined") return;
    const raw = localStorage.getItem(detailColumnsStorageKey);
    if (!raw) {
      setDetailColumnVisibility(DEFAULT_DETAIL_COLUMN_VISIBILITY);
      setDetailColumnsHydrated(true);
      return;
    }

    try {
      const parsed = JSON.parse(raw) as VisibilityState;
      setDetailColumnVisibility({
        ...DEFAULT_DETAIL_COLUMN_VISIBILITY,
        ...parsed,
      });
      setDetailColumnsHydrated(true);
    } catch {
      localStorage.removeItem(detailColumnsStorageKey);
      setDetailColumnVisibility(DEFAULT_DETAIL_COLUMN_VISIBILITY);
      setDetailColumnsHydrated(true);
    }
  }, [detailColumnsStorageKey]);

  useEffect(() => {
    if (!baseColumnsHydrated || typeof window === "undefined") return;
    localStorage.setItem(baseColumnsStorageKey, JSON.stringify(baseColumnVisibility));
  }, [baseColumnVisibility, baseColumnsHydrated, baseColumnsStorageKey]);

  useEffect(() => {
    if (!detailColumnsHydrated || typeof window === "undefined") return;
    localStorage.setItem(detailColumnsStorageKey, JSON.stringify(detailColumnVisibility));
  }, [detailColumnVisibility, detailColumnsHydrated, detailColumnsStorageKey]);

  useEffect(() => {
    setBasePage(1);
  }, [baseSearch, basePageSize]);

  useEffect(() => {
    setDetailPage(1);
  }, [detailSearch, detailPageSize]);

  const { id: configId, name: configName, description: configDescription, flete_pct: configFreight, utilidad_pct: configMarkup, impuesto_pct: configTax } = selectedList ?? {};
  const selectedConfig = useMemo(() => configId ? {
    name: configName ?? "",
    description: configDescription ?? "",
    flete_pct: String(configFreight ?? 0),
    utilidad_pct: String(configMarkup ?? 0),
    impuesto_pct: String(configTax ?? 0),
  } : null, [configId, configName, configDescription, configFreight, configMarkup, configTax]);
  useEffect(() => setConfigDraft(selectedConfig), [selectedConfig, detailDialogOpen]);

  const highlightedListId = useMemo(
    () =>
      resolveConsultListIdForQuery({
        currentListId: null,
        itemIdFromQuery,
        priceLists: allPriceLists,
        snapshotsByListAndItemId,
      }),
    [allPriceLists, itemIdFromQuery, snapshotsByListAndItemId],
  );
  const highlightedList = useMemo(
    () => allPriceLists.find((list) => list.id === highlightedListId) ?? null,
    [allPriceLists, highlightedListId],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    setQuickListHydratedKey(null);
    const persistedListId = localStorage.getItem(quickListStorageKey);
    setQuickListId(persistedListId);
    setQuickListHydratedKey(quickListStorageKey);
  }, [quickListStorageKey]);

  useEffect(() => {
    if (quickListHydratedKey !== quickListStorageKey) return;
    const resolvedListId = resolveConsultListIdForQuery({
      currentListId: quickListId,
      itemIdFromQuery,
      priceLists: allPriceLists,
      snapshotsByListAndItemId,
    });
    if (resolvedListId !== quickListId) setQuickListId(resolvedListId);
  }, [allPriceLists, itemIdFromQuery, quickListHydratedKey, quickListId, quickListStorageKey, snapshotsByListAndItemId]);

  useEffect(() => {
    if (typeof window === "undefined" || quickListHydratedKey !== quickListStorageKey) return;
    if (quickListId) localStorage.setItem(quickListStorageKey, quickListId);
    else localStorage.removeItem(quickListStorageKey);
  }, [quickListHydratedKey, quickListId, quickListStorageKey]);

  const openListDetail = useCallback((priceListId: string) => {
    setSelectedListId(priceListId);
    setDetailSearch("");
    setDetailPage(1);
    setDetailTab("products");
    setDetailDialogOpen(true);
  }, []);

  const alertListAvailable=Boolean(alertListId&&allPriceLists.some(l=>l.id===alertListId));
  useEffect(()=>{
    if(!alertListId||!alertListAvailable)return;
    setModuleTab("lists");
    openListDetail(alertListId);
  },[alertListId,alertListAvailable,currentCompany?.id,openListDetail]);

  const renderUserName = useCallback(
    (userId: string | null) => {
      if (!userId) return "-";
      return profileNameByUserId.get(userId) ?? userId.slice(0, 8);
    },
    [profileNameByUserId],
  );

  const handleSaveBaseCost = useCallback(
    async (itemId: string, nextBaseCost: number) => {
      await updateBaseCostMutation.mutateAsync({ itemId, baseCost: nextBaseCost });
      if (isProductSetup) {
        navigate(`/stock?tab=current&itemId=${encodeURIComponent(itemId)}&newMovement=1&setup=1`);
      }
    },
    [isProductSetup, navigate, updateBaseCostMutation],
  );

  const toggleBaseColumnVisibility = useCallback(
    (columnId: keyof typeof DEFAULT_BASE_COLUMN_VISIBILITY, checked: boolean) => {
      setBaseColumnVisibility((current) => ({
        ...current,
        [columnId]: checked,
      }));
    },
    [],
  );

  const toggleDetailColumnVisibility = useCallback((columnId: string, checked: boolean) => {
    setDetailColumnVisibility((current) => ({
      ...current,
      [columnId]: checked,
    }));
  }, []);

  const renderPricingSummary = (values: {
    flete_pct: number | null;
    utilidad_pct: number | null;
    impuesto_pct: number | null;
  }) => (
    <div className="flex flex-wrap gap-1.5">
      <CategoryBadge>
        Flete {values.flete_pct ?? 0}%
      </CategoryBadge>
      <CategoryBadge>
        Recargo {values.utilidad_pct ?? 0}%
      </CategoryBadge>
      <CategoryBadge>
        IVA {values.impuesto_pct ?? 0}%
      </CategoryBadge>
    </div>
  );

  const metricsUnavailable = metricsQuery.isLoading || Boolean(metricsQuery.error);
  const listColumns: ColumnDef<PriceListSummary, unknown>[] = [
    { accessorKey: "name", header: "Lista de precios", cell: ({ row }) => <PrimaryCell title={row.original.name} metadata={row.original.description} /> },
    { id: "configuration", header: "Configuración", cell: ({ row }) => renderPricingSummary(row.original) },
    { accessorKey: "total_items_count", header: "Productos", cell: ({ row }) => metricsUnavailable ? "—" : row.original.total_items_count, meta: { className: "text-right", cellClassName: "text-right tabular-nums" } },
    { accessorKey: "pending_items_count", header: "Pendientes", cell: ({ row }) => metricsUnavailable ? "—" : row.original.pending_items_count, meta: { className: "text-right", cellClassName: "text-right tabular-nums" } },
    { accessorKey: "last_recalculated_at", header: "Último recálculo", cell: ({ row }) => <span className="text-muted-foreground">{formatDateTime(row.original.last_recalculated_at)}</span> },
    { accessorKey: "status", header: "Estado", cell: ({ row }) => <StatusBadge tone={metricsUnavailable ? "muted" : PRICE_LIST_STATUS_TONE[row.original.status]}>{metricsUnavailable ? "Sin verificar" : PRICE_LIST_STATUS_LABEL[row.original.status]}</StatusBadge> },
    { id: "actions", header: "Acciones", cell: ({ row }) => <RowActions><RowActionButton label="Ver lista" tone="view" data-ux-control="prices.list" onClick={() => openListDetail(row.original.id)}><Eye className="h-4 w-4" /></RowActionButton>{canEditPrices && <RowActionButton label="Revisar y recalcular pendientes" tone="edit" data-ux-control="prices.recalculate" disabled={recalculateMutation.isPending} onClick={() => setRecalculateTarget({ id: row.original.id, name: row.original.name, pending: metricsUnavailable ? null : row.original.pending_items_count })}><RefreshCcw className="h-4 w-4" /></RowActionButton>}</RowActions> },
  ];

  const clearQueryItem = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("itemId");
    setSearchParams(next, { replace: true });
  };

  return (
    <AppLayout>
      <PageContainer archetype="workspace">
        {!currentCompany ? (
          <CompanyAccessNotice description="Necesitas una empresa activa para gestionar precios base y listas." />
        ) : null}

        <PageHeader
          variant="workspace"
          eyebrow="Gestión comercial"
          className="[&>div]:max-md:items-stretch [&>div]:max-md:flex-col [&>div>div:first-child]:max-md:basis-auto"
          title="Precios"
          tabs={[
            { label: "Precios base", value: "base" },
            { label: "Listas", value: "lists" },
          ]}
          activeTab={moduleTab}
          onTabChange={setModuleTab}
          actions={(
            <div className="flex flex-wrap gap-2">
              <Button data-ux-control="prices.quick" type="button" variant="outline" onClick={() => setQuickDialogOpen(true)} disabled={allPriceLists.length === 0}>
                <Tags className="mr-2 h-4 w-4" /> Consulta rápida
              </Button>
              {moduleTab === "lists" && canEditPrices ? (
                <Button
                  onClick={() => {
                    setCreateForm(DEFAULT_PRICE_LIST_FORM);
                    setCreateDialogOpen(true);
                  }}
                >
                  <Plus className="mr-2 h-4 w-4" /> Nueva lista
                </Button>
              ) : null}
            </div>
          )}
        />

        <Tabs value={moduleTab} onValueChange={setModuleTab}>
          <TabsContent value="base" className="space-y-3 pt-1">
            {isProductSetup ? (
              <Card className="flex flex-col gap-3 border-primary/25 bg-primary/5 p-4 shadow-none sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium">Paso 1 de 2: asignar costo base</p>
                  <p className="text-sm text-muted-foreground">Al guardar el costo se abrirá automáticamente la carga de stock inicial.</p>
                </div>
                <InfoBadge>Alta guiada</InfoBadge>
              </Card>
            ) : null}
            <Collapsible open={baseColumnsOpen} onOpenChange={setBaseColumnsOpen}>
              <FilterToolbar className="grid grid-cols-2 md:grid-cols-[minmax(16rem,1fr)_minmax(9rem,.4fr)_auto_auto]">
                <div className="col-span-2 min-w-0 space-y-1 md:col-span-1">
                  <Label htmlFor="base-price-search">Buscar</Label>
                  <ClearableSearchInput id="base-price-search" placeholder="Nombre, SKU, marca o atributos" value={baseSearch} onValueChange={(value) => { setBaseSearch(value); setBasePage(1); }} />
                </div>
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="base-price-stock">Existencia</Label>
                  <Select value={stockFilter} onValueChange={(value) => { setStockFilter(value as "all" | "in_stock" | "no_stock"); setBasePage(1); }}>
                    <SelectTrigger id="base-price-stock"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todas</SelectItem>
                      <SelectItem value="in_stock">Con stock</SelectItem>
                      <SelectItem value="no_stock">Sin stock</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <CollapsibleTrigger asChild><Button className="self-end" variant="outline" type="button">Columnas</Button></CollapsibleTrigger>
                <Button className={`col-span-2 self-end md:col-span-1 ${!baseSearch && stockFilter === "all" ? "hidden md:inline-flex" : ""}`} variant="outline" type="button" disabled={!baseSearch && stockFilter === "all"} onClick={() => { setBaseSearch(""); setStockFilter("all"); setBasePage(1); }}>Limpiar filtros</Button>
              </FilterToolbar>
              <CollapsibleContent>
                <Card className="mt-3 space-y-3 p-4 shadow-none">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">Columnas visibles</h3>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setBaseColumnVisibility(DEFAULT_BASE_COLUMN_VISIBILITY)}
                    >
                      Restaurar
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {BASE_COLUMN_OPTIONS.map((column) => (
                      <label key={column.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={baseColumnVisibility[column.id] !== false}
                          onCheckedChange={(checked) => toggleBaseColumnVisibility(column.id, checked === true)}
                        />
                        <span>{column.label}</span>
                      </label>
                    ))}
                  </div>
                </Card>
              </CollapsibleContent>
            </Collapsible>
            <Card className="min-w-0 border-0 bg-transparent shadow-none md:border md:border-border/70 md:bg-card">
              <BasePricesTable
                canEdit={canEditPrices}
                rows={pagedBaseRows}
                hasFilters={Boolean(baseSearch || stockFilter !== "all")}
                isLoading={baseQuery.isLoading}
                errorMessage={baseQuery.error ? getErrorMessage(baseQuery.error) : undefined}
                onRetry={() => void baseQuery.refetch()}
                isSaving={updateBaseCostMutation.isPending}
                pageSize={basePageSize}
                columnVisibility={baseColumnVisibility}
                stockByItemId={stockByItemId}
                renderUserName={renderUserName}
                onSaveDraftValue={handleSaveBaseCost}
              />
            {!baseQuery.isLoading && !baseQuery.isError ? <DataTablePagination
              page={basePagination.page}
              totalPages={basePagination.totalPages}
              totalItems={basePagination.totalItems}
              rangeStart={basePagination.totalItems === 0 ? 0 : (basePagination.page - 1) * basePageSize + 1}
              rangeEnd={Math.min(basePagination.page * basePageSize, basePagination.totalItems)}
              pageSize={basePageSize}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              onPageChange={setBasePage}
              onPageSizeChange={(value) => setBasePageSize(value as (typeof PAGE_SIZE_OPTIONS)[number])}
              itemLabel="productos"
            /> : null}
            </Card>
          </TabsContent>

          <TabsContent value="lists" className="space-y-3 pt-1">
            {itemIdFromQuery ? (
              <Card className="flex flex-col gap-3 border-primary/20 bg-primary/5 p-4 text-sm shadow-none sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <InfoBadge>itemId activo</InfoBadge>
                    <span className="font-medium">Navegación desde Productos</span>
                  </div>
                  <p className="text-muted-foreground">
                    {highlightedList
                      ? `Se encontró la lista ${highlightedList.name} para revisar el producto destacado.`
                      : "No se encontró una lista configurada para el producto destacado, pero la pantalla sigue operativa."}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {highlightedList ? (
                    <Button data-ux-control="prices.list" type="button" onClick={() => openListDetail(highlightedList.id)}>
                      Ver lista sugerida
                    </Button>
                  ) : null}
                  <Button variant="ghost" size="sm" onClick={clearQueryItem}>
                    <X className="mr-2 h-4 w-4" /> Limpiar filtro
                  </Button>
                </div>
              </Card>
            ) : null}

            <p className="text-sm text-muted-foreground">Los precios por fórmula se actualizan al guardar costos o porcentajes; los precios personalizados se conservan. Revisá los pendientes si una lista necesita recuperación.</p>
            <FilterToolbar><div className="flex-1 min-w-0 space-y-1"><Label htmlFor="price-list-search">Buscar</Label><ClearableSearchInput id="price-list-search" placeholder="Nombre o descripción de lista" value={listSearch} onValueChange={setListSearch} /></div></FilterToolbar>
            <Card className="min-w-0 border-0 bg-transparent shadow-none md:border md:border-border/70 md:bg-card">
              <DataTable tableId="price-lists-directory" pattern="list" mobile={{primary:"name",labels:{configuration:"Configuración",total_items_count:"Productos",pending_items_count:"Pendientes",last_recalculated_at:"Último recálculo",status:"Estado"},wide:["configuration","last_recalculated_at"]}}
                columns={listColumns} data={priceLists} getRowId={(row) => row.id} isLoading={priceListsQuery.isLoading || metricsQuery.isLoading} errorMessage={priceListsQuery.isError || metricsQuery.isError ? "No se pudieron cargar las listas de precios" : undefined}
                onRetry={() => { void priceListsQuery.refetch(); void metricsQuery.refetch(); }} emptyMessage={listSearch ? "No encontramos listas con esa búsqueda." : "Todavía no hay listas de precios."} />
            </Card>
          </TabsContent>
        </Tabs>
      </PageContainer>

      <PriceListCreateDialog
        open={createDialogOpen && canEditPrices}
        form={createForm}
        isSaving={createListMutation.isPending}
        onOpenChange={setCreateDialogOpen}
        onFormChange={setCreateForm}
        onSubmit={() =>
          createListMutation.mutate(createForm, {
            onSuccess: () => {
              setCreateDialogOpen(false);
              setCreateForm(DEFAULT_PRICE_LIST_FORM);
            },
          })
        }
      />

      <ServerQuickPriceConsultation
        open={quickDialogOpen}
        priceLists={allPriceLists}
        selectedListId={quickListId}
        priceRoundingConfig={priceRoundingConfig}
        onOpenChange={setQuickDialogOpen}
        onSelectedListIdChange={setQuickListId}
      />

      <PriceListDetailDialog
        canEdit={canEditPrices}
        open={detailDialogOpen}
        selectedList={selectedList}
        selectedListHistory={selectedListHistory}
        allProducts={selectedListProducts}
        serverMarginSummary={marginSummary}
        isLoading={detailQuery.isLoading}
        metricsUnavailable={metricsUnavailable}
        errorMessage={detailQuery.error || metricsQuery.error ? getErrorMessage(detailQuery.error ?? metricsQuery.error) : undefined}
        onRetry={() => { void detailQuery.refetch(); void metricsQuery.refetch(); }}
        pagedProducts={pagedSelectedListProducts}
        detailSearch={detailSearch}
        detailTab={detailTab}
        detailPage={detailPagination.page}
        detailTotalItems={detailPagination.totalItems}
        detailTotalPages={detailPagination.totalPages}
        productColumnsOpen={detailColumnsOpen}
        productColumnVisibility={detailColumnVisibility}
        configDraft={configDraft}
        isRecalculating={recalculateMutation.isPending}
        isSavingConfig={updateListConfigMutation.isPending}
        isDeleting={deleteListMutation.isPending}
        stockByItemId={stockByItemId}
        priceRoundingConfig={priceRoundingConfig}
        renderUserName={renderUserName}
        renderPricingSummary={renderPricingSummary}
        onOpenChange={setDetailDialogOpen}
        onDetailTabChange={setDetailTab}
        onDetailSearchChange={(value) => {
          setDetailSearch(value);
          setDetailPage(1);
        }}
        onDetailPageChange={setDetailPage}
        onProductColumnsOpenChange={setDetailColumnsOpen}
        onProductColumnVisibilityChange={toggleDetailColumnVisibility}
        onResetProductColumns={() => setDetailColumnVisibility(DEFAULT_DETAIL_COLUMN_VISIBILITY)}
        onConfigDraftChange={setConfigDraft}
        onSaveConfig={() => {
          if (!canEditPrices || !selectedListId || !configDraft) return;
          updateListConfigMutation.mutate({ form: configDraft, priceListId: selectedListId });
        }}
        onRecalculate={() => {
          if (!canEditPrices || !selectedList) return;
          setRecalculateTarget({ id: selectedList.id, name: selectedList.name, pending: metricsUnavailable ? null : selectedList.pending_items_count });
        }}
        onUpdateProductOverride={async (itemId, values) => {
          if (!canEditPrices || !selectedListId) throw new Error("No tenés permiso para modificar esta lista");
          await updateProductOverrideMutation.mutateAsync({
            itemId,
            priceListId: selectedListId,
            enabled: values.enabled,
            price: values.price,
          });
        }}
        isSavingProductOverride={updateProductOverrideMutation.isPending}
        onDelete={() => setDeleteDialogOpen(true)}
      />

      <AlertDialog open={Boolean(recalculateTarget) && canEditPrices} onOpenChange={open => { if (!open) setRecalculateTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Recalcular lista de precios</AlertDialogTitle><AlertDialogDescription>{recalculateTarget ? `${recalculateTarget.name}: ${recalculateTarget.pending === null ? "no se pudo comprobar el número de pendientes" : recalculateTarget.pending === 0 ? "no hay pendientes registrados" : `${recalculateTarget.pending} ${recalculateTarget.pending === 1 ? "producto pendiente" : "productos pendientes"} según la última consulta`}. El servidor verificará las altas faltantes y recalculará solo los productos pendientes con la configuración guardada. Los precios personalizados se conservan.` : ""}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction disabled={recalculateMutation.isPending} onClick={() => { if (recalculateTarget && canEditPrices && !recalculateMutation.isPending) recalculateMutation.mutate(recalculateTarget.id); }}>Confirmar recálculo</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ConfirmDeleteDialog
        open={deleteDialogOpen && canEditPrices}
        onOpenChange={setDeleteDialogOpen}
        title="Eliminar lista de precios"
        description={
          selectedList
            ? `Se eliminara la lista "${selectedList.name}". Si ya fue usada en documentos, el sistema no permitira borrarla.`
            : "Se eliminara la lista seleccionada."
        }
        confirmLabel="Eliminar lista"
        isPending={deleteListMutation.isPending}
        onConfirm={() => {
          if (!canEditPrices || !selectedListId) return;
          deleteListMutation.mutate(selectedListId, {
            onSuccess: () => {
              setDeleteDialogOpen(false);
              setDetailDialogOpen(false);
              setSelectedListId(null);
            },
          });
        }}
      />
    </AppLayout>
  );
}
