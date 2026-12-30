import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalogOperationalMeta, previewListPrice, registerItemStockEntry, recoverStockEntryAttempt, type ItemListSnapshot, type StockEntryAttempt } from "./item-operations";
import type { CatalogPageItem } from "./catalog-page";
import { parsePriceDraft, parseNonNegative } from "@/features/price-lists/utils";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));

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
    expect(catalogOperationalMeta({ ...base, main_price_pending: true }, rounding)).toMatchObject({main_price:null,margin_pct:null});
  });
  it("uses confirmed zero for a positive particular, never an unknown default", () => {
    const manual = {...base,base_cost:0,main_price_manual_enabled:true,main_price_override:1210,main_price_pending:true};
    expect(catalogOperationalMeta({...manual,cost_known:true},rounding)).toMatchObject({base_cost:0,main_price:1210,margin_pct:100});
    expect(catalogOperationalMeta({...manual,cost_known:false},rounding)).toMatchObject({base_cost:null,main_price:1210,margin_pct:null});
    expect(catalogOperationalMeta({...base,base_cost:0,cost_known:false},rounding)).toMatchObject({base_cost:null,main_price:null,margin_pct:null});
    expect(previewListPrice({...row,manual_price_enabled:true,final_price_override:1210},0,rounding).margin).toBe(100);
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
  beforeEach(() => { vi.clearAllMocks(); });
  const found = { data: { id: "operation", item_id: "item", company_id: "company", created_by: "actor", quantity: 3, type: "IN" }, error: null };
  it("retries the same operation through the scoped RPC", async () => {
    mocks.rpc.mockResolvedValue(found);
    await registerItemStockEntry(attempt, "un");
    await registerItemStockEntry(attempt, "un");
    expect(mocks.rpc.mock.calls[0]).toEqual(mocks.rpc.mock.calls[1]);
    expect(mocks.rpc).toHaveBeenCalledWith("register_item_stock_entry_atomic", {p_company_id:"company",p_item_id:"item",p_operation_id:"operation",p_quantity:3});
  });
  it("uses v2 for a real zero-cost entry and preserves all arguments across a lost response",async()=>{
    const operation:StockEntryAttempt={...attempt,version:2,unitCostArs:0,supplierId:"supplier",costUnknownConfirmed:false};
    mocks.rpc.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({...found,data:{...found.data,unit_cost_ars:0,purchase_supplier:"Proveedor"}});
    await expect(registerItemStockEntry(operation,"un")).rejects.toThrow("network");
    await registerItemStockEntry(recoverStockEntryAttempt(JSON.stringify(operation),{companyId:"company",itemId:"item",userId:"actor"})!,"un");
    expect(mocks.rpc.mock.calls[0]).toEqual(mocks.rpc.mock.calls[1]);
    expect(mocks.rpc).toHaveBeenCalledWith("register_item_stock_entry_atomic_v2",{p_company_id:"company",p_item_id:"item",p_operation_id:"operation",p_quantity:3,p_unit_cost_ars:0,p_supplier_id:"supplier",p_cost_unknown_confirmed:false});
  });
  it("does not send an unknown v2 entry until explicitly confirmed",async()=>{
    const operation:StockEntryAttempt={...attempt,version:2,unitCostArs:null,supplierId:null,costUnknownConfirmed:false};
    await expect(registerItemStockEntry(operation,"un")).rejects.toThrow(/Confirmá/);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValueOnce({...found,data:{...found.data,unit_cost_ars:null}});
    await registerItemStockEntry({...operation,costUnknownConfirmed:true},"un");
    expect(mocks.rpc.mock.calls[0][0]).toBe("register_item_stock_entry_atomic_v2");
  });
  it("preserves the same ID after a lost response", async () => {
    mocks.rpc.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(found);
    await expect(registerItemStockEntry(attempt, "un")).rejects.toThrow("network");
    await registerItemStockEntry(attempt, "un");
    expect(mocks.rpc.mock.calls[0]).toEqual(mocks.rpc.mock.calls[1]);
  });
  it("rejects a conflicting id and invalid quantity without fallback", async () => {
    mocks.rpc.mockResolvedValue({ ...found, data: { ...found.data, quantity: 1 } });
    await expect(registerItemStockEntry(attempt, "un")).rejects.toThrow("no coincide");
    await expect(registerItemStockEntry({ ...attempt, quantity: 1.5 }, "un")).rejects.toThrow("unidad entera");
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});
