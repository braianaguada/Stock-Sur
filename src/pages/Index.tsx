import { useEffect, useMemo, useRef } from "react";
import { AlertTriangle, ArrowRight, Banknote, Boxes, BrainCircuit, FileText, RefreshCw, Sparkles } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { MetricCard, MetricGrid, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { dashboardPeriod, periodError as validatePeriod, buildPeriodViews, periodPayments, hasVerifiedMetrics, legacyPeriodSummary } from "@/features/index/dashboard-period";
import { Card, CardContent } from "@/components/ui/card";
import { PageContainer, PageHeader } from "@/components/ui/page";
import { useAuth } from "@/contexts/AuthContext";
import { getEffectiveIdentityKey } from "@/contexts/auth-query-lifecycle";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { DashboardHero } from "@/features/index/components/DashboardHero";
import { DashboardHighlights } from "@/features/index/components/DashboardHighlights";
import { AnalysisSummary } from "@/features/index/components/AnalysisSummary";
import { AnalysisCash } from "@/features/index/components/AnalysisCash";
import { AnalysisProducts, type ProductSelection } from "@/features/index/components/AnalysisProducts";
import { equivalentPeriod, intLabel, moneyOrUnknown, periodLabel, presets, readPreset, readRange, sumBucketField, type AnalysisSection } from "@/features/index/analysis-model";
import type { RankOptions } from "@/features/index/hooks/useDashboardAnalysis";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DashboardLoading } from "@/features/index/components/DashboardLoading";
import { OperationalAttention } from "@/features/index/components/OperationalAttention";
import { usableDashboardActions, type DashboardInsights } from "@/features/index/dashboard-insights";
import { useDashboardAiSummary } from "@/features/index/hooks/useDashboardAiSummary";
import { Link, useSearchParams } from "react-router-dom";
import { formatBusinessDate } from "@/lib/formatters";
import { useStockPurchaseValuation } from "@/features/stock/hooks/useStockPurchaseValuation";
import { useDashboardStats } from "@/features/index/hooks/useDashboardStats";

