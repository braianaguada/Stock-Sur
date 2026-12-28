import type { CatalogPageItem } from "./catalog-page";
import type { ItemOperationalMeta } from "./types";
import { supabase } from "@/integrations/supabase/client";
import { validateSaleQuantity } from "@/lib/stock-quantity";
import { getOperationalPrice } from "@/features/pricing/operational-price";
import { calculateGrossMargin } from "@/features/price-lists/margin";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";

export type ItemListSnapshot = {
  price_list_id: string;
  calculated_price: number;
  base_cost: number;
  final_price_override: number | null;
  manual_price_enabled: boolean;
  manual_price_note: string | null;
  needs_recalculation: boolean;
  price_lists: { name: string; flete_pct: number; utilidad_pct: number; impuesto_pct: number };
};

export function previewListPrice(row: ItemListSnapshot, cost: number, config: PriceRoundingConfig) {
  const list = row.price_lists;
  const formula = Math.round(cost * (1 + list.flete_pct / 100) * (1 + list.utilidad_pct / 100) * (1 + list.impuesto_pct / 100) * 100) / 100;
  const effective = getOperationalPrice({ calculatedPrice: formula, manualOverridePrice: row.final_price_override, manualPriceEnabled: row.manual_price_enabled, config });
  return {
    formula,
    effective: effective.price,
    margin: calculateGrossMargin({ baseCost: cost, grossPrice: effective.price, freightPct: list.flete_pct, taxPct: list.impuesto_pct }),
    isManual: effective.isProductOverride,
  };
}

// Keep the client-generated movement id across ambiguous network failures.
// The existing unique primary key makes retries safe without a new schema.
export type StockEntryAttempt = { id: string; companyId: string; itemId: string; userId: string; quantity: number };

export async function registerItemStockEntry(attempt: StockEntryAttempt, unit: string) {
  if (attempt.quantity <= 0) throw new Error("Ingresá una cantidad positiva");
  validateSaleQuantity(attempt.quantity, unit);
  const matches = async () => {
    const { data, error } = await supabase.from("stock_movements")
      .select("id, item_id, company_id, quantity, type, created_by")
      .eq("company_id", attempt.companyId).eq("id", attempt.id).maybeSingle();
    if (error) throw error;
    if (!data) return false;
    if (data.item_id !== attempt.itemId || data.type !== "IN" || Number(data.quantity) !== attempt.quantity || data.created_by !== attempt.userId) {
      throw new Error("La operación existente no coincide. Revisá sus movimientos.");
    }
    return true;
  };
  if (await matches()) return;
  const { error } = await supabase.from("stock_movements").insert({
    id: attempt.id, company_id: attempt.companyId, item_id: attempt.itemId,
    type: "IN", quantity: attempt.quantity, created_by: attempt.userId, reference: "Entrada desde ficha de ítem",
  });
  if (error && !await matches()) throw error;
}


/** Never report a gross-price margin as if it were a margin net of IVA. */
export function catalogOperationalMeta(item: CatalogPageItem, config: PriceRoundingConfig): ItemOperationalMeta {
  const hasPrice = item.main_price_original !== null || (item.main_price_manual_enabled && item.main_price_override != null);
  const operational = getOperationalPrice({
    calculatedPrice: item.main_price_original, manualOverridePrice: item.main_price_override,
    manualPriceEnabled: item.main_price_manual_enabled, config,
  });
  const hasMetadata = item.main_price_freight_pct != null && item.main_price_tax_pct != null && item.main_price_pending != null;
  const price = hasMetadata && hasPrice ? operational.price : null;
  return {
    stock: item.stock, base_cost: item.base_cost,
    main_price: price, main_price_original: item.main_price_original, main_price_list_name: item.main_price_list_name,
    main_price_source: hasMetadata ? (operational.isProductOverride ? "Particular" : "Fórmula") : undefined,
    main_price_pending: item.main_price_pending,
    main_price_unverified: !hasMetadata && item.main_price_list_name !== null,
    margin_pct: hasMetadata && price !== null && item.base_cost != null && !item.main_price_pending
      ? calculateGrossMargin({ baseCost: item.base_cost, grossPrice: price, freightPct: item.main_price_freight_pct, taxPct: item.main_price_tax_pct })
      : null,
  };
}
