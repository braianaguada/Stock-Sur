import type { CatalogPageItem } from "./catalog-page";
import type { ItemOperationalMeta } from "./types";
import { supabase } from "@/integrations/supabase/client";
import { validateSaleQuantity } from "@/lib/stock-quantity";
import { getOperationalPrice } from "@/features/pricing/operational-price";
import { calculateGrossMargin, knownBaseCost } from "@/features/price-lists/margin";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";

export type ItemListSnapshot = {
  price_list_id: string;
  calculated_price: number;
  base_cost: number;
  cost_known?: boolean | null;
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
    margin: calculateGrossMargin({ baseCost: cost, baseCostKnown: true, grossPrice: effective.price, freightPct: list.flete_pct, taxPct: list.impuesto_pct }),
    isManual: effective.isProductOverride,
  };
}

// Keep the client-generated movement id across ambiguous network failures.
// The RPC validates identity and permissions and preserves the FIFO trigger.
export type StockEntryAttempt = { id: string; companyId: string; itemId: string; userId: string; quantity: number; version?:2;unitCostArs?:number|null;supplierId?:string|null;supplierName?:string;costUnknownConfirmed?:boolean };

export function validateStockEntryAttempt(attempt:StockEntryAttempt,unit:string){
  if(!Number.isFinite(attempt.quantity)||attempt.quantity<=0||attempt.quantity>1e15)throw new Error("Ingresá una cantidad positiva");
  validateSaleQuantity(attempt.quantity,unit);
  if(attempt.version===2){
    const cost=attempt.unitCostArs;
    if(cost===undefined||(cost!==null&&(!Number.isFinite(cost)||cost<0||cost>1e15)))throw new Error("Ingresá un costo unitario neto válido.");
    if(cost===null&&attempt.costUnknownConfirmed!==true)throw new Error("Confirmá expresamente que esta entrada queda sin costo real.");
  }
}
export function recoverStockEntryAttempt(raw:string|null,scope:{companyId:string;itemId:string;userId:string}):StockEntryAttempt|null{
  if(!raw)return null;
  const candidate=JSON.parse(raw) as StockEntryAttempt|null;
  if(!candidate||typeof candidate.id!=="string"||!candidate.id||candidate.companyId!==scope.companyId||candidate.itemId!==scope.itemId||candidate.userId!==scope.userId||!Number.isFinite(candidate.quantity)||candidate.quantity<=0)throw new Error("No se pudo recuperar la entrada previa.");
  if(candidate.version!==undefined&&candidate.version!==2)throw new Error("Versión de entrada no disponible.");
  if(candidate.version===2&&(candidate.unitCostArs===undefined||candidate.supplierId===undefined||typeof candidate.costUnknownConfirmed!=="boolean"))throw new Error("La entrada anterior está incompleta.");
  return candidate;
}
export async function registerItemStockEntry(attempt: StockEntryAttempt, unit: string) {
  validateStockEntryAttempt(attempt,unit);
  const args={p_company_id:attempt.companyId,p_item_id:attempt.itemId,p_operation_id:attempt.id,p_quantity:attempt.quantity};
  // Only recover a pre-v2 attempt through the old endpoint. New entries never
  // downgrade after an ambiguous response or omit the chosen cost/supplier.
  const modernRpc=supabase.rpc.bind(supabase) as unknown as (name:string,args:Record<string,unknown>)=>Promise<{data:Record<string,unknown>|null;error:unknown}>;
  const {data,error}=attempt.version===2
    ?await modernRpc("register_item_stock_entry_atomic_v2",{...args,p_unit_cost_ars:attempt.unitCostArs,p_supplier_id:attempt.supplierId,p_cost_unknown_confirmed:attempt.costUnknownConfirmed})
    :await supabase.rpc("register_item_stock_entry_atomic",args);
  if (error) throw error;
  if (!data || data.id !== attempt.id || data.company_id !== attempt.companyId
      || data.item_id !== attempt.itemId || Number(data.quantity) !== attempt.quantity
      || data.created_by !== attempt.userId || data.type !== "IN" || (attempt.version===2&&(data.unit_cost_ars===null?null:Number(data.unit_cost_ars))!==attempt.unitCostArs)) {
    throw new Error("La operación existente no coincide. Revisá sus movimientos.");
  }
}


/** Never report a gross-price margin as if it were a margin net of IVA. */
export function catalogOperationalMeta(item: CatalogPageItem, config: PriceRoundingConfig): ItemOperationalMeta {
  const base = knownBaseCost(item.base_cost, item.cost_known);
  const hasPrice = item.main_price_original !== null || (item.main_price_manual_enabled && item.main_price_override != null);
  const operational = getOperationalPrice({
    calculatedPrice: item.main_price_original, manualOverridePrice: item.main_price_override,
    manualPriceEnabled: item.main_price_manual_enabled, config,
  });
  const hasMetadata = item.main_price_freight_pct != null && item.main_price_tax_pct != null && item.main_price_pending != null;
  const price = hasMetadata && hasPrice && (operational.isProductOverride || (base !== null && !item.main_price_pending && operational.price > 0)) ? operational.price : null;
  return {
    stock: item.stock, base_cost: base,
    main_price: price, main_price_original: item.main_price_original, main_price_list_name: item.main_price_list_name,
    main_price_source: hasMetadata ? (operational.isProductOverride ? "Particular" : "Fórmula") : undefined,
    main_price_pending: item.main_price_pending,
    main_price_unverified: !hasMetadata && item.main_price_list_name !== null,
    margin_pct: hasMetadata && price !== null && base != null && (!item.main_price_pending || operational.isProductOverride)
      ? calculateGrossMargin({ baseCost: base, baseCostKnown: true, grossPrice: price, freightPct: item.main_price_freight_pct, taxPct: item.main_price_tax_pct })
      : null,
  };
}