const updatedAt = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function DashboardAiInsight({ companyName, dashboard }: { companyName: string; dashboard: DashboardInsights }) {
  const summary = useDashboardAiSummary();

  return (
    <Card className="border-border/70 shadow-none" aria-labelledby="dashboard-ai-title">
      <CardContent className="flex flex-col gap-3 p-3 sm:p-4 lg:flex-row lg:items-center">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"><BrainCircuit className="h-5 w-5" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <h2 id="dashboard-ai-title" className="font-semibold">Resumen automático</h2>
            <p className="mt-1 text-sm leading-5 text-muted-foreground">{summary.data?.summary ?? "Generá una lectura local de los pendientes visibles."}</p>
            <p className="mt-1 text-xs text-muted-foreground">Datos actuales. No se envía información a un servicio de IA externo.</p>
          </div>
        </div>
        <Button type="button" variant="outline" className="w-full shrink-0 justify-center sm:w-auto lg:ml-auto lg:self-center" disabled={summary.isPending} onClick={() => summary.mutate({ companyName, dashboard })}>
          {summary.isPending ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
          {summary.data ? "Actualizar resumen" : "Generar resumen"}
        </Button>
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { settings } = useCompanyBrand();
  const { currentCompany, companyPermissionCodes = [], roles = [], user, actorUser, impersonationMeta, switchingCompany, loading: authLoading } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "analysis" ? "analysis" : "operations";
  const rawSection = params.get("section");
  const section: AnalysisSection = rawSection === "products" || rawSection === "cash" ? rawSection : "summary";
  const periodPreset = readPreset(params.get("period"));
  const today = dashboardPeriod("day", "", "");
  const period = useMemo(() => readRange(params), [params]);
  const selectedPeriod = view === "operations" ? today : period;
  const validationError = validatePeriod(selectedPeriod.from, selectedPeriod.to);
  const compareEnabled = view === "analysis" && params.get("compare") !== "off";
  const compare = compareEnabled && !validationError ? equivalentPeriod(period, periodPreset) : undefined;
  const comparisonPeriod = compare ? { ...compare, granularity: "day" as const } : undefined;
  const globalAccess = roles.includes("admin") || roles.includes("superadmin");
  const permission = (code: string) => globalAccess || companyPermissionCodes.includes(code);
  const identity = getEffectiveIdentityKey({ actorUserId: actorUser?.id ?? null, effectiveUserId: user?.id ?? null, impersonationId: impersonationMeta?.impersonationId ?? null });
  const scope = `${identity}:${[...roles].sort().join(",")}:${[...companyPermissionCodes].sort().join(",")}`;
  const companyId = currentCompany?.id && !switchingCompany && !authLoading ? currentCompany.id : undefined;
  const inventoryCost=useStockPurchaseValuation(companyId??"",view==="operations"&&permission("stock.view"),scope);
  const context = `${companyId ?? ""}:${scope}`;
  const previousContext = useRef<string | null>(companyId ? context : null);
  const contextChanged = Boolean(companyId && previousContext.current && previousContext.current !== context);
  const update = (patch: Record<string, string | null>) => {
    setParams(old => {
      const next = new URLSearchParams(old);
      for (const [key, value] of Object.entries(patch)) { if (value === null) next.delete(key); else next.set(key, value); }
      return next;
    });
  };
  useEffect(() => {
    if (!companyId || previousContext.current === context) return;
    const hadContext = previousContext.current !== null;
    previousContext.current = context;
    if (!hadContext) return;
    setParams(old => {
      const next = new URLSearchParams(old);
      for (const key of ["item", "itemUnit", "docPage", "rank", "unit", "category", "rankPage"]) next.delete(key);
      return next;
    }, { replace: true });
  }, [companyId, context, setParams]);
  const setSection = (next: AnalysisSection) => update({ view: "analysis", section: next, item: null, itemUnit: null, docPage: null });
  const rankingUnit = contextChanged ? null : params.get("unit")?.slice(0, 80) || null;
  const rankOptions: RankOptions = {
    rank: params.get("rank") === "quantity" && rankingUnit && rankingUnit !== "Sin unidad" ? "quantity" : "revenue",
    unit: rankingUnit,
    category: contextChanged ? null : params.get("category")?.slice(0, 200) || null,
    page: contextChanged ? 1 : Math.max(1, Math.min(10000, Math.floor(Number(params.get("rankPage")) || 1))),
  };
  const selectOptions = (options: RankOptions) => update({ rank: options.rank === "revenue" ? null : options.rank, unit: options.unit, category: options.category, rankPage: options.page > 1 ? String(options.page) : null, item: null, itemUnit: null, docPage: null });
  const item = !contextChanged ? params.get("item") : null;
  const itemUnit = params.get("itemUnit")?.slice(0, 80) || null;
  const product: ProductSelection | undefined = item && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item) ? { id: item, unit: itemUnit, page: Math.max(1, Math.min(10000, Math.floor(Number(params.get("docPage")) || 1))) } : undefined;
  const selectProduct = (target?: ProductSelection) => update({ item: target?.id ?? null, itemUnit: target?.unit ?? null, docPage: target && target.page > 1 ? String(target.page) : null });
  const { dashboard, isLoading, isFetching, error, hasData, dataUpdatedAt, refetch, periodData, isPeriodLoading, periodError, isPeriodFetching, comparisonData, comparisonError, isComparisonLoading, refetchComparison, closureData, closureError, closureLoading } = useDashboardStats({
    companyId, scope, legacyCashPermission: permission("cash.view"),
    period: validationError ? undefined : selectedPeriod,
    comparison: comparisonPeriod, closureDate: view === "operations" ? today.from : undefined,
  });
  const canViewCash = Boolean(companyId && (dashboard.capabilities.cash ?? permission("cash.view")));
  const verified = canViewCash && !validationError && hasVerifiedMetrics(periodData);
  const verifiedComparison = compareEnabled && hasVerifiedMetrics(comparisonData) ? comparisonData : undefined;
  const legacy = canViewCash && !validationError && !periodError && !isPeriodLoading ? legacyPeriodSummary(periodData) : null;
  const actions = usableDashboardActions(dashboard);
  const inventoryViews = buildPeriodViews(dashboard);
  const visibleDashboard = { ...dashboard, capabilities: { ...dashboard.capabilities, cash: canViewCash, customers: dashboard.capabilities.customers ?? permission("customers.view") }, actions };
  const shortcuts = [
    { title: "Caja diaria", href: "/cash", permission: "cash.view", icon: Banknote },
    { title: "Documentos", href: "/documents", permission: "documents.view", icon: FileText },
    { title: "Inventario", href: "/items", permission: "stock.view", icon: Boxes },
    { title: "Listas de precios", href: "/price-lists", permission: "price_lists.view", icon: FileText },
    { title: "Presupuestos de servicio", href: "/services/documents", permission: "documents.view", icon: FileText },
   ].filter(item => {
    if (item.permission === "cash.view") return canViewCash;
    if (item.permission === "stock.view") return dashboard.capabilities.stock && permission(item.permission);
    return permission(item.permission);
  });
  const dateLabel = validationError ? "Rango inválido" : periodLabel(selectedPeriod);
  const closureStatus = closureData?.status;
  const closureLabel = closureError ? "Caja sin verificar" : closureLoading ? "Consultando Caja…" : closureStatus === "ABIERTO" ? "Caja abierta" : closureStatus === "CERRADO" ? "Caja cerrada" : closureData === null ? "Sin cierre registrado" : "Estado de Caja no disponible";

  return (
    <AppLayout>
      <PageContainer archetype="analytical" className="page-shell">
        {!currentCompany ? <CompanyAccessNotice description="Tu cuenta todavía no tiene una empresa activa." /> : <>
          <PageHeader title="Inicio" variant="workspace" description={view === "operations" ? `Centro operativo · ${formatBusinessDate(today.from)}` : "Análisis del negocio por período"}
            tabs={[{ label: "Operaciones", value: "operations" }, { label: "Análisis", value: "analysis" }]}
            activeTab={view} onTabChange={next => update({ view: next === "analysis" ? "analysis" : null, item: null, itemUnit: null, docPage: null })}
            meta={dataUpdatedAt || (isFetching && !isLoading) ? <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {dataUpdatedAt ? <span>Actualizado {updatedAt.format(dataUpdatedAt)}</span> : null}
              {isFetching && !isLoading ? <StatusBadge tone="info" announce>Actualizando</StatusBadge> : null}</div> : undefined}
            actions={<Button type="button" variant="outline" size="sm" onClick={() => {void refetch(); if(view==="operations"&&permission("stock.view"))void inventoryCost.refetch();}} disabled={!companyId || isFetching || isPeriodFetching}><RefreshCw className="mr-2 h-4 w-4" />Actualizar</Button>}
          />
          {error ? <div className="flex flex-col gap-2 rounded-md border border-destructive/25 bg-destructive/[.035] p-3 sm:flex-row sm:items-center" role="alert"><AlertTriangle className="h-5 w-5 shrink-0 text-destructive" /><div className="flex-1"><p className="text-sm font-semibold">No pudimos actualizar el panel</p><p className="text-xs text-muted-foreground">{hasData ? "Datos generales de la última consulta, sin actualizar." : "No mostramos valores hasta verificar los datos de la empresa."}</p></div><Button size="sm" variant="outline" onClick={() => void refetch()}>Reintentar</Button></div> : null}
          {!companyId || isLoading ? <DashboardLoading /> : !hasData ? null : <div className="space-y-4">
            {view === "analysis" && canViewCash ? <section aria-label="Período del análisis" className="space-y-2">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div role="group" aria-label="Sección del análisis" className="flex flex-wrap gap-1 rounded-lg border bg-muted/30 p-1">
                  {([["summary", "Resumen"], ["products", "Productos"], ["cash", "Caja"]] as const).map(([value, label]) => <Button size="sm" variant="ghost" className={section === value ? "bg-primary/10 text-primary" : undefined} type="button" key={value} aria-pressed={section === value} onClick={() => setSection(value)}>{label}</Button>)}
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="space-y-1"><h2 className="text-xs font-medium text-muted-foreground">Período del análisis</h2><Select value={periodPreset} onValueChange={value => update({ period: value === "month" ? null : value, item: null, itemUnit: null, docPage: null, rankPage: null })}><SelectTrigger aria-label="Período del análisis" className="h-10 w-[150px]"><SelectValue /></SelectTrigger><SelectContent>{presets.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
                  <div className="space-y-1"><Label className="text-xs text-muted-foreground">Comparar</Label><Select value={compareEnabled ? "previous" : "off"} onValueChange={value => update({ compare: value === "off" ? "off" : null, rankPage: null })}><SelectTrigger aria-label="Comparación de períodos" className="h-10 w-[180px] max-w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="previous">Período equivalente</SelectItem><SelectItem value="off">Sin comparación</SelectItem></SelectContent></Select></div>
                </div>
              </div>
              {periodPreset === "custom" ? <div className="grid max-w-lg grid-cols-2 gap-2"><div className="space-y-1"><Label htmlFor="dashboard-from">Desde</Label><Input id="dashboard-from" type="date" value={period.from} onChange={event => update({ from: event.target.value, rankPage: null })} /></div><div className="space-y-1"><Label htmlFor="dashboard-to">Hasta</Label><Input id="dashboard-to" type="date" value={period.to} onChange={event => update({ to: event.target.value, rankPage: null })} /></div></div> : null}
              <p className="text-xs text-muted-foreground">{dateLabel} · ARS{compare && !validationError ? ` · vs. ${periodLabel(compare)} (igual cantidad de días)` : ""}</p>
              {comparisonError ? <p role="alert" className="text-xs text-warning">No se pudo actualizar la comparación. {verifiedComparison ? "Se muestra la comparación anterior." : "No se calculan variaciones."} <button className="text-primary underline" onClick={() => void refetchComparison?.()}>Reintentar</button></p> : isComparisonLoading ? <p role="status" className="text-xs text-muted-foreground">Cargando período comparable…</p> : null}
            </section> : null}
            {validationError ? <p role="alert" className="text-sm text-destructive">{validationError}</p> : null}
            {periodError ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/20 p-3 text-sm text-destructive">No pudimos actualizar los indicadores del período.{verified ? " Mostramos la última consulta." : ""}<Button variant="outline" size="sm" onClick={() => void refetch()}>Reintentar</Button></div> : null}
            {canViewCash && !validationError && (isPeriodLoading || isPeriodFetching) ? <p role="status" className="text-xs text-muted-foreground">Actualizando período…</p> : null}
            {canViewCash && !validationError && !verified && !legacy && !periodError && !isPeriodLoading && !isPeriodFetching ? <p role="status" className="rounded-md border p-3 text-sm text-muted-foreground">Indicadores no disponibles: requieren la versión de cálculo actualizada.</p> : null}
            {!canViewCash ? <p className="text-sm text-muted-foreground">Los datos financieros requieren permiso de Caja.</p> : null}
            {legacy ? <section className="space-y-2"><p role="status" className="rounded-md border p-3 text-xs text-muted-foreground">Cálculo anterior: no incluye ajustes de devolución ni deducción de gastos. Los indicadores ampliados requieren actualizar la base.</p><MetricGrid columns={4}>
              <MetricCard label="Ventas antes de ajustes" value={legacy.sales} helper={`${legacy.salesCount} operaciones`} />
              <MetricCard label="Efectivo registrado" value={legacy.physical} helper="Antes de gastos" />
              <MetricCard label="Medios electrónicos" value={legacy.electronic} />
              <MetricCard label="Cuenta corriente" value={legacy.credit} />
            </MetricGrid></section> : null}
            {view === "operations" ? <>
              {verified && periodData ? <section className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Resumen de hoy</h2><StatusBadge tone={closureStatus === "ABIERTO" ? "warning" : closureStatus === "CERRADO" ? "success" : "default"}>{closureLabel}</StatusBadge></div>
                <MetricGrid columns={4}>
                  <MetricCard label="Ventas y ajustes" value={moneyOrUnknown(sumBucketField(periodData, "sales"))} format="plain" helper={`${intLabel(sumBucketField(periodData, "salesCount"))} operaciones`} />
                  <MetricCard label="Ventas con cobro registrado" value={moneyOrUnknown(sumBucketField(periodData, "collectedSales"))} format="plain" helper="Excluye crédito y servicios/remito" />
                  <MetricCard label="Efectivo esperado" value={moneyOrUnknown(sumBucketField(periodData, "physicalCashExpected"))} format="plain" helper="Efectivo ingresado menos gastos efectivo" />
                  <MetricCard label="Cuenta corriente" value={moneyOrUnknown(sumBucketField(periodData, "creditSales"))} format="plain" helper="Ventas registradas a crédito" />
                </MetricGrid>
              </section> : null}
              {shortcuts.length ? <section className="space-y-2" aria-label="Accesos rápidos"><h2 className="font-semibold">Accesos rápidos</h2><div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">{shortcuts.map(shortcut => <Button asChild variant="outline" key={shortcut.href} className="h-auto min-h-11 min-w-0 justify-start whitespace-normal px-2 text-left sm:px-3"><Link to={shortcut.href}><shortcut.icon className="h-4 w-4 shrink-0" aria-hidden="true" />{shortcut.title}<ArrowRight className="ml-auto hidden shrink-0 h-4 w-4 sm:block" aria-hidden="true" /></Link></Button>)}</div></section> : null}
              <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"><OperationalAttention actions={actions} limited={dashboard.capabilities.cash === undefined} stale={Boolean(error)} />{(verified || legacy) && periodData ? <DashboardHighlights dashboard={dashboard} periodMethods={periodPayments(periodData)} legacy={Boolean(legacy)} /> : null}</div>
              <DashboardAiInsight key={currentCompany.id + dataUpdatedAt} companyName={settings.app_name} dashboard={visibleDashboard} />
              {(dashboard.capabilities.stock || dashboard.capabilities.customers || (canViewCash && dashboard.metrics.salesGrowthComparable)) ? <section className="space-y-2"><div className="flex justify-between gap-2"><h2 className="font-semibold">Estado actual del negocio</h2><span className="text-xs text-muted-foreground">Foto actual; no depende del período</span></div><MetricGrid columns={4}>
                {dashboard.capabilities.customers ? <MetricCard label="Saldo de clientes por cobrar" value={dashboard.metrics.accountsReceivable} helper="Saldos deudores actuales" /> : null}
                {dashboard.capabilities.stock ? <><MetricCard label="Capital real registrado" value={inventoryCost.isError?"Sin verificar":inventoryCost.isLoading?"Consultando":inventoryCost.data?.known_items?inventoryCost.data.known_value:inventoryCost.data?.positive_items===0?"Sin existencias positivas":"Sin costo confirmado"} helper={inventoryCost.isError?"Actualizar para reintentar":inventoryCost.data?`${inventoryCost.data.unvalued_items} ítems sin costo · ${inventoryCost.data.unreconciled_items} sin conciliar`:"Partidas FIFO documentadas"} /><MetricCard label="Valor de reposición estimado" value={dashboard.metrics.inventoryValue} helper="Existencias según costo base vigente; no es gasto histórico" /><MetricCard label="Ítems activos con stock" value={intLabel(dashboard.metrics.itemsWithStock)} format="plain" helper={`De ${intLabel(dashboard.metrics.activeItems)} activos`} /><MetricCard label="Ítems de baja rotación" value={intLabel(dashboard.metrics.slowStockItems)} format="plain" helper="Estado actual, no ventas del período" /></> : null}
              {canViewCash && dashboard.metrics.salesGrowthComparable ? <MetricCard label="Variación mensual de ventas" value={new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1, signDisplay: "exceptZero" }).format(dashboard.metrics.salesGrowthPct) + "%"} format="plain" helper="Mes actual frente a días comparables del mes anterior" /> : null}</MetricGrid>{inventoryViews.length ? <details className="space-y-2 rounded-md border bg-card p-3"><summary className="cursor-pointer text-sm font-medium text-primary">Ver detalle de inventario actual</summary><DashboardHero key={currentCompany.id} dashboard={dashboard} periodViews={inventoryViews} /></details> : null}</section> : null}
            </> : verified && periodData ? <>
              {section === "summary" ? <AnalysisSummary ctx={{ companyId, period, comparison: compare, allowed: canViewCash, scope }} data={periodData} comparison={verifiedComparison} compareEnabled={compareEnabled} onProducts={() => setSection("products")} onCash={() => setSection("cash")} /> : section === "cash" ? <AnalysisCash data={periodData} comparison={verifiedComparison} /> : <AnalysisProducts key={context} ctx={{ companyId, period, comparison: compare, allowed: canViewCash, scope }} base={periodData} options={rankOptions} setOptions={selectOptions} selected={product} select={selectProduct} canViewDocuments={permission("documents.view")} canViewStock={dashboard.capabilities.stock && permission("stock.view")} canViewCustomers={Boolean(dashboard.capabilities.customers && permission("customers.view"))} />}
            </> : null}
          </div>}
        </>}
      </PageContainer>
    </AppLayout>
  );
}
