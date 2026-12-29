import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Banknote, Boxes, BrainCircuit, FileText, RefreshCw, Sparkles } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { MetricCard, MetricGrid, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { dashboardPeriod, periodError as validatePeriod, buildPeriodViews, periodPayments, periodSummary, hasVerifiedMetrics, legacyPeriodSummary, type PeriodPreset } from "@/features/index/dashboard-period";
import { Card, CardContent } from "@/components/ui/card";
import { PageContainer, PageHeader } from "@/components/ui/page";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { DashboardHero } from "@/features/index/components/DashboardHero";
import { DashboardHighlights } from "@/features/index/components/DashboardHighlights";
import { DashboardPeriodInsights } from "@/features/index/components/DashboardPeriodInsights";
import { DashboardLoading } from "@/features/index/components/DashboardLoading";
import { DashboardOperationalPulse } from "@/features/index/components/DashboardOperationalPulse";
import { OperationalAttention } from "@/features/index/components/OperationalAttention";
import { usableDashboardActions, type DashboardInsights } from "@/features/index/dashboard-insights";
import { useDashboardAiSummary } from "@/features/index/hooks/useDashboardAiSummary";
import { Link } from "react-router-dom";
import { formatBusinessDate, formatMoney } from "@/lib/formatters";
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
  const { currentCompany, companyPermissionCodes } = useAuth();
  const [view, setView] = useState("operations");
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("month");
  const [customFrom, setCustomFrom] = useState(() => dashboardPeriod("month", "", "").from);
  const [customTo, setCustomTo] = useState(() => dashboardPeriod("month", "", "").to);
  const today = dashboardPeriod("day", "", "");
  const period = useMemo(() => dashboardPeriod(periodPreset, customFrom, customTo), [periodPreset, customFrom, customTo]);
  const selected = view === "operations" ? today : period;
  const validationError = validatePeriod(selected.from, selected.to);
  const { dashboard, isLoading, isFetching, error, hasData, dataUpdatedAt, refetch, periodData, isPeriodLoading, periodError, isPeriodFetching } = useDashboardStats({ companyId: currentCompany?.id, legacyCashPermission: companyPermissionCodes.includes("cash.view"), period: validationError ? undefined : selected });
  const canViewCash = dashboard.capabilities.cash ?? companyPermissionCodes.includes("cash.view");
  const verified = canViewCash && !validationError && !periodError && !isPeriodLoading && hasVerifiedMetrics(periodData);
  const summary = verified && periodData ? periodSummary(periodData) : null;
  const legacy = canViewCash && !validationError && !periodError && !isPeriodLoading ? legacyPeriodSummary(periodData) : null;
  const actions = usableDashboardActions(dashboard);
  const inventoryViews = buildPeriodViews(dashboard);
  const visibleDashboard = { ...dashboard, capabilities: { ...dashboard.capabilities, cash: canViewCash, customers: dashboard.capabilities.customers ?? companyPermissionCodes.includes("customers.view") }, actions };
  const shortcuts = [
    { title: "Caja diaria", href: "/cash", permission: "cash.view", icon: Banknote },
    { title: "Documentos", href: "/documents", permission: "documents.view", icon: FileText },
    { title: "Inventario", href: "/items", permission: "stock.view", icon: Boxes },
    { title: "Listas de precios", href: "/price-lists", permission: "price_lists.view", icon: FileText },
    { title: "Presupuestos de servicio", href: "/services/documents", permission: "documents.view", icon: FileText },
  ].filter(item => companyPermissionCodes.includes(item.permission));
  const dateLabel = selected.from === selected.to ? formatBusinessDate(selected.from) : `${formatBusinessDate(selected.from)} – ${formatBusinessDate(selected.to)}`;

  return (
    <AppLayout>
      <PageContainer archetype="analytical" className="page-shell">
        {!currentCompany ? <CompanyAccessNotice description="Tu cuenta todavía no tiene una empresa activa." /> : (
          <>
            <PageHeader
              title="Inicio"
              variant="workspace"
              description={view === "operations" ? `Centro de operaciones · ${formatBusinessDate(today.from)}` : "Análisis del negocio por período"}
              tabs={[{ label: "Operaciones", value: "operations" }, { label: "Análisis", value: "analysis" }]}
              activeTab={view}
              onTabChange={setView}
              meta={dataUpdatedAt || (isFetching && !isLoading) ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {dataUpdatedAt ? <span>Actualizado {updatedAt.format(dataUpdatedAt)}</span> : null}
                  {isFetching && !isLoading ? <StatusBadge tone="info" announce><RefreshCw className="mr-1 h-3 w-3 animate-spin" />Actualizando</StatusBadge> : null}
                </div>
              ) : undefined}
              actions={<Button type="button" variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching || isPeriodFetching}><RefreshCw className="mr-2 h-4 w-4" />Actualizar</Button>}
            />

            {error ? (
              <div className="flex flex-col gap-3 rounded-xl border border-destructive/20 bg-destructive/[.04] p-4 sm:flex-row sm:items-center" role="alert">
                <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
                <div className="flex-1"><p className="font-medium">No pudimos actualizar el panel</p><p className="text-sm text-muted-foreground">{hasData ? "La información general puede estar desactualizada; podés volver a intentar." : "No mostramos valores hasta poder verificar la información de la empresa."}</p></div>
                <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Reintentar</Button>
              </div>
            ) : null}

            {isLoading ? <DashboardLoading /> : !hasData ? null : (
              <div className="space-y-4">
                {view === "analysis" && canViewCash ? (
                  <section className="space-y-3 rounded-xl border p-4" aria-label="Período del análisis">
                    <h2 className="font-medium text-sm">Período del análisis</h2>
                    <div className="flex flex-wrap gap-2">
                      {([["day", "Hoy"], ["week", "Esta semana"], ["month", "Este mes"], ["previous-month", "Mes anterior"], ["custom", "Personalizado"]] as const).map(([preset, label]) => <Button key={preset} type="button" size="sm" aria-pressed={periodPreset === preset} variant={periodPreset === preset ? "default" : "outline"} onClick={() => setPeriodPreset(preset)}>{label}</Button>)}
                    </div>
                    {periodPreset === "custom" ? <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1"><Label htmlFor="dashboard-from">Desde</Label><Input id="dashboard-from" type="date" value={customFrom} onChange={event => setCustomFrom(event.target.value)} /></div>
                      <div className="space-y-1"><Label htmlFor="dashboard-to">Hasta</Label><Input id="dashboard-to" type="date" value={customTo} onChange={event => setCustomTo(event.target.value)} /></div>
                    </div> : <p className="text-xs text-muted-foreground">{dateLabel}</p>}
                  </section>
                ) : null}

                {validationError ? <p role="alert" className="text-sm text-destructive">{validationError}</p> : null}
                {canViewCash ? <>
                  {periodError ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/20 p-4 text-sm text-destructive">No pudimos cargar los indicadores del período. <Button variant="outline" size="sm" onClick={() => void refetch()}>Reintentar</Button></div> : null}
                  {isPeriodFetching ? <p role="status" className="text-sm text-muted-foreground">Actualizando período…</p> : null}
                  {!summary && !legacy && !periodError && !validationError && !isPeriodLoading && !isPeriodFetching ? <p role="status" className="rounded-xl border p-4 text-sm text-muted-foreground">Indicadores no disponibles: requieren la versión de cálculo actualizada.</p> : null}
                  {summary ? <section className="space-y-3" aria-label={view === "operations" ? "Resumen de hoy" : "Resumen del período"}>
                    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">{view === "operations" ? "Resumen de hoy" : "Movimientos del período"}</h2><span className="text-xs text-muted-foreground">{dateLabel} · ARS</span></div>
                    <MetricGrid columns={4}>
                      <MetricCard label="Ventas y ajustes" value={summary.sales} helper={`${summary.salesCount} operaciones; ajustes ${formatMoney(summary.adjustments)}`} />
                      <MetricCard label="Ventas con cobro registrado" value={summary.collected} helper="Excluye cuenta corriente y servicios/remito" />
                      <MetricCard label="Efectivo esperado" value={summary.expectedCash} helper="Efectivo ingresado menos gastos de caja" tone={summary.expectedCash < 0 ? "danger" : "default"} />
                      <MetricCard label="Cuenta corriente" value={summary.credit} helper="Ventas registradas a crédito" />
                    </MetricGrid>
                  </section> : null}
                  {legacy ? <section className="space-y-3" aria-label="Resumen de movimientos legacy">
                    <p role="status" className="rounded-xl border p-3 text-sm text-muted-foreground">Cálculo anterior: estos importes no incluyen ajustes de devolución ni deducción de gastos. Efectivo esperado y rentabilidad requieren actualizar los indicadores de base.</p>
                    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Ventas registradas</h2><span className="text-xs text-muted-foreground">{dateLabel} · ARS</span></div>
                    <MetricGrid columns={4}>
                      <MetricCard label="Ventas antes de ajustes" value={legacy.sales} helper={`${legacy.salesCount} operaciones registradas`} />
                      <MetricCard label="Efectivo registrado" value={legacy.physical} helper="Antes de gastos; no es efectivo esperado" />
                      <MetricCard label="Medios electrónicos" value={legacy.electronic} helper="Point, transferencias y tarjetas" />
                      <MetricCard label="Cuenta corriente" value={legacy.credit} helper="Ventas registradas a crédito" />
                    </MetricGrid>
                  </section> : null}
                </> : <p className="text-sm text-muted-foreground">Los datos financieros requieren permiso de Caja y cálculo disponible.</p>}

                {view === "operations" ? <>
                  {shortcuts.length > 0 ? <section aria-label="Accesos rápidos" className="space-y-3">
                    <h2 className="text-base font-semibold">Accesos rápidos</h2>
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">{shortcuts.map(item => <Button asChild variant="outline" key={item.href} className="h-auto min-h-11 min-w-0 justify-start whitespace-normal px-2 text-left sm:min-h-9 sm:px-3"><Link to={item.href}><item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />{item.title}<ArrowRight className="ml-auto hidden h-4 w-4 sm:block" aria-hidden="true" /></Link></Button>)}</div>
                  </section> : null}
                  <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <OperationalAttention actions={actions} limited={dashboard.capabilities.cash === undefined} stale={Boolean(error)} />
                    {(summary || legacy) && periodData ? <DashboardHighlights dashboard={dashboard} periodMethods={periodPayments(periodData)} legacy={Boolean(legacy)} /> : null}
                  </div>
                  <DashboardAiInsight key={currentCompany.id + dataUpdatedAt} companyName={settings.app_name} dashboard={visibleDashboard} />
                </> : <>
                  {summary && periodData ? <>
                    <DashboardPeriodInsights data={periodData} loading={false} />
                    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                      <DashboardHighlights dashboard={dashboard} periodMethods={periodPayments(periodData)} />
                      <Card className="p-4 shadow-none">
                        <h2 className="font-semibold">Resultado de movimientos</h2>
                        <p className="mt-1 text-xs text-muted-foreground">Incluye ventas a crédito, ajustes y todos los gastos. No es el efectivo disponible.</p>
                        <p className="mt-4 break-words text-2xl font-semibold tabular-nums">{formatMoney(summary.cashNet)}</p>
                        <Button asChild variant="outline" className="mt-4"><Link to="/cash-totals">Consultar Totales de Caja<ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
                      </Card>
                    </div>
                  </> : null}
                  {legacy && periodData ? <DashboardHighlights dashboard={dashboard} periodMethods={periodPayments(periodData)} legacy /> : null}
                  {inventoryViews.length > 0 ? <DashboardHero key={currentCompany.id} dashboard={dashboard} periodViews={inventoryViews} /> : null}
                  <DashboardOperationalPulse dashboard={visibleDashboard} />
                </>}
              </div>
            )}
          </>
        )}
      </PageContainer>
    </AppLayout>
  );
}
