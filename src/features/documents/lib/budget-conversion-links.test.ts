import { describe, expect, it, vi } from "vitest";
import { buildBudgetConversionLinks, type BudgetConversionLine } from "./budget-conversion-links";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const manual: BudgetConversionLine = {
  id: "line-1", item_id: null, description: "Internet product", sku_snapshot: null, unit: "un",
  quantity: 2, unit_price: 121, line_total: 242,
};
const item = { id: "item-1", sku: "SKU-1", name: "Catálogo", unit: "un" };
describe("explicit conversion links", () => {
  it("returns only links for previously unlinked lines without changing source amounts", () => {
    const linked = { ...manual, id: "line-2", item_id: item.id };
    const input = [manual, linked];
    expect(buildBudgetConversionLinks(input, { "line-1": item.id }, [item])).toEqual([{ line_id: "line-1", item_id: item.id }]);
    expect(input).toEqual([manual, linked]);
  });
  it("requires every manual and previously linked row to resolve to an active list item", () => {
    expect(() => buildBudgetConversionLinks([manual], {}, [item])).toThrow(/Seleccioná/);
    expect(() => buildBudgetConversionLinks([{ ...manual, item_id: "missing" }], {}, [item])).toThrow(/Seleccioná/);
  });
  it("rejects unit and integer mismatch rather than changing quoted quantity", () => {
    expect(() => buildBudgetConversionLinks([manual], { "line-1": item.id }, [{ ...item, unit: "m" }])).toThrow(/unidad/);
    expect(() => buildBudgetConversionLinks([{ ...manual, quantity: 1.5 }], { "line-1": item.id }, [item])).toThrow(/cantidad/);
  });
});
