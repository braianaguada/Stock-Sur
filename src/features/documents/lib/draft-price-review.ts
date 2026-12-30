import { buildDocumentLineFromItem, type DocumentLineItem } from "./buildDocumentLineFromItem";
import { normalizeSaleUnit } from "@/lib/stock-quantity";
import { roundPrice, type PriceRoundingConfig } from "@/features/pricing/rounding";
import { quotedLinesTotal, roundQuotedPrice } from "./manual-budget-lines";
import type { LineDraft, PriceListItemRow } from "../types";

type LivePriceRow = PriceListItemRow & { needs_recalculation?: boolean };

/** A valid product override is independent of a pending formula. Zero is a
 * legitimate explicit price; absent/non-finite data is not. */
export function hasVerifiedCatalogPrice(row: LivePriceRow | undefined) {
  if (!row || !row.is_active) return false;
  const override = row.final_price_override;
  if (row.manual_price_enabled) return typeof override === "number" && Number.isFinite(override) && override >= 0;
  return !row.needs_recalculation && typeof row.base_cost === "number" && Number.isFinite(row.base_cost) && row.base_cost >= 0 &&
    typeof row.calculated_price === "number" && Number.isFinite(row.calculated_price) && row.calculated_price >= 0;
}

export type DraftPriceChange = { index: number; before: LineDraft; current: LineDraft };
export type DraftPriceReview = { changes: DraftPriceChange[]; blocked: string[]; beforeTotal: number; currentTotal: number };

export function inspectDraftPricing(input: {
  lines: LineDraft[];
  items: ReadonlyMap<string, DocumentLineItem>;
  prices: ReadonlyMap<string, LivePriceRow>;
  rounding: PriceRoundingConfig;
  ready: boolean;
}): DraftPriceReview {
  const changes: DraftPriceChange[] = [];
  const blocked: string[] = [];
  if (!input.ready && input.lines.some(line => line.item_id)) {
    return { changes, blocked: ["Estamos verificando los productos y precios de la lista."], beforeTotal: quotedLinesTotal(input.lines), currentTotal: quotedLinesTotal(input.lines) };
  }
  for (const [index, line] of input.lines.entries()) {
    if (!line.item_id) continue;
    const item = input.items.get(line.item_id);
    const row = input.prices.get(line.item_id);
    if (!item || normalizeSaleUnit(item.unit || "un") !== normalizeSaleUnit(line.unit)) {
      blocked.push(`Línea ${index + 1}: ${line.description} no está disponible con la unidad cotizada.`);
      continue;
    }
    if (!hasVerifiedCatalogPrice(row) || (line.pricing_mode === "MANUAL_MARGIN" && (row?.needs_recalculation || row?.base_cost == null))) {
      blocked.push(`Línea ${index + 1}: ${line.description} no tiene un precio confirmado en la lista elegida.`);
      continue;
    }
    if (line.pricing_mode === "MANUAL_PRICE") continue;
    const current = buildDocumentLineFromItem({
      item, quantity: line.quantity, currentLine: line, priceListRow: row,
      applyRounding: price => roundPrice(price, input.rounding),
    });
    if (roundQuotedPrice(current.unit_price) !== roundQuotedPrice(line.unit_price)) {
      changes.push({ index, before: line, current });
    }
  }
  const byIndex = new Map(changes.map(change => [change.index, change.current]));
  return { changes, blocked, beforeTotal: quotedLinesTotal(input.lines),
    currentTotal: quotedLinesTotal(input.lines.map((line,index) => byIndex.get(index) ?? line)) };
}

/** The operator decides explicitly; manual document prices, quantities and
 * descriptions are never replaced by a background query. */
export function applyDraftPriceChoice(lines: LineDraft[], review: DraftPriceReview,
  choice: "keep" | "update", actor: string | undefined, nowIso: string): LineDraft[] {
  if (review.blocked.length) return lines;
  const changes = new Map(review.changes.map(change => [change.index, change]));
  return lines.map((line,index) => {
    const change = changes.get(index);
    if (!change || line !== change.before) return line;
    if (choice === "update") return change.current;
    return { ...change.current, unit_price: line.unit_price, pricing_mode: "MANUAL_PRICE",
      manual_margin_pct: null, price_overridden_by: actor ?? null, price_overridden_at: nowIso };
  });
}
