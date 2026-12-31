import type { ServiceDocumentLine } from "./types";

export function roundServiceAmount(value: number, places = 2) {
  const factor = 10 ** places;
  return Math.round((value + Number.EPSILON * Math.max(1, Math.abs(value))) * factor) / factor;
}

function nonnegative(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** An explicitly supplied zero is a value, not an absent price. Retain older
 * imported explicit totals only when at least one input remains unspecified. */
export function calculateServiceLineTotal(line: ServiceDocumentLine) {
  if (line.line_type && line.line_type !== "ITEM") return 0;
  if (nonnegative(line.quantity) && nonnegative(line.unit_price)) {
    const quantityMillis = Math.round(roundServiceAmount(line.quantity, 3) * 1000);
    const priceCents = Math.round(roundServiceAmount(line.unit_price) * 100);
    return Math.round(quantityMillis * priceCents / 1000) / 100;
  }
  if (line.quantity != null && !nonnegative(line.quantity) || line.unit_price != null && !nonnegative(line.unit_price)) return 0;
  return nonnegative(line.line_total) ? roundServiceAmount(line.line_total) : 0;
}

export function applyServiceLinePatch(line: ServiceDocumentLine, patch: Partial<ServiceDocumentLine>) {
  const changedPricing = Object.prototype.hasOwnProperty.call(patch, "quantity") || Object.prototype.hasOwnProperty.call(patch, "unit_price");
  const next = { ...line, ...patch, ...(changedPricing ? { line_total: 0 } : {}) };
  return { ...next, line_total: calculateServiceLineTotal(next) };
}

export function validateAndNormalizeServiceLine(line: ServiceDocumentLine, index: number, globalTotal: boolean): ServiceDocumentLine {
  const heading = line.line_type && line.line_type !== "ITEM";
  const label = `Línea ${index + 1}`;
  if (!heading && line.quantity != null && !nonnegative(line.quantity)) throw new Error(`${label}: ingresá una cantidad válida.`);
  if (!heading && !globalTotal && line.unit_price != null && !nonnegative(line.unit_price)) throw new Error(`${label}: ingresá un precio unitario válido.`);
  if (!heading && !globalTotal && !nonnegative(line.line_total)) throw new Error(`${label}: ingresá un importe válido.`);
  const normalized: ServiceDocumentLine = {
    ...line,
    quantity: heading || line.quantity == null ? null : roundServiceAmount(line.quantity, 3),
    unit_price: heading || globalTotal || line.unit_price == null ? null : roundServiceAmount(line.unit_price),
    line_total: heading || globalTotal ? 0 : calculateServiceLineTotal(line),
  };
  return normalized;
}
