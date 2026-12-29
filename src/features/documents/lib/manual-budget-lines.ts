import { EMPTY_LINE } from "../constants";
import type { DocumentFormState, LineDraft } from "../types";
import { normalizeSaleUnit, SALE_UNIT_OPTIONS, validateSaleQuantity } from "@/lib/stock-quantity";

export const MANUAL_BUDGET_DESCRIPTION_LIMIT = 1000;
export const MANUAL_BUDGET_LINE_LIMIT = 500;
export const MANUAL_PRICE_LIST_VALUE = "__manual_budget__";

export function createManualBudgetLine(description = ""): LineDraft {
  return { ...EMPTY_LINE, description: description.trim().slice(0, MANUAL_BUDGET_DESCRIPTION_LIMIT) };
}

export function validateDraftDocumentLines(
  lines: LineDraft[],
  draft: Pick<DocumentFormState, "doc_type" | "price_list_id">,
) {
  if (!lines.length) throw new Error("Agrega al menos una linea valida");
  if (!draft.price_list_id && draft.doc_type !== "PRESUPUESTO") {
    throw new Error("Selecciona una lista de precios para cargar productos");
  }
  const manualCount = lines.filter(line => !line.item_id).length;
  if (manualCount > MANUAL_BUDGET_LINE_LIMIT) throw new Error(`El presupuesto admite hasta ${MANUAL_BUDGET_LINE_LIMIT} líneas manuales`);

  for (const [index, line] of lines.entries()) {
    const label = `Línea ${index + 1}`;
    if (!line.description.trim()) throw new Error(`${label}: ingresá una descripción`);
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) throw new Error(`${label}: ingresá una cantidad mayor a cero`);
    if (!Number.isFinite(line.unit_price) || line.unit_price < 0) throw new Error(`${label}: ingresá un precio válido`);
    validateSaleQuantity(line.quantity, line.unit);
    if (!line.item_id) {
      if (draft.doc_type !== "PRESUPUESTO") throw new Error("Los remitos y devoluciones requieren productos vinculados al catálogo");
      if (line.description.trim().length > MANUAL_BUDGET_DESCRIPTION_LIMIT) {
        throw new Error(`${label}: la descripción supera ${MANUAL_BUDGET_DESCRIPTION_LIMIT} caracteres`);
      }
      const unit = normalizeSaleUnit(line.unit);
      if (!(SALE_UNIT_OPTIONS as readonly string[]).includes(unit)) throw new Error(`${label}: seleccioná una unidad válida`);
      if (Math.abs(line.unit_price * 100 - Math.round(line.unit_price * 100)) > 0.00001) {
        throw new Error(`${label}: el precio admite hasta dos decimales`);
      }
      if (Math.abs(line.quantity * 1000 - Math.round(line.quantity * 1000)) > 0.00001) {
        throw new Error(`${label}: la cantidad admite hasta tres decimales`);
      }
    } else if (!draft.price_list_id) {
      throw new Error("Seleccioná una lista de precios para vincular productos del catálogo");
    }
  }
  return lines;
}

/** Prevent a stale draft from assigning its quantity to a different sale unit. */
export function validateCatalogLineUnits(lines: LineDraft[], items: ReadonlyArray<{ id: string; unit?: string | null }>) {
  const byId = new Map(items.map(item => [item.id, item]));
  for (const [index, line] of lines.entries()) {
    if (!line.item_id) continue;
    const item = byId.get(line.item_id);
    if (!item) throw new Error(`Línea ${index + 1}: el producto no está disponible en el catálogo. Revisá la línea antes de guardar.`);
    const unit = normalizeSaleUnit(item.unit || "un");
    if (normalizeSaleUnit(line.unit) !== unit) {
      throw new Error(`Línea ${index + 1}: la unidad del catálogo cambió a ${unit}. Quitá y volvé a agregar el producto verificando cantidad y precio.`);
    }
  }
}

export function validateManualLineCatalogLink(line: LineDraft, itemUnit: string | null | undefined) {
  const unit = normalizeSaleUnit(itemUnit || "un");
  if (normalizeSaleUnit(line.unit) !== unit) {
    throw new Error(`El producto del catálogo utiliza ${unit}. Ajustá la unidad y verificá la cantidad antes de vincularlo.`);
  }
  validateSaleQuantity(line.quantity, unit);
}


// Quantities and unit prices are stored as numeric(14,3) and numeric(14,2).
// In a quote containing free-text rows, sum the exact displayed/persisted line cents.
export function roundQuotedQuantity(quantity: number) {
  return Math.round((quantity + Number.EPSILON * Math.max(1, Math.abs(quantity))) * 1000) / 1000;
}
export function roundQuotedPrice(price: number) {
  return Math.round((price + Number.EPSILON * Math.max(1, Math.abs(price))) * 100) / 100;
}
export function quotedLineTotal(line: Pick<LineDraft, "quantity" | "unit_price">) {
  const quantityMillis = Math.round(roundQuotedQuantity(line.quantity) * 1000);
  const unitPriceCents = Math.round(roundQuotedPrice(line.unit_price) * 100);
  return Math.round(quantityMillis * unitPriceCents / 1000) / 100;
}
export function quotedLinesTotal(lines: Pick<LineDraft, "quantity" | "unit_price">[]) {
  return lines.reduce((cents, line) => cents + Math.round(quotedLineTotal(line) * 100), 0) / 100;
}
