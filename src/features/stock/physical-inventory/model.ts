import { z } from "zod";
import { normalizeSaleUnit } from "@/lib/stock-quantity";

const status = z.enum(["DRAFT", "APPLIED", "CANCELLED"]);
const numeric = z.string().regex(/^-?\d+(\.\d+)?$/);
const base = z.object({
  id: z.string().uuid(), title: z.string(), blind: z.boolean(), status,
  revision: z.number().int().nonnegative(), created_at: z.string(), updated_at: z.string(),
  closed_at: z.string().nullable(),
});
export const inventoryListSchema = z.object({
  items: z.array(base.extend({ total: z.number().int().nonnegative(), counted: z.number().int().nonnegative() })),
  total: z.number().int().nonnegative(), page: z.number().int().positive(),
});
export const inventoryLineSchema = z.object({
  item_id: z.string().uuid(), item_name: z.string(), item_sku: z.string(), unit: z.string(),
  baseline_quantity: numeric, counted_quantity: numeric.nullable(), difference: numeric.nullable(),
  counted_at: z.string().nullable(), baseline_at: z.string(), stale: z.boolean(),
  item_available: z.boolean(), movement_id: z.string().uuid().nullable(),
});
export const inventoryDetailSchema = base.extend({ reason: z.string().nullable(), lines: z.array(inventoryLineSchema) });
export const appliedSchema = z.object({ adjusted: z.number().int().nonnegative(), already_applied: z.boolean() });
export type InventoryDetail = z.infer<typeof inventoryDetailSchema>;
export type InventoryLine = z.infer<typeof inventoryLineSchema>;
export type InventoryStatus = z.infer<typeof status>;

export const INVENTORY_MAX_ITEMS = 200;
export const inventoryStatusLabels: Record<InventoryStatus, string> = {
  DRAFT: "Borrador", APPLIED: "Aplicado", CANCELLED: "Cancelado",
};

/** Keep decimal text intact; do not round counts or merge zero with absent. */
export function parseCountInput(value: string, unit: string): string | null {
  const text = value.trim().replace(",", ".");
  if (!text) return null;
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(text)) {
    throw new Error("Ingresá un número no negativo, con hasta 6 decimales.");
  }
  if (normalizeSaleUnit(unit) === "un" && /\.\d*[1-9]/.test(text)) {
    throw new Error("Para este producto ingresá unidades enteras.");
  }
  return text;
}

export function formatQuantityText(value: string | null) {
  if (value === null) return "Sin contar";
  const [integer, fraction] = value.split(".");
  const whole = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return fraction?.replace(/0+$/, "") ? whole + "," + fraction.replace(/0+$/, "") : whole;
}

export function isDifferent(line: Pick<InventoryLine, "difference">) {
  return line.difference !== null && !/^-?0+(\.0+)?$/.test(line.difference);
}

export function inventoryProgress(lines: InventoryLine[]) {
  const counted = lines.filter(line => line.counted_quantity !== null).length;
  return {
    total: lines.length, counted, missing: lines.length - counted,
    differences: lines.filter(isDifferent).length,
    stale: lines.filter(line => line.stale).length,
    ready: lines.length > 0 && counted === lines.length && !lines.some(line => line.stale),
  };
}

export function exactSku<T extends { item_sku?: string | null }>(rows: T[], value: string) {
  const text = value.trim().toLocaleLowerCase("es-AR");
  if (!text) return null;
  const matches = rows.filter(row => row.item_sku?.trim().toLocaleLowerCase("es-AR") === text);
  return matches.length === 1 ? matches[0] : null;
}
