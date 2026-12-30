import { StatusBadge } from "@/components/common/VisualSystem";
import { isLowCatalogStock } from "@/lib/stock-existence";
import { useAuth } from "@/contexts/AuthContext";
import { getNavigationRisk } from "@/hooks/use-navigation-risk";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useToast } from "@/hooks/use-toast";
import { isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowDownCircle, ArrowUpCircle, Plus, Settings2 } from "lucide-react";
import { FilterToolbar, PageContainer, PageHeader, PageTabs } from "@/components/ui/page";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { fetchStockAiSummary, type StockAiSummaryResult } from "@/features/stock/aiAlerts";
import { StockCostLotsDialog } from "@/features/stock/components/StockCostLotsDialog";
import { StockPurchaseValuation } from "@/features/stock/components/StockPurchaseValuation";
import { StockRecordDialog } from "@/features/stock/components/StockRecordDialog";
import { StockCurrentTable } from "@/features/stock/components/StockCurrentTable";
import { StockMovementDialog } from "@/features/stock/components/StockMovementDialog";
import { StockMovementsTable } from "@/features/stock/components/StockMovementsTable";
import { useStockPage } from "@/features/stock/hooks/useStockPage";
import { buildStockInsights } from "@/features/stock/insights";
import { buildStockSummary } from "@/features/stock/summary";
import { StockSummaryWorkspace } from "@/features/stock/components/StockSummaryWorkspace";
import { PhysicalInventoryWorkspace } from "@/features/stock/physical-inventory/PhysicalInventoryWorkspace";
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
  const canViewCostLots = Boolean(auth.currentCompany && (auth.roles.includes("superadmin") || auth.roles.includes("admin") || auth.companyPermissionCodes.includes("stock.view")));
  const canViewInventory = Boolean(auth.currentCompany && auth.user?.id && (auth.roles.includes("superadmin") || auth.roles.includes("admin") || auth.companyRoleCodes.includes("admin") || auth.companyPermissionCodes.includes("stock.view")));
  const canRegisterMovement = canEditStock && canViewInventory;
  const preferences = tablePreferenceScope("stock", auth.currentCompany?.id, auth.user?.id);
  const [searchParams,setSearchParams] = useSearchParams();
  const alertFilter=searchParams.get("alert");
  const navigate = useNavigate();
  const setupItemId = searchParams.get("setup") === "1" ? searchParams.get("itemId") : null;
  const linkedItemHandled = useRef<string | null>(null);
  const [tab, setTab] = useScopedTablePreference<string>(preferences, "tab", "summary", isOneOf(["summary", "current", "movements", "physical"] as const));
  const { toast } = useToast();
  const [pendingTab, setPendingTab] = useState<string | null>(null);
  const onWorkspaceTab = (value: string) => {
    if (tab === "physical" && value !== tab) {
      const risk = getNavigationRisk();
      if (risk === "busy") { toast({ title: "Hay una operación en curso", description: "Esperá a que termine el conteo.", variant: "destructive" }); return; }
      if (risk === "dirty") { setPendingTab(value); return; }
    }
    setTab(value);
    if (value !== "physical") return;
    // A previous stock item, alert or setup deep link must not reopen movement
    // or switch tabs on F5 after the operator explicitly enters physical count.
    const next = new URLSearchParams(searchParams);
    for (const key of ["itemId", "newMovement", "setup", "tab", "alert"]) next.delete(key);
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
  };
  const [costLotDetail, setCostLotDetail] = useState<{ scope: string | null; itemId: string } | null>(null);
  useEffect(() => { setCostLotDetail(null); }, [preferences]);
  const [stockDetail, setStockDetail] = useState<{ scope: string | null; itemId: string } | null>(null);
  const [movementDetail, setMovementDetail] = useState<{ scope: string | null; movement: Movement } | null>(null);
  const [movementSource, setMovementSource] = useState<{ scope: string | null; sku: string; name: string; fromSummary: boolean } | null>(null);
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
    form, cleanForm,
    itemSearch,
    availableItems,
    stockByItemId,
    selectedItem,
    searchingItems, itemSearchError, retryItemSearch,
    allStockRows,
    stockRows,
    loadingStock,
    refreshingStock,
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
    submitMovement, pendingMovement, attemptStorageError, retryPendingMovement, verifyPendingMovement,
  } = useStockPage({ movementsEnabled: tab === "movements", movementsPage, movementsPageSize, canRegisterMovement, canVerifyMovement:canViewInventory });

  const detailStock = !stockError && stockDetail?.scope === preferences ? allStockRows.find(row => row.item_id === stockDetail.itemId) : undefined;
  const costItem = canViewCostLots && !stockError && costLotDetail?.scope === preferences ? allStockRows.find(row => row.item_id === costLotDetail.itemId) : undefined;
  const detailMovement = movementDetail?.scope === preferences ? movementDetail.movement : undefined;
  const closeDetails = () => { setStockDetail(null); setMovementDetail(null); setCostLotDetail(null); };
  const startMovement = (row: StockRow) => {
    if (!canRegisterMovement) return;
    closeDetails();
    openCreateMovement({ id: row.item_id, name: row.item_name, sku: row.item_sku, unit: row.item_unit, supplier: row.item_supplier, brand: row.item_brand, model: row.item_model, attributes: row.item_attributes, characteristics_v2:row.item_characteristics_v2, category: row.item_category });
  };
  const viewMovements = (row: StockRow) => {
    if (!row.item_sku) return;
    closeDetails();
    setMovementSource({ scope: preferences, sku: row.item_sku, name: row.item_name, fromSummary: tab === "summary" });
    setMovementSearch(row.item_sku); setMovementsPage(1); setTab("movements");
  };
  const activeMovementSource = movementSource?.scope === preferences && movementSearch === movementSource.sku ? movementSource : null;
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
  const demandProfileLabel: Record<DemandProfile, string> = {
    LOW: "Rotación baja",
    MEDIUM: "Rotación media",
    HIGH: "Rotación alta",
  };

  const alerts = useMemo(() => buildStockInsights(allStockRows), [allStockRows]);
  const summary = useMemo(() => buildStockSummary(allStockRows, alerts), [allStockRows, alerts]);
  const alertsSignature = useMemo(
    () => JSON.stringify([currentCompany?.id ?? null, alerts.map(alert => [alert.id, alert.priority, alert.detail])]),
    [alerts, currentCompany?.id],
  );
  const summarySignatureRef = useRef(alertsSignature);
  summarySignatureRef.current = alertsSignature;
  const aiSummaryMutation = useMutation({
    mutationFn: (variables: { alerts: typeof alerts; signature: string }) =>
      fetchStockAiSummary({
        companyName: currentCompany?.name ?? null,
        alerts: variables.alerts,
      }),
    onSuccess: (result, variables) => {
      if (summarySignatureRef.current === variables.signature) setAiSummary(result ? { ...result, signature: variables.signature } : null);
    },
  });
  const currentAiSummary = aiSummary?.signature === alertsSignature ? aiSummary : null;
  const sortedStockRows = useMemo(() => {
    const priority: Record<StockHealth, number> = {
      RED: 0,
      YELLOW: 1,
      GRAY: 2,
      GREEN: 3,
    };

    return [...stockRows]
      .filter(row=>alertFilter==="negative"?row.total<0:alertFilter==="low"?isLowCatalogStock(row.total,row.demand_profile):true)
      .filter((row) => healthFilter === "ALL" || row.health === healthFilter)
      .filter((row) => demandFilter === "ALL" || row.demand_profile === demandFilter)
      .sort((left, right) => {
        const diff = priority[left.health] - priority[right.health];
        if (diff !== 0) return diff;
        return left.item_name.localeCompare(right.item_name);
      });
  }, [stockRows, healthFilter, demandFilter, alertFilter]);

  useEffect(() => {
    const itemId = searchParams.get("itemId");
    if (!itemId && (alertFilter==="negative"||alertFilter==="low")) {
      const navigationKey=`${currentCompany?.id}:${searchParams.toString()}`;
      if(linkedItemHandled.current!==navigationKey){ linkedItemHandled.current=navigationKey;setTab("current");setSearch("");setHealthFilter("ALL");setDemandFilter("ALL");setStockPage(1); }
      return;
    }
    if(!itemId){linkedItemHandled.current=null;return;}
    const navigationKey = `${currentCompany?.id ?? "no-company"}:${searchParams.toString()}`;
    if (linkedItemHandled.current === navigationKey) return;
    const item = allStockRows.find((row) => row.item_id === itemId);
    if (!item) return;

    linkedItemHandled.current = navigationKey;
    setTab(searchParams.get("tab") === "summary" ? "summary" : "current");
    setSearch(item.item_sku);
    setHealthFilter("ALL"); setDemandFilter("ALL");setStockPage(1);
    if (canRegisterMovement && searchParams.get("newMovement") === "1") {
      openCreateMovement({
        id: item.item_id,
        name: item.item_name,
        sku: item.item_sku,
        unit: item.item_unit,
        supplier: item.item_supplier,
        brand: item.item_brand,
        model: item.item_model,
        attributes: item.item_attributes,
        characteristics_v2: item.item_characteristics_v2,
        category: item.item_category,
      });
    }
  }, [allStockRows, currentCompany?.id, openCreateMovement, searchParams, setSearch, setTab, canRegisterMovement, alertFilter, setHealthFilter, setDemandFilter]);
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
          className="max-md:pb-1 [&>div>div:first-child]:max-md:basis-28"
          title="Stock"
          divider={false}
          variant="workspace"
          actions={(canRegisterMovement || ((pendingMovement||attemptStorageError)&&canViewInventory)) && tab !== "physical" ? (
            <Button data-ux-control="stock.new" className="max-sm:px-3 max-sm:text-xs" onClick={() => openCreateMovement()}>
              <Plus className="mr-2 h-4 w-4" /> {pendingMovement||attemptStorageError?"Resolver movimiento pendiente":"Nuevo movimiento"}
            </Button>
          ) : null}
        />
        <PageTabs tabs={[{ label: "Resumen", value: "summary" }, { label: "Stock", value: "current" }, { label: "Movimientos", value: "movements" }, ...(canViewInventory ? [{ label: "Inventario físico", value: "physical" }] : [])]}
          value={tab} onValueChange={onWorkspaceTab} className={`border-b border-border max-sm:[&_[role=tablist]]:grid max-sm:[&_[role=tablist]]:w-full max-sm:[&_[role=tab]]:min-w-0 max-sm:[&_[role=tab]]:px-1 ${canViewInventory ? "max-sm:[&_[role=tablist]]:grid-cols-2" : "max-sm:[&_[role=tablist]]:grid-cols-3"}`} />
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

        <Tabs value={tab} onValueChange={onWorkspaceTab}>
          <TabsContent value="summary" forceMount className="space-y-3 pt-1">
            {currentCompany&&tab==="summary"&&canViewCostLots&&<StockPurchaseValuation companyId={currentCompany.id}/> }
            {currentCompany ? <StockSummaryWorkspace
              key={preferences ?? currentCompany.id}
              summary={summary} loading={loadingStock} refreshing={refreshingStock} error={stockError}
              onRefresh={() => void retryStock()}
              onViewAllStock={() => { setSearch(""); setHealthFilter("ALL"); setDemandFilter("ALL"); setStockPage(1); setTab("current"); }}
              onView={row => { setMovementDetail(null); setStockDetail({ scope: preferences, itemId: row.item_id }); }}
              onViewMovements={viewMovements}
              pageSize={alertsPageSize} pageSizeOptions={PAGE_SIZE_OPTIONS}
              onPageSizeChange={value => setAlertsPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number])}
              aiSummary={currentAiSummary}
              aiPending={aiSummaryMutation.isPending && aiSummaryMutation.variables?.signature === alertsSignature}
              aiError={aiSummaryMutation.isError && aiSummaryMutation.variables?.signature === alertsSignature
                ? aiSummaryMutation.error instanceof Error ? aiSummaryMutation.error.message : "No se pudo generar el resumen con IA."
                : undefined}
              onAiSummary={() => aiSummaryMutation.mutate({ alerts, signature: alertsSignature })}
            /> : null}
          </TabsContent>

          <TabsContent value="current" className="space-y-3 pt-1">
            {(alertFilter==="negative"||alertFilter==="low")&&<div className="flex flex-wrap items-center gap-2"><StatusBadge tone={alertFilter==="negative"?"danger":"warning"}>{alertFilter==="negative"?"Existencias negativas":"Stock bajo"}</StatusBadge><Button variant="ghost" size="sm" onClick={()=>setSearchParams(old=>{const next=new URLSearchParams(old);next.delete("alert");return next;},{replace:true})}>Quitar filtro de alerta</Button></div>}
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
                onCreateMovement={canRegisterMovement ? startMovement : undefined}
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
                <ClearableSearchInput id="movement-search" aria-label="Buscar movimiento" placeholder="Producto, SKU o referencia" value={movementSearch} onValueChange={(value) => { setMovementSource(null); setMovementSearch(value); setMovementsPage(1); }} />
              </div>
            </FilterToolbar>
            {activeMovementSource ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3">
              <div className="min-w-0"><p className="break-words text-sm font-medium">Movimientos · búsqueda por SKU {activeMovementSource.sku}</p><p className="text-xs text-muted-foreground">{activeMovementSource.name}. La búsqueda puede incluir otras coincidencias de texto.</p></div>
              {activeMovementSource.fromSummary ? <Button type="button" variant="outline" size="sm" onClick={() => setTab("summary")}>Volver al resumen</Button> : null}
            </div> : null}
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
          <TabsContent value="physical" className="space-y-3 pt-1">
            {currentCompany && auth.user?.id && canViewInventory ? <PhysicalInventoryWorkspace key={`${currentCompany.id}:${auth.user.id}`} companyId={currentCompany.id}
              userId={auth.user.id} canEdit={canEditStock} catalog={allStockRows} catalogLoading={loadingStock || refreshingStock}
              catalogError={stockError} retryCatalog={() => void retryStock()} /> : <CompanyAccessNotice description="No tenés permiso para consultar inventarios físicos." />}
          </TabsContent>
        </Tabs>
      </PageContainer>

      {!costItem && (detailStock || detailMovement) && <StockRecordDialog stock={detailStock} movement={detailMovement} attention={detailStock && tab === "summary" ? summary.entries.find(entry => entry.row.item_id === detailStock.item_id) : undefined} onClose={closeDetails}
        onViewCostLots={detailStock && canViewCostLots ? () => setCostLotDetail({ scope: preferences, itemId: detailStock.item_id }) : undefined}
        onCreateMovement={detailStock && canRegisterMovement ? () => startMovement(detailStock) : undefined}
        onViewMovements={detailStock?.item_sku ? () => viewMovements(detailStock) : undefined}
        onViewStock={detailMovement && allStockRows.some(row => row.item_id === detailMovement.item_id) ? () => viewStock(detailMovement) : undefined} />}
      {costItem && currentCompany ? <StockCostLotsDialog key={`${currentCompany.id}:${costItem.item_id}`} companyId={currentCompany.id} item={costItem} canCorrectCosts={canEditStock&&canViewCostLots} actorId={auth.user?.id} canReadPurchaseSources={auth.roles.includes("superadmin")||auth.roles.includes("admin")||auth.companyPermissionCodes.includes("suppliers.view")} onClose={() => setCostLotDetail(null)} /> : null}
      <UnsavedChangesDialog open={pendingTab !== null} onOpenChange={open => { if (!open) setPendingTab(null); }}
        description="No se guardaron los cambios locales del inventario. Si cambiás de sección, se perderán."
        onDiscard={() => { if (pendingTab && getNavigationRisk() !== "busy") setTab(pendingTab); setPendingTab(null); }} />
      <StockMovementDialog
        open={dialogOpen && (canRegisterMovement||((pendingMovement||attemptStorageError)&&canViewInventory))}
        form={form} cleanForm={cleanForm}
        itemSearch={itemSearch}
        availableItems={availableItems}
        stockByItemId={stockByItemId}
        selectedItem={selectedItem}
        searchingItems={searchingItems} searchError={itemSearchError} onRetrySearch={()=>void retryItemSearch()}
        isSaving={isSaving}
        onOpenChange={handleDialogOpenChange}
        onSubmit={submitMovement}
        pendingMovement={pendingMovement} attemptStorageError={attemptStorageError}
        onVerifyPending={verifyPendingMovement} onRetryPending={canRegisterMovement?retryPendingMovement:undefined}
        onFormChange={handleFormChange}
        onItemSearchChange={handleItemSearchChange}
        onSelectedItemChange={handleSelectedItemChange}
      />
    </AppLayout>
  );
}
