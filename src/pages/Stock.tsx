import { useAuth } from "@/contexts/AuthContext";
import { isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { DataState } from "@/components/common/DataState";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowDownCircle, ArrowUpCircle, Loader2, Plus, Settings2, Sparkles } from "lucide-react";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { MetricCard, MetricGrid, StatusBadge } from "@/components/common/VisualSystem";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { fetchStockAiSummary, type StockAiSummaryResult } from "@/features/stock/aiAlerts";
import { StockRecordDialog } from "@/features/stock/components/StockRecordDialog";
import { StockCurrentTable } from "@/features/stock/components/StockCurrentTable";
import { StockMovementDialog } from "@/features/stock/components/StockMovementDialog";
import { StockMovementsTable } from "@/features/stock/components/StockMovementsTable";
import { useStockPage } from "@/features/stock/hooks/useStockPage";
import { buildStockInsights, countStockInsightTones, getStockInsightKindLabel } from "@/features/stock/insights";
import { groupStockAlerts } from "@/features/stock/alert-presentation";
import { formatStockQuantity } from "@/lib/stock-quantity";
import type { DemandProfile, Movement, MovementType, StockHealth, StockRow } from "@/features/stock/types";

const PAGE_SIZE_OPTIONS = [10, 50, 100, 200] as const;

function formatCoverage(value: number | null, unit: "m" | "d") {
  if (value === null || !Number.isFinite(value)) return "Sin consumo";
  if (value <= 0) return `0 ${unit}`;
  if (value < 0.1) return `<0,1 ${unit}`;
  return `${value.toLocaleString("es-AR", { maximumFractionDigits: 1 })} ${unit}`;
}

