import { EntityDialog } from "@/components/common/EntityDialog";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/common/VisualSystem";
import { formatStockQuantity } from "@/lib/stock-quantity";
import type { Movement, StockRow } from "@/features/stock/types";
import type { ReactNode } from "react";

const health = { RED: { label: "Crítico", tone: "danger" }, YELLOW: { label: "Atención", tone: "warning" }, GREEN: { label: "OK", tone: "success" }, GRAY: { label: "Sin datos", tone: "muted" } } as const;
const demand = { HIGH: "Rotación alta", MEDIUM: "Rotación media", LOW: "Rotación baja" } as const;
const movementType = { IN: { label: "Entrada", tone: "success" }, OUT: { label: "Salida", tone: "danger" }, ADJUSTMENT: { label: "Ajuste", tone: "warning" } } as const;
const dateTime = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short", hourCycle: "h23" });
const number = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? "Sin datos" : n.toLocaleString("es-AR", { maximumFractionDigits: 2 });
const daily = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? "Sin datos" : `${number(n)} / día`;

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <div className="min-w-0 space-y-1"><dt className="text-xs font-medium text-muted-foreground">{title}</dt><dd className="break-words text-sm leading-5">{children}</dd></div>;
}
function Value({ value }: { value?: string | null }) { return <>{value || "—"}</>; }

type DetailProps = {
  stock?: StockRow;
  movement?: Movement;
  onClose: () => void;
  onViewMovements?: () => void;
  onViewStock?: () => void;
  onCreateMovement?: () => void;
};

/** Read-only facts from the already authorized list response. Never infers a historical stock balance from today's balance. */
export function StockRecordDialog({ stock, movement, onClose, onViewMovements, onViewStock, onCreateMovement }: DetailProps) {
  if (!stock && !movement) return null;
  const state = stock ? health[stock.health] : movement ? movementType[movement.type] : null;
  return <EntityDialog open onOpenChange={next => { if (!next) onClose(); }} title={stock ? "Detalle de existencias" : "Detalle del movimiento"} description={stock?.item_name ?? movement?.items?.name ?? "Producto no disponible"} contentClassName="sm:max-w-xl" focusHeading mobileFullScreen
    footer={<div className="flex w-full flex-wrap justify-end gap-2"><Button variant="outline" className="max-sm:flex-1" onClick={onClose}>Cerrar</Button>{onViewStock && <Button variant="outline" className="max-sm:flex-1" onClick={onViewStock}>Ver existencias</Button>}{onViewMovements && <Button variant="outline" className="max-sm:flex-1" onClick={onViewMovements}>Ver movimientos</Button>}{onCreateMovement && <Button className="max-sm:w-full" onClick={onCreateMovement}>Nuevo movimiento</Button>}</div>}>
    {stock ? <>
      <div className="rounded-md border bg-muted/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-medium text-muted-foreground">Existencia actual</p>{state && <StatusBadge tone={state.tone}>{state.label}</StatusBadge>}</div>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{formatStockQuantity(stock.total, stock.item_unit)} <span className="text-sm font-medium">{stock.item_unit}</span></p>
        <p className="mt-1 text-xs text-muted-foreground">Saldo consultado en esta pantalla.</p>
      </div>
      <h3 className="mt-4 text-sm font-semibold">Producto</h3>
      <dl className="mt-2 grid grid-cols-2 gap-3 rounded-md border p-3">
        <Field title="SKU"><Value value={stock.item_sku}/></Field><Field title="Unidad"><Value value={stock.item_unit}/></Field>
        {stock.item_brand && <Field title="Marca">{stock.item_brand}</Field>}{stock.item_model && <Field title="Modelo">{stock.item_model}</Field>}
        {stock.item_supplier && <Field title="Proveedor">{stock.item_supplier}</Field>}{stock.item_category && <Field title="Categoría">{stock.item_category}</Field>}
        {stock.item_attributes && <div className="col-span-2"><Field title="Atributos">{stock.item_attributes}</Field></div>}
      </dl>
      <h3 className="mt-4 text-sm font-semibold">Rotación y cobertura</h3>
      <dl className="mt-2 grid grid-cols-2 gap-3 rounded-md border p-3">
        <Field title="Demanda">{demand[stock.demand_profile]}</Field>
        <Field title="Cobertura">{stock.low_rotation ? stock.months_of_cover_low_rotation == null ? "Sin consumo" : number(stock.months_of_cover_low_rotation) + " meses" : stock.days_of_cover == null ? "Sin consumo" : number(stock.days_of_cover) + " días"}</Field>
        <Field title="Salidas promedio · 30 días">{daily(stock.avg_daily_out_30d)}</Field><Field title="Salidas promedio · 90 días">{daily(stock.avg_daily_out_90d)}</Field>
        <Field title="Salidas promedio · 365 días">{daily(stock.avg_daily_out_365d)}</Field><Field title="Demanda mensual estimada">{number(stock.demand_monthly_estimate)}</Field>
      </dl>
    </> : movement ? <>
      <div className="rounded-md border bg-muted/20 p-4">
        <div className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Cantidad registrada</p>{state && <StatusBadge tone={state.tone}>{state.label}</StatusBadge>}</div>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{formatStockQuantity(movement.quantity, movement.items?.unit ?? null)} <span className="text-sm font-medium">{movement.items?.unit ?? ""}</span></p>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 rounded-md border p-3">
        <Field title="Fecha y hora">{dateTime.format(new Date(movement.created_at))}</Field><Field title="Usuario">{movement.created_by_name ?? "Sistema"}</Field>
        <Field title="SKU"><Value value={movement.items?.sku}/></Field>{movement.items?.brand && <Field title="Marca">{movement.items.brand}</Field>}
        {movement.items?.model && <Field title="Modelo">{movement.items.model}</Field>}
        {movement.items?.attributes && <div className="col-span-2"><Field title="Atributos">{movement.items.attributes}</Field></div>}
        <div className="col-span-2"><Field title="Referencia">{movement.reference || "Sin referencia"}</Field></div>
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">El historial conserva la cantidad registrada. La existencia actual se consulta por separado.</p>
    </> : null}
  </EntityDialog>;
}
