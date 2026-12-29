import { useState } from "react";
import { DataState } from "@/components/common/DataState";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AmountDisplay, StatusBadge } from "@/components/common/VisualSystem";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { formatDateTime } from "@/lib/formatters";
import { getErrorMessage } from "@/lib/errors";
import { parseCashExpenseAmount } from "../utils";
import type { CashClosureRow, CashClosureCounts } from "../types";

type CashClosureTabProps = {
  effectiveClosure: CashClosureRow | null;
  closureLoading: boolean;
  closureError: unknown;
  closeNotes: string;
  onCloseNotesChange: (value: string) => void;
  onRecalculate: () => void;
  onCloseClosure: (counts: CashClosureCounts) => void;
  onOpenSummary: (closureId: string) => void;
  closePending: boolean;
  canCloseCash: boolean;
};

function DetailLine({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <AmountDisplay size="sm" value={value} className="text-right" />
    </div>
  );
}

export function CashClosureTab({
  effectiveClosure,
  closureLoading,
  closureError,
  closeNotes,
  onCloseNotesChange,
  onRecalculate,
  onCloseClosure,
  onOpenSummary,
  closePending,
  canCloseCash,
}: CashClosureTabProps) {
  const [countedCash, setCountedCash] = useState("");
  const [countedPoint, setCountedPoint] = useState("");
  const [countedTransfer, setCountedTransfer] = useState("");
  const parseCount = (value: string) => value.trim() ? parseCashExpenseAmount(value) : null;
  const counts: CashClosureCounts = {
    countedCashTotal: parseCount(countedCash),
    countedPointTotal: parseCount(countedPoint),
    countedTransferTotal: parseCount(countedTransfer),
  };
  const countsValid = Object.values(counts).every((value) => value === null || (Number.isFinite(value) && value >= 0));
  if (closureError) return <DataState variant="error" title="No se pudo cargar el cierre diario" description={getErrorMessage(closureError)} actionLabel="Reintentar" onAction={onRecalculate} />;
  if (closureLoading || !effectiveClosure) return <DataState variant="loading" title="Cargando cierre diario" />;
  const closed = effectiveClosure.status === "CERRADO";
  const cashDifference = counts.countedCashTotal == null ? null : counts.countedCashTotal - Number(effectiveClosure.expected_cash_to_render);
  const cashBeforeExpenses =
    Number(effectiveClosure?.expected_cash_remito_total ?? 0) +
    Number(effectiveClosure?.expected_cash_facturable_total ?? 0);
  const digitalTotal =
    Number(effectiveClosure?.expected_point_sales_total ?? 0) +
    Number(effectiveClosure?.expected_transfer_sales_total ?? 0) +
    Number(effectiveClosure?.expected_services_remito_total ?? 0);
  const statusLabel = effectiveClosure?.status === "CERRADO" ? "Cerrado" : "Abierto";
  const statusDescription = effectiveClosure?.status === "CERRADO"
    ? `Cerrado el ${formatDateTime(effectiveClosure.closed_at ?? null)}`
    : null;

  return (
    <Card className="border-border/70 shadow-none">
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <CardTitle>Cierre diario</CardTitle>
        </div>
        <StatusBadge tone={effectiveClosure?.status === "CERRADO" ? "success" : "warning"}>
          {statusLabel}
        </StatusBadge>
      </CardHeader>
      <CardContent className="space-y-6">
        {closureError ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            {getErrorMessage(closureError, "No se pudo cargar el cierre diario.")}
          </div>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="rounded-xl border bg-card p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-success">Resultado del cierre</p>
            <p className="mt-1 text-sm font-medium text-muted-foreground">Efectivo esperado</p>
            <AmountDisplay
              value={closureLoading ? "..." : Number(effectiveClosure?.expected_cash_to_render ?? 0)}
              size="hero"
              className="mt-2 font-black text-success"
            />
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border/55 bg-card/72 p-3">
                <p className="text-xs text-muted-foreground">Efectivo antes de gastos</p>
                <AmountDisplay value={cashBeforeExpenses} size="sm" className="mt-1" />
              </div>
              <div className="rounded-xl border border-border/55 bg-card/72 p-3">
                <p className="text-xs text-muted-foreground">Gastos efectivo</p>
                <AmountDisplay value={Number(effectiveClosure?.expected_cash_expenses_total ?? 0)} size="sm" className="mt-1 text-destructive" />
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border/60 bg-[hsl(var(--panel))]/40 p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">Estado del cierre</p>
                {statusDescription ? <p className="mt-1 text-sm text-muted-foreground">{statusDescription}</p> : null}
              </div>
              <StatusBadge tone={effectiveClosure?.status === "CERRADO" ? "success" : "warning"}>
                {statusLabel}
              </StatusBadge>
            </div>
            <div className="mt-5 space-y-3 text-sm">
              <DetailLine label="Total ventas" value={Number(effectiveClosure?.expected_sales_total ?? 0)} />
              <DetailLine label="Otros medios" value={digitalTotal} />
              <DetailLine label="Cuenta corriente" value={Number(effectiveClosure?.expected_account_sales_total ?? 0)} />
              <DetailLine label="Gastos fuera de caja" value={Number(effectiveClosure?.expected_account_expenses_total ?? 0)} />
            </div>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div className="space-y-4">
            {closed ? <div className="space-y-2 border-b pb-4">
              <h3 className="font-semibold">Importes registrados</h3>
              {effectiveClosure.counted_cash_total == null ? <p className="text-sm text-muted-foreground">Sin conteo físico registrado</p> : <>
                <DetailLine label="Efectivo contado" value={Number(effectiveClosure.counted_cash_total)} />
                {effectiveClosure.cash_difference != null && <DetailLine label="Diferencia de efectivo" value={Number(effectiveClosure.cash_difference)} />}
              </>}
              {effectiveClosure.counted_point_total != null && <DetailLine label="Point conciliado" value={Number(effectiveClosure.counted_point_total)} />}
              {effectiveClosure.counted_transfer_total != null && <DetailLine label="Transferencias conciliadas" value={Number(effectiveClosure.counted_transfer_total)} />}
            </div> : <div className="space-y-3">
              <h3 className="font-semibold">Conteo y conciliación (opcional)</h3>
              <p className="text-sm text-muted-foreground">Dejá en blanco lo que todavía no hayas controlado. No se interpreta como cero.</p>
              <Label htmlFor="closure-counted-cash">Efectivo contado</Label>
              <Input id="closure-counted-cash" inputMode="decimal" value={countedCash} onChange={(event) => setCountedCash(event.target.value)} disabled={!canCloseCash || closePending} placeholder="Sin contar" />
              {countsValid && cashDifference !== null && <DetailLine label="Diferencia esperada" value={cashDifference} />}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="closure-counted-point">Point conciliado</Label>
                  <Input id="closure-counted-point" inputMode="decimal" value={countedPoint} onChange={(event) => setCountedPoint(event.target.value)} disabled={!canCloseCash || closePending} placeholder="Sin conciliar" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="closure-counted-transfer">Transferencias conciliadas</Label>
                  <Input id="closure-counted-transfer" inputMode="decimal" value={countedTransfer} onChange={(event) => setCountedTransfer(event.target.value)} disabled={!canCloseCash || closePending} placeholder="Sin conciliar" />
                </div>
              </div>
              {!countsValid && <p role="alert" className="text-sm text-destructive">Ingresá importes numéricos iguales o mayores a cero.</p>}
            </div>}
            <div className="space-y-2">
              <Label htmlFor="close-notes">Observaciones del cierre</Label>
              <Textarea
                id="close-notes"
                rows={5}
                value={closeNotes}
                onChange={(event) => onCloseNotesChange(event.target.value)}
                disabled={effectiveClosure?.status === "CERRADO" || !canCloseCash}
              />
            </div>
          </div>

          <div className="rounded-2xl border border-border/60 bg-[hsl(var(--panel))]/42 p-4">
            <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-muted-foreground">Componentes del cierre</h3>
            <div className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <DetailLine label="Efectivo remito" value={Number(effectiveClosure?.expected_cash_remito_total ?? 0)} />
              <DetailLine label="Efectivo facturable" value={Number(effectiveClosure?.expected_cash_facturable_total ?? 0)} />
              <DetailLine label="Servicios / remito" value={Number(effectiveClosure?.expected_services_remito_total ?? 0)} />
              <DetailLine label="Point esperado" value={Number(effectiveClosure?.expected_point_sales_total ?? 0)} />
              <DetailLine label="Transferencias" value={Number(effectiveClosure?.expected_transfer_sales_total ?? 0)} />
              <DetailLine label="Gastos fuera de caja" value={Number(effectiveClosure?.expected_account_expenses_total ?? 0)} />
              <div className="border-t border-border/50 pt-3">
                <p className="text-xs text-muted-foreground">
                  Estado del cierre: {effectiveClosure?.status === "CERRADO"
                    ? `cerrado el ${formatDateTime(effectiveClosure.closed_at ?? null)}`
                    : "todavia abierto"}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button data-ux-control="cash.close" onClick={() => onCloseClosure(counts)} disabled={!countsValid || closePending || closed || !canCloseCash}>
            {closePending ? "Cerrando..." : "Cerrar caja"}
          </Button>
          {!closed && <Button variant="outline" disabled={closePending} onClick={onRecalculate}>Actualizar totales</Button>}
          {effectiveClosure?.status === "CERRADO" && effectiveClosure?.id ? (
            <Button variant="outline" onClick={() => onOpenSummary(effectiveClosure.id)}>
              Ver resumen
            </Button>
          ) : null}
          {effectiveClosure?.status === "CERRADO" ? <p className="text-sm text-muted-foreground">El cierre ya esta bloqueado. Solo queda disponible para consulta.</p> : null}
          {!canCloseCash ? <p className="text-sm text-muted-foreground">Tu rol no tiene permiso para cerrar la caja.</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}