export default function StockPage() {
  const auth = useAuth();
  const canEditStock = auth.roles.includes("superadmin") || auth.roles.includes("admin") || auth.companyRoleCodes.includes("admin") || auth.companyPermissionCodes.includes("stock.edit");
  const preferences = tablePreferenceScope("stock", auth.currentCompany?.id, auth.user?.id);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const setupItemId = searchParams.get("setup") === "1" ? searchParams.get("itemId") : null;
  const linkedItemHandled = useRef<string | null>(null);
  const [tab, setTab] = useScopedTablePreference<string>(preferences, "tab", "summary", isOneOf(["summary", "current", "movements"] as const));
  const [stockDetail, setStockDetail] = useState<{ scope: string | null; itemId: string } | null>(null);
  const [movementDetail, setMovementDetail] = useState<{ scope: string | null; movement: Movement } | null>(null);
  const [alertsPage, setAlertsPage] = useState(1);
  const [stockPage, setStockPage] = useState(1);
  const [alertsPageSize, setAlertsPageSize] = useScopedTablePreference(preferences, "alerts-page-size", 10, isOneOf(PAGE_SIZE_OPTIONS));
  const [stockPageSize, setStockPageSize] = useScopedTablePreference(preferences, "stock-page-size", 10, isOneOf(PAGE_SIZE_OPTIONS));
  const [movementsPage, setMovementsPage] = useState(1);
  const [movementsPageSize, setMovementsPageSize] = useScopedTablePreference(preferences, "movements-page-size", 10, isOneOf(PAGE_SIZE_OPTIONS));
  const [healthFilter, setHealthFilter] = useScopedTablePreference<StockHealth | "ALL">(preferences, "health", "ALL", isOneOf(["ALL", "GREEN", "YELLOW", "RED", "GRAY"] as const));
  const [demandFilter, setDemandFilter] = useScopedTablePreference<DemandProfile | "ALL">(preferences, "demand", "ALL", isOneOf(["ALL", "LOW", "MEDIUM", "HIGH"] as const));
  const [aiSummary, setAiSummary] = useState<(StockAiSummaryResult & { signature: string }) | null>(null);
  const {
    currentCompany,
    dialogOpen,
    form,
    itemSearch,
    availableItems,
    stockByItemId,
    selectedItem,
    searchingItems,
    allStockRows,
    stockRows,
    loadingStock,
    filteredMovements,
    movementTotal,
    movementPage,
    stockError, retryStock, movementsError, retryMovements,
    loadingMovements,
    search,
    setSearch,
    movementSearch,
    setMovementSearch,
    isSaving,
    openCreateMovement,
    handleDialogOpenChange,
    handleFormChange,
    handleItemSearchChange,
    handleSelectedItemChange,
    submitMovement,
  } = useStockPage({ movementsEnabled: tab === "movements", movementsPage, movementsPageSize });

  const detailStock = stockDetail?.scope === preferences ? allStockRows.find(row => row.item_id === stockDetail.itemId) : undefined;
  const detailMovement = movementDetail?.scope === preferences ? movementDetail.movement : undefined;
  const closeDetails = () => { setStockDetail(null); setMovementDetail(null); };
  const startMovement = (row: StockRow) => {
    if (!canEditStock) return;
    closeDetails();
    openCreateMovement({ id: row.item_id, name: row.item_name, sku: row.item_sku, unit: row.item_unit, supplier: row.item_supplier, brand: row.item_brand, model: row.item_model, attributes: row.item_attributes, category: row.item_category });
  };
  const viewMovements = (row: StockRow) => {
    closeDetails(); setMovementSearch(row.item_sku); setMovementsPage(1); setTab("movements");
  };
  const viewStock = (movement: Movement) => {
    const row = allStockRows.find(item => item.item_id === movement.item_id);
    if (!row) return;
    setMovementDetail(null); setStockDetail({ scope: preferences, itemId: row.item_id });
  };

  const typeIcon = (type: MovementType) => {
    if (type === "IN") return <ArrowDownCircle className="h-4 w-4 text-green-500" />;
    if (type === "OUT") return <ArrowUpCircle className="h-4 w-4 text-red-500" />;
    return <Settings2 className="h-4 w-4 text-yellow-500" />;
  };

  const typeLabel: Record<MovementType, string> = {
    IN: "Entrada",
    OUT: "Salida",
    ADJUSTMENT: "Ajuste",
  };
  const healthLabel: Record<StockHealth, string> = {
    GREEN: "OK",
    YELLOW: "Atención",
    RED: "Crítico",
    GRAY: "Sin datos",
  };
  const insightBadgeTone = { RED: "danger", YELLOW: "warning", BLUE: "info", GRAY: "muted" } as const;
  const demandProfileLabel: Record<DemandProfile, string> = {
    LOW: "Rotación baja",
    MEDIUM: "Rotación media",
    HIGH: "Rotación alta",
  };

  const alerts = useMemo(() => buildStockInsights(allStockRows), [allStockRows]);
  const alertsSignature = useMemo(
    () => `${currentCompany?.id ?? "none"}:${alerts.map((alert) => `${alert.id}:${alert.priority}`).join("|")}`,
    [alerts, currentCompany?.id],
  );
  const aiSummaryMutation = useMutation({
    mutationFn: (variables: { alerts: typeof alerts; signature: string }) =>
      fetchStockAiSummary({
        companyName: currentCompany?.name ?? null,
        alerts: variables.alerts,
      }),
    onSuccess: (result, variables) => {
      setAiSummary(result ? { ...result, signature: variables.signature } : null);
    },
  });
  const currentAiSummary = aiSummary?.signature === alertsSignature ? aiSummary : null;
  const insightCounts = useMemo(() => countStockInsightTones(alerts), [alerts]);
  const alertsPagination = usePaginationSlice({
    items: alerts,
    page: alertsPage,
    pageSize: alertsPageSize,
  });
  const sortedStockRows = useMemo(() => {
    const priority: Record<StockHealth, number> = {
      RED: 0,
      YELLOW: 1,
      GRAY: 2,
      GREEN: 3,
    };

    return [...stockRows]
      .filter((row) => healthFilter === "ALL" || row.health === healthFilter)
      .filter((row) => demandFilter === "ALL" || row.demand_profile === demandFilter)
      .sort((left, right) => {
        const diff = priority[left.health] - priority[right.health];
        if (diff !== 0) return diff;
        return left.item_name.localeCompare(right.item_name);
      });
  }, [stockRows, healthFilter, demandFilter]);

  useEffect(() => {
    const itemId = searchParams.get("itemId");
    if (!itemId) {
      linkedItemHandled.current = null;
      return;
    }
    const navigationKey = `${currentCompany?.id ?? "no-company"}:${searchParams.toString()}`;
    if (linkedItemHandled.current === navigationKey) return;
    const item = allStockRows.find((row) => row.item_id === itemId);
    if (!item) return;

    linkedItemHandled.current = navigationKey;
    setTab(searchParams.get("tab") === "summary" ? "summary" : "current");
    setSearch(item.item_sku);
    if (canEditStock && searchParams.get("newMovement") === "1") {
      openCreateMovement({
        id: item.item_id,
        name: item.item_name,
        sku: item.item_sku,
        unit: item.item_unit,
        supplier: item.item_supplier,
        brand: item.item_brand,
        model: item.item_model,
        attributes: item.item_attributes,
        category: item.item_category,
      });
    }
  }, [allStockRows, currentCompany?.id, openCreateMovement, searchParams, setSearch, setTab, canEditStock]);
  const stockPagination = usePaginationSlice({
    items: sortedStockRows,
    page: stockPage,
    pageSize: stockPageSize,
  });
  const movementsPagination = {
    page: movementPage,
    totalPages: Math.max(1, Math.ceil(movementTotal / movementsPageSize)),
    rangeStart: movementTotal ? (movementPage - 1) * movementsPageSize + 1 : 0,
    rangeEnd: Math.min(movementPage * movementsPageSize, movementTotal),
  };

  return (
    <AppLayout>
      <PageContainer archetype="workspace" className="page-shell">
        {!currentCompany ? (
          <CompanyAccessNotice description="Necesitas una empresa activa para ver existencias y registrar movimientos de stock." />
        ) : null}
        <PageHeader
          eyebrow="Inventario"
          className="[&>div]:max-md:items-stretch [&>div]:max-md:flex-col [&>div>div:first-child]:max-md:basis-auto"
          title="Stock"
          tabs={[
            { label: "Resumen", value: "summary" },
            { label: "Stock", value: "current" },
            { label: "Movimientos", value: "movements" },
          ]}
          activeTab={tab}
          onTabChange={setTab}
          variant="workspace"
          actions={canEditStock ? (
            <Button data-ux-control="stock.new" onClick={() => openCreateMovement()}>
              <Plus className="mr-2 h-4 w-4" /> Nuevo movimiento
            </Button>
          ) : null}
        />
        {setupItemId ? (
          <Card className="flex flex-col gap-3 border-primary/25 bg-primary/5 p-4 shadow-none sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium">Paso 2 de 2: cargar stock inicial</p>
              <p className="text-sm text-muted-foreground">Guardá el movimiento y después finalizá el alta del producto.</p>
            </div>
            <Button type="button" variant="outline" onClick={() => navigate("/items")}>
              Finalizar alta
            </Button>
          </Card>
        ) : null}

        <Tabs value={tab} onValueChange={setTab}>
          <TabsContent value="summary" className="space-y-3 pt-1">
            {stockError ? <DataState variant="error" title="No se pudo cargar el stock" actionLabel="Reintentar" onAction={() => void retryStock()} /> : loadingStock ? <DataState variant="loading" title="Cargando resumen" /> : <>
            <MetricGrid columns={3}>
              <MetricCard
                label="Riesgo crítico"
                value={insightCounts.RED}
                format="plain"
                tone="danger"
              />
              <MetricCard
                label="Atención"
                value={insightCounts.YELLOW}
                format="plain"
                tone="warning"
              />
              <MetricCard
                label="Oportunidades"
                value={insightCounts.BLUE}
                format="plain"
                tone="success"
              />
            </MetricGrid>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  {currentAiSummary?.summary ??
                    "Alertas calculadas con salidas reales, cobertura, sobrestock y stock inmovilizado."}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span>Fuente: reglas operativas</span>
                  {currentAiSummary?.model ? <span>Resumen IA: {currentAiSummary.model}</span> : null}
                  {aiSummaryMutation.isError ? (
                    <span className="text-destructive">
                      {aiSummaryMutation.error instanceof Error
                        ? aiSummaryMutation.error.message
                        : "No se pudo generar el resumen con IA."}
                    </span>
                  ) : null}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={alerts.length === 0 || aiSummaryMutation.isPending}
                onClick={() => aiSummaryMutation.mutate({ alerts, signature: alertsSignature })}
              >
                {aiSummaryMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="mr-2 h-4 w-4" />
                )}
                {currentAiSummary ? "Actualizar resumen IA" : "Resumir con IA"}
              </Button>
            </div>
            {alerts.length > 0 ? (
              <Card className="shadow-none">
                <CardHeader className="border-b border-border/70 px-3 py-3">
                  <CardTitle className="text-base">Alertas operativas</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="divide-y">
                    {groupStockAlerts(alertsPagination.pagedItems, stockRows).map(group => (
                      <section key={group.kind} className="min-w-0 overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/30 px-3 py-2">
                          <StatusBadge tone={insightBadgeTone[group.tone]}>{getStockInsightKindLabel(group.kind)} · {group.products.length}</StatusBadge>
                          <span className="text-xs text-muted-foreground">{group.action}</span>
                        </div>
                        <ul className="divide-y divide-border/50">
                          {group.products.map(product => <li key={product.id} className="px-3 py-2 text-sm">
                            <p className="break-words font-semibold">{product.name}{product.detail ? <span className="font-normal"> · {product.detail}</span> : null}</p>
                            {product.sku ? <p className="text-xs text-muted-foreground">{product.sku}</p> : null}
                          </li>)}
                        </ul>
                      </section>
                    ))}
                  </div>
                  <div>
                    <DataTablePagination
                      page={alertsPagination.page}
                      totalPages={alertsPagination.totalPages}
                      totalItems={alerts.length}
                      rangeStart={alertsPagination.rangeStart}
                      rangeEnd={alertsPagination.rangeEnd}
                      pageSize={alertsPageSize}
                      pageSizeOptions={PAGE_SIZE_OPTIONS}
                      onPageChange={setAlertsPage}
                      onPageSizeChange={(value) => {
                        setAlertsPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number]);
                        setAlertsPage(1);
                      }}
                      itemLabel="alertas"
                    />
                  </div>
                </CardContent>
              </Card>
            ) : <DataState variant="empty" title="No hay alertas operativas" description="Las existencias no presentan alertas según las reglas actuales." />}
            </>}
          </TabsContent>

          <TabsContent value="current" className="space-y-3 pt-1">
            <FilterToolbar className="grid grid-cols-2 md:grid-cols-[minmax(16rem,1fr)_minmax(9rem,0.45fr)_minmax(9rem,0.45fr)_auto] md:items-end">
              <div className="col-span-2 min-w-0 space-y-1 md:col-span-1">
                <Label htmlFor="stock-search">Buscar</Label>
                <ClearableSearchInput id="stock-search" name="stock-search" aria-label="Buscar ítem en stock" placeholder="Nombre, SKU, marca o atributos" value={search} onValueChange={(value) => { setSearch(value); setStockPage(1); }} />
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="stock-health">Estado</Label>
                <Select value={healthFilter} onValueChange={(v) => { setHealthFilter(v as StockHealth | "ALL"); setStockPage(1); }}>
                  <SelectTrigger id="stock-health"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todos</SelectItem>
                    <SelectItem value="RED">Crítico</SelectItem>
                    <SelectItem value="YELLOW">Atención</SelectItem>
                    <SelectItem value="GREEN">OK</SelectItem>
                    <SelectItem value="GRAY">Sin datos</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="stock-demand">Demanda</Label>
                <Select value={demandFilter} onValueChange={(v) => { setDemandFilter(v as DemandProfile | "ALL"); setStockPage(1); }}>
                  <SelectTrigger id="stock-demand"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todas</SelectItem>
                    <SelectItem value="HIGH">Alta rotación</SelectItem>
                    <SelectItem value="MEDIUM">Rotación media</SelectItem>
                    <SelectItem value="LOW">Baja rotación</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button className={`col-span-2 md:col-span-1 ${!search && healthFilter === "ALL" && demandFilter === "ALL" ? "hidden md:inline-flex" : ""}`} type="button" variant="outline" disabled={!search && healthFilter === "ALL" && demandFilter === "ALL"} onClick={() => { setSearch(""); setHealthFilter("ALL"); setDemandFilter("ALL"); setStockPage(1); }}>Limpiar filtros</Button>
            </FilterToolbar>
            <Card className="min-w-0 border-0 bg-transparent shadow-none md:border md:border-border/70 md:bg-card">
              <StockCurrentTable
                onView={row => { setMovementDetail(null); setStockDetail({ scope: preferences, itemId: row.item_id }); }}
                onCreateMovement={canEditStock ? startMovement : undefined}
                errorMessage={stockError ? "No se pudo cargar el stock" : undefined}
                onRetry={() => void retryStock()}
                hasFilters={Boolean(search || healthFilter !== "ALL" || demandFilter !== "ALL")}
                rows={stockPagination.pagedItems}
                isLoading={loadingStock}
                pageSize={stockPageSize}
                formatCoverage={formatCoverage}
                formatQuantity={formatStockQuantity}
                healthLabel={healthLabel}
                demandProfileLabel={demandProfileLabel}
              />

            {!stockError && !loadingStock ? <DataTablePagination
              page={stockPagination.page}
              totalPages={stockPagination.totalPages}
              totalItems={sortedStockRows.length}
              rangeStart={stockPagination.rangeStart}
              rangeEnd={stockPagination.rangeEnd}
              pageSize={stockPageSize}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              onPageChange={setStockPage}
              onPageSizeChange={(value) => {
                setStockPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number]);
                setStockPage(1);
              }}
              itemLabel="productos"
            /> : null}
        </Card>
          </TabsContent>

          <TabsContent value="movements" className="space-y-3 pt-1">
            <FilterToolbar>
              <div className="min-w-0 flex-1 space-y-1">
                <Label htmlFor="movement-search">Buscar</Label>
                <ClearableSearchInput id="movement-search" aria-label="Buscar movimiento" placeholder="Producto, SKU o referencia" value={movementSearch} onValueChange={(value) => { setMovementSearch(value); setMovementsPage(1); }} />
              </div>
            </FilterToolbar>
            <Card className="min-w-0 border-0 bg-transparent shadow-none md:border md:border-border/70 md:bg-card">
                            <StockMovementsTable
                onView={movement => { setStockDetail(null); setMovementDetail({ scope: preferences, movement }); }}
                errorMessage={movementsError ? "No se pudieron cargar los movimientos" : undefined}
                onRetry={() => void retryMovements()}
                hasFilters={Boolean(movementSearch)}
                movements={filteredMovements}
                isLoading={loadingMovements}
                pageSize={movementsPageSize}
                formatQuantity={formatStockQuantity}
                typeIcon={typeIcon}
                typeLabel={typeLabel}
              />

            {!movementsError && !loadingMovements ? <DataTablePagination
              page={movementsPagination.page}
              totalPages={movementsPagination.totalPages}
              totalItems={movementTotal}
              rangeStart={movementsPagination.rangeStart}
              rangeEnd={movementsPagination.rangeEnd}
              pageSize={movementsPageSize}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              onPageChange={setMovementsPage}
              onPageSizeChange={(value) => {
                setMovementsPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number]);
                setMovementsPage(1);
              }}
              itemLabel="movimientos"
            /> : null}
        </Card>
          </TabsContent>
        </Tabs>
      </PageContainer>

      {(detailStock || detailMovement) && <StockRecordDialog stock={detailStock} movement={detailMovement} onClose={closeDetails}
        onCreateMovement={detailStock && canEditStock ? () => startMovement(detailStock) : undefined}
        onViewMovements={detailStock ? () => viewMovements(detailStock) : undefined}
        onViewStock={detailMovement && allStockRows.some(row => row.item_id === detailMovement.item_id) ? () => viewStock(detailMovement) : undefined} />}
      <StockMovementDialog
        open={dialogOpen && canEditStock}
        form={form}
        itemSearch={itemSearch}
        availableItems={availableItems}
        stockByItemId={stockByItemId}
        selectedItem={selectedItem}
        searchingItems={searchingItems}
        isSaving={isSaving}
        onOpenChange={handleDialogOpenChange}
        onSubmit={submitMovement}
        onFormChange={handleFormChange}
        onItemSearchChange={handleItemSearchChange}
        onSelectedItemChange={handleSelectedItemChange}
      />
    </AppLayout>
  );
}
