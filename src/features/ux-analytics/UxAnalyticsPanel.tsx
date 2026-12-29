import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { AmountDisplay, PrimaryCell } from "@/components/common/VisualSystem";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableEmptyState } from "@/components/common/TableEmptyState";
import { useUxAnalytics } from "./context";
import { canManageUxAnalytics, readUxSummary, writeUxState } from "./api";
import { useAuth } from "@/contexts/AuthContext";
import { canManageUsers } from "@/lib/permissions";
import { summarizeUxRows } from "./summary";
import { UX_ROUTE_OPTIONS, UX_RETENTION_DAYS, uxControlLabel, type UxRoute, type UxViewport } from "./catalog";

/** Fail closed even when this panel is directly mounted or the prior server schema is in use. */
export function UxAnalyticsPanel({ companyId }: { companyId: string }) {
  const auth = useAuth();
  const userId = auth.user?.id;
  const candidate = Boolean(!auth.loading && !auth.switchingCompany && !auth.isImpersonating &&
    auth.session && userId && auth.actorUser?.id === userId && auth.currentCompany?.id === companyId &&
    auth.currentCompany.status === "ACTIVE" && canManageUsers(auth.roles));
  const access = useQuery({
    queryKey: ["ux-analytics", "owner-access", companyId, userId],
    queryFn: () => canManageUxAnalytics(companyId),
    enabled: candidate, retry: false, staleTime: 0, gcTime: 0,
    refetchInterval: 30_000, refetchOnWindowFocus: true,
  });
  if (!candidate || access.isError || access.data !== true) return null;
  return <UxAnalyticsOwnerPanel key={`${companyId}:${userId}`} companyId={companyId} userId={userId!} />;
}

