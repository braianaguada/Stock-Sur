import { supabase } from "@/integrations/supabase/client";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { normalizeSaleUnit } from "@/lib/stock-quantity";

export type BudgetConversionLine = {
  id: string;
  item_id: string | null;
  description: string;
  sku_snapshot: string | null;
  unit: string | null;
  quantity: number;
  unit_price: number;
  line_total: number;
};

export type BudgetConversionItem = {
  id: string;
  sku: string;
  name: string;
  unit: string | null;
};

export type BudgetConversionLink = { line_id: string; item_id: string };

export function buildBudgetConversionLinks(
  lines: BudgetConversionLine[],
  selectedByLine: Record<string, string>,
  availableItems: BudgetConversionItem[],
): BudgetConversionLink[] {
  if (!lines.length) throw new Error("El presupuesto no tiene líneas");
  const items = new Map(availableItems.map(item => [item.id, item]));
  const links: BudgetConversionLink[] = [];
  for (const line of lines) {
    const itemId = line.item_id ?? selectedByLine[line.id];
    const item = items.get(itemId);
    if (!item) throw new Error(`Seleccioná un producto activo de la lista para «${line.description}»`);
    const unit = normalizeSaleUnit(item.unit);
    if (!unit || unit !== normalizeSaleUnit(line.unit) || (unit === "un" && !Number.isInteger(Number(line.quantity)))) {
      throw new Error(`La unidad o cantidad de «${line.description}» no coincide con el catálogo`);
    }
    if (!line.item_id) links.push({ line_id: line.id, item_id: item.id });
  }
  return links;
}

export async function fetchBudgetConversionLines(documentId: string): Promise<BudgetConversionLine[]> {
  return fetchAllPages(() => supabase.from("document_lines")
    .select("id, item_id, description, sku_snapshot, unit, quantity, unit_price, line_total")
    .eq("document_id", documentId).order("line_order").order("id")) as Promise<BudgetConversionLine[]>;
}
