import type { ItemSearchFields } from "@/features/items/search";
import type { ProductCharacteristic } from "@/features/items/characteristics";

export type DocumentPickerItem = ItemSearchFields & {
  sku: string;
  characteristics_v2?: ProductCharacteristic[] | null;
  available_stock?: number;
  effective_price?: number | null;
  price_state?: "ready" | "pending" | "missing" | "unknown" | "manual";
  price_source?: "Fórmula" | "Particular" | null;
  price_list_name?: string | null;
  matched_alias?: string | null;
};

export function canPickDocumentItem(item: DocumentPickerItem, stockOnly = false, linkingManual = false) {
  // Older isolated consumers may omit state; actual document queries always supply it.
  if (item.price_state === undefined) return true;
  if (stockOnly && !linkingManual) return true;
  return item.price_state === "ready" && typeof item.effective_price === "number" &&
    Number.isFinite(item.effective_price) && item.effective_price >= 0;
}
