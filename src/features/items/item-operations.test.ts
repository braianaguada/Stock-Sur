import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalogOperationalMeta, previewListPrice, registerItemStockEntry, type ItemListSnapshot, type StockEntryAttempt } from "./item-operations";
import type { CatalogPageItem } from "./catalog-page";
import { parsePriceDraft, parseNonNegative } from "@/features/price-lists/utils";

const mocks = vi.hoisted(() => ({ from: vi.fn(), lookup: vi.fn(), insert: vi.fn(), eq: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));

const row: ItemListSnapshot = {
  price_list_id: "list", calculated_price: 20630.5, base_cost: 10000,
  final_price_override: null, manual_price_enabled: false, manual_price_note: null, needs_recalculation: false,
  price_lists: { name: "Consumidor Final", flete_pct: 10, utilidad_pct: 55, impuesto_pct: 21 },
};
const rounding = { enabled: true, increment: 500 };
const base = { stock: 2, base_cost: 10000, main_price_original: 20630.5, main_price_list_name: "Consumidor Final", main_price_freight_pct: 10, main_price_tax_pct: 21, main_price_pending: false } as CatalogPageItem;
const attempt: StockEntryAttempt = { id: "operation", companyId: "company", itemId: "item", userId: "actor", quantity: 3 };

describe("operational price and cost previews", () => {
  it("rounds the projected formula and uses net margins including freight and VAT", () => {
    expect(previewListPrice(row, 10000, rounding)).toMatchObject({ formula: 20630.5, effective: 20500 });
    expect(previewListPrice(row, 10000, rounding).margin).toBeCloseTo(35.07, 1);
    expect(catalogOperationalMeta(base, rounding).margin_pct).toBeCloseTo(35.07, 1);
  });
  it("protects a manual price and never rounds it", () => {
    const manual = { ...row, manual_price_enabled: true, final_price_override: 19900 };
    expect(previewListPrice(manual, 12000, rounding)).toMatchObject({ effective: 19900, isManual: true });
    expect(catalogOperationalMeta({ ...base, main_price_manual_enabled: true, main_price_override: 19900 }, rounding).main_price).toBe(19900);
  });
  it("does not report a margin from legacy or pending metadata", () => {
    expect(catalogOperationalMeta({ ...base, main_price_tax_pct: undefined }, rounding)).toMatchObject({ main_price: null, margin_pct: null, main_price_unverified: true });
    expect(catalogOperationalMeta({ ...base, main_price_pending: true }, rounding).margin_pct).toBeNull();
  });
  it("distinguishes an empty cost from deliberate zero", () => {
    expect(parsePriceDraft(" ")).toBeNull();
    expect(parsePriceDraft("0")).toBe(0);
    expect(parsePriceDraft("-4")).toBeNull();
    expect(parsePriceDraft("2,5")).toBe(2.5);
    expect(parseNonNegative("", 10)).toBe(10);
  });
});

describe("item stock entry idempotency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const builder = { select: () => builder, eq: (...args: unknown[]) => { mocks.eq(...args); return builder; }, maybeSingle: mocks.lookup, insert: mocks.insert };
    mocks.from.mockReturnValue(builder);
  });
  const found = { data: { id: "operation", item_id: "item", company_id: "company", created_by: "actor", quantity: 3, type: "IN" }, error: null };
  it("does not insert a movement twice when retry finds the same id", async () => {
    mocks.lookup.mockResolvedValue(found);
    await registerItemStockEntry(attempt, "un");
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.eq).toHaveBeenCalledWith("company_id", "company");
  });
  it("recovers a lost response after commit by matching the id and payload", async () => {
    mocks.lookup.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce(found);
    mocks.insert.mockResolvedValue({ error: new Error("network") });
    await registerItemStockEntry(attempt, "un");
    expect(mocks.insert).toHaveBeenCalledOnce();
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ id: attempt.id, company_id: attempt.companyId, quantity: 3, type: "IN" }));
  });
  it("rejects a conflicting id and invalid quantity rather than inserting", async () => {
    mocks.lookup.mockResolvedValue({ ...found, data: { ...found.data, quantity: 1 } });
    await expect(registerItemStockEntry(attempt, "un")).rejects.toThrow("no coincide");
    await expect(registerItemStockEntry({ ...attempt, quantity: 1.5 }, "un")).rejects.toThrow("unidad entera");
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
