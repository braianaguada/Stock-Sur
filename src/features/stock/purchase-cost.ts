import type { StockMovementForm } from "./types";
import { parsePriceDraft } from "@/features/price-lists/utils";

export function isPositiveIngress(form: Pick<StockMovementForm, "type" | "adjustment_direction">) {
  return form.type === "IN" || (form.type === "ADJUSTMENT" && form.adjustment_direction === "ADD");
}

/** Cost is a manual ARS purchase snapshot, never the current base/sale price. */
export function purchaseCostFields(form: StockMovementForm) {
  if (!isPositiveIngress(form)) return { unit_cost_ars: null, purchase_supplier: null };
  const raw = form.unit_cost_ars?.trim() ?? "";
  const cost = raw ? parsePriceDraft(raw) : null;
  if (raw && cost === null) throw new Error("El costo unitario debe ser un número válido mayor o igual a cero.");
  return { unit_cost_ars: cost, purchase_supplier: form.purchase_supplier?.trim() || null };
}

/** Ordinary movements omit the new optional fields; outgoing movements never carry a purchase cost. */
export function optionalPurchaseCostFields(form: StockMovementForm) {
  const fields = purchaseCostFields(form);
  return fields.unit_cost_ars !== null || fields.purchase_supplier !== null ? fields : {};
}