function UxAnalyticsOwnerPanel({ companyId, userId }: { companyId: string; userId: string }) {
  const { state, error, loading, refresh, choose } = useUxAnalytics();
  const [route, setRoute] = useState<UxRoute>("items");
  const [viewport, setViewport] = useState<UxViewport>("wide");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [operationError, setOperationError] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const summary = useQuery({
    queryKey: ["ux-analytics", "summary", companyId, userId, state?.generation, route, viewport, days],
    queryFn: () => readUxSummary(companyId, route, viewport, days),
    enabled: Boolean(state?.enabled), retry: false, staleTime: 0, gcTime: 0,
  });
  const facts = summarizeUxRows(summary.data ?? []);
  const max = Math.max(...facts.cells, 1);
  const setEnabled = async (value: boolean) => {
    setBusy(true);
    setOperationError(false);
    if (!value) choose(false);
    try {
      await writeUxState(companyId, value);
      await refresh();
      setConfirmDisable(false);
    } catch { setOperationError(true); }
    finally { setBusy(false); }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Medición de experiencia · Privado</CardTitle>
        <CardDescription>Datos propios agregados por empresa, día, módulo y control. Ningún identificador personal, valor de formulario, texto libre, monto, grabación ni seguimiento individual. Participación voluntaria por sesión.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {loading ? <p role="status">Consultando disponibilidad…</p> : error || !state ? (
          <div role="alert" className="space-y-2"><p>No se pudo verificar la medición. No se registra actividad.</p><Button type="button" variant="outline" onClick={() => void refresh()}>Reintentar</Button></div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
            <div className="min-w-0">
              <strong>{!state.available ? "Piloto aún bloqueado por verificación técnica" : state.enabled ? "Piloto habilitado para esta empresa" : "Desactivado para esta empresa"}</strong>
              <p className="text-sm text-muted-foreground">Retención de hasta {UX_RETENTION_DAYS} días. El encendido no implica que las personas participen.</p>
            </div>
            {state.enabled ? <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmDisable(true)}>Desactivar y borrar métricas</Button> :
              <Button type="button" disabled={busy || !state.available} onClick={() => void setEnabled(true)}>Habilitar piloto voluntario</Button>}
          </div>
        )}
        {operationError && <p role="alert" className="text-sm text-destructive">No pudimos confirmar el cambio. Consultá nuevamente el estado.</p>}
        {state?.enabled && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <label className="grid gap-1 text-sm">Módulo
                <select className="rounded-md border bg-background px-2 py-2" value={route} onChange={(event) => setRoute(event.target.value as UxRoute)}>
                  {UX_ROUTE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm">Viewport
                <select className="rounded-md border bg-background px-2 py-2" value={viewport} onChange={(event) => setViewport(event.target.value as UxViewport)}>
                  <option value="wide">Amplio (≥1024 px)</option><option value="compact">Compacto (&lt;1024 px)</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">Período
                <select className="rounded-md border bg-background px-2 py-2" value={days} onChange={(event) => setDays(Number(event.target.value))}>
                  <option value={7}>Últimos 7 días</option><option value={14}>Últimos 14 días</option><option value={UX_RETENTION_DAYS}>Últimos {UX_RETENTION_DAYS} días</option>
                </select>
              </label>
              <Button type="button" variant="outline" className="self-end" disabled={summary.isFetching} onClick={() => void summary.refetch()}>Actualizar</Button>
            </div>
            {summary.isLoading ? <p role="status">Consultando agregados…</p> : summary.isError ? (
              <p role="alert">No se pudieron consultar los agregados. No se muestran ceros.</p>
            ) : facts.views === 0 && !facts.clicks.length && !facts.outcomes.length ? (
              <p className="rounded-md border p-4 text-sm text-muted-foreground">Todavía no hay mediciones para estos filtros. No es evidencia de falta de uso.</p>
            ) : (
              <>
                <p className="text-sm"><strong>{facts.views} vistas registradas</strong> (no son personas únicas). Solo sesiones participantes y envíos recibidos; no representan todo el uso.</p>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <h3 className="font-semibold">Mapa de zonas de controles</h3>
                    <p className="text-xs text-muted-foreground">Cada celda agrupa usos del centro de los botones/enlaces instrumentados en la pantalla; no son posiciones del puntero ni un mapa de todos los clics.</p>
                    <div className="grid max-w-[360px] grid-cols-6 gap-1 rounded-md border p-2" role="img" aria-label="Mapa agregado de 6 por 6 zonas">
                      {facts.cells.map((value, index) => (
                        <div key={index} title={`Zona ${index + 1}: ${value}`} className="flex aspect-square items-center justify-center rounded bg-muted text-xs tabular-nums"
                          style={value ? { backgroundColor: `hsl(25 90% 55% / ${0.25 + 0.7 * value / max})`, color: "#251300" } : undefined}>{value || "·"}</div>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground">Leyenda: · sin registros; intensidad relativa a la zona con más usos en estos filtros. Scroll y distintos tamaños de ventana afectan las zonas.</p>
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-semibold">Controles más utilizados</h3>
                    <div className="min-w-0 rounded-lg border border-border/70">
                    <Table tableId="ux-controls" pattern="ledger" keyboardScroll>
                      <TableHeader>
                        <TableRow>
                          <TableHead scope="col">Control</TableHead>
                          <TableHead scope="col" className="text-right">Usos</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {facts.clicks.length === 0 ? <TableEmptyState colSpan={2} title="Aún sin interacciones registradas." /> : facts.clicks.map(([control, count]) => (
                          <TableRow key={control}>
                            <TableCell><PrimaryCell title={uxControlLabel(control)} /></TableCell>
                            <TableCell className="text-right"><AmountDisplay value={count.toLocaleString("es-AR")} format="plain" size="sm" /></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    </div>
                  </div>
                </div>
                <div className="min-w-0 space-y-2">
                  <h3 className="font-semibold">Intentos de guardado / operación</h3>
                  <p className="mb-2 text-xs text-muted-foreground">Resultados de mutaciones instrumentadas. Un borrador guardado no prueba una emisión posterior. Los intentos sin resolución registrada no se clasifican como fracaso ni abandono.</p>
                  <div className="min-w-0 rounded-lg border border-border/70">
                  <Table tableId="ux-mutations" pattern="ledger" keyboardScroll className="min-w-[420px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col">Flujo</TableHead>
                        {["Inicios", "Resueltos", "Errores"].map((label) => <TableHead scope="col" className="text-right" key={label}>{label}</TableHead>)}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {facts.outcomes.length === 0 ? <TableEmptyState colSpan={4} title="Aún sin resultados registrados." /> : facts.outcomes.map(([control, count]) => (
                        <TableRow key={control}>
                          <TableCell><PrimaryCell title={uxControlLabel(control)} /></TableCell>
                          {[count.start, count.success, count.error].map((total, index) => (
                            <TableCell className="text-right" key={index}><AmountDisplay value={total.toLocaleString("es-AR")} format="plain" size="sm" /></TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
        <ConfirmDeleteDialog open={confirmDisable} onOpenChange={setConfirmDisable} title="¿Desactivar la medición y borrar sus agregados?" description="Se detendrá la medición para tu empresa y se eliminarán los conteos históricos de experiencia. No afecta datos comerciales."
          confirmLabel="Desactivar y borrar" cancelLabel="Cancelar" onConfirm={() => void setEnabled(false)} isPending={busy} />
      </CardContent>
    </Card>
  );
}
