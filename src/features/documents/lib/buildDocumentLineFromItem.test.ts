import { describe, expect, it } from "vitest";
import { buildDocumentLineFromItem } from "./buildDocumentLineFromItem";
import type { LineDraft, PriceListItemRow } from "../types";

const item = {
  id: "item-1",
  sku: "SS-001",
  name: "Caño estructural",
  brand: "Stock Sur",
  model: "40x40",
  attributes: "2mm",
  unit: "un",
};

const priceRow: PriceListItemRow = {
  item_id: "item-1",
  is_active: true,
  base_cost: 1000,
  calculated_price: 1256.35,
  flete_pct: 5,
  utilidad_pct: 20,
  impuesto_pct: 21,
  final_price_override: null,
  items: item,
};

describe("buildDocumentLineFromItem", () => {
  it("builds the complete document line shape used by manual item selection", () => {
    const line = buildDocumentLineFromItem({
      item,
      quantity: 2,
      priceListRow: priceRow,
      priceByItem: new Map([["item-1", 1256.35]]),
      applyRounding: () => 1300,
      forceListPrice: true,
    });

    expect(line).toMatchObject({
      item_id: "item-1",
      sku_snapshot: "SS-001",
      description: "Caño estructural - Stock Sur | 40x40 | 2mm",
      unit: "un",
      quantity: 2,
      unit_price: 1300,
      pricing_mode: "LIST_PRICE",
      suggested_unit_price: 1300,
      unrounded_suggested_unit_price: 1256.35,
      base_cost_snapshot: 1000,
      list_flete_pct_snapshot: 5,
      list_utilidad_pct_snapshot: 20,
      list_impuesto_pct_snapshot: 21,
      manual_margin_pct: null,
      price_overridden_by: null,
      price_overridden_at: null,
    });
  });

  it("retains cost null for an explicit particular price instead of inventing a free cost",()=>{
    const line=buildDocumentLineFromItem({item,quantity:1,priceListRow:{...priceRow,base_cost:null,calculated_price:0,manual_price_enabled:true,final_price_override:157},applyRounding:x=>x,forceListPrice:true});
    expect(line).toMatchObject({unit_price:157,base_cost_snapshot:null});
  });

  it("preserves manual price mode when refreshing an existing line", () => {
    const currentLine: LineDraft = {
      item_id: "item-1",
      sku_snapshot: "SS-001",
      description: "Caño estructural",
      unit: "un",
      quantity: 1,
      unit_price: 1500,
      pricing_mode: "MANUAL_PRICE",
      suggested_unit_price: 1300,
      base_cost_snapshot: 1000,
      list_flete_pct_snapshot: 5,
      list_utilidad_pct_snapshot: 20,
      list_impuesto_pct_snapshot: 21,
      manual_margin_pct: null,
      price_overridden_by: "user-1",
      price_overridden_at: "2026-05-16T00:00:00.000Z",
    };

    const line = buildDocumentLineFromItem({
      item,
      quantity: 3,
      currentLine,
      priceListRow: priceRow,
      priceByItem: new Map([["item-1", 1256.35]]),
      applyRounding: () => 1300,
    });

    expect(line.quantity).toBe(3);
    expect(line.description).toBe(currentLine.description);
    expect(line.unit_price).toBe(1500);
    expect(line.pricing_mode).toBe("MANUAL_PRICE");
    expect(line.price_overridden_by).toBe("user-1");
  });
  it.each(["LIST_PRICE", "MANUAL_MARGIN", "MANUAL_PRICE"] as const)("preserves saved SKU, description and unit for %s on reload", pricing_mode => {
    const old = buildDocumentLineFromItem({ item, quantity: 1, priceListRow: priceRow, applyRounding: x => x, forceListPrice: true });
    const saved = { ...old, pricing_mode, sku_snapshot: "OLD-001", description: "Detalle acordado con el cliente", unit_price: 1520 };
    const loaded = JSON.parse(JSON.stringify(saved)) as LineDraft;
    const fresh = buildDocumentLineFromItem({
      item: { ...item, sku: "NEW-002", name: "Descripción nueva" },
      quantity: loaded.quantity, currentLine: loaded, priceListRow: priceRow, applyRounding: x => x,
    });
    expect(fresh).toMatchObject({ sku_snapshot: "OLD-001", description: "Detalle acordado con el cliente", unit: item.unit });
  });

  it("does not reinterpret a saved quantity or price after a catalog unit changes", () => {
    const old = buildDocumentLineFromItem({ item, quantity: 1, priceListRow: priceRow, applyRounding: x => x, forceListPrice: true });
    expect(buildDocumentLineFromItem({ item: { ...item, unit: "kg" }, quantity: 1, currentLine: old,
      priceListRow: { ...priceRow, calculated_price: 9999 }, applyRounding: x => x })).toEqual(old);
  });

  it("uses the newly picked product identity even if another product occupied the row", () => {
    const old = buildDocumentLineFromItem({ item, quantity: 1, priceListRow: priceRow, applyRounding: x => x, forceListPrice: true });
    const replacement = { id: "other", sku: "999", name: "Manguera", unit: "m" };
    expect(buildDocumentLineFromItem({ item: replacement, currentLine: old, quantity: 2, applyRounding: x => x }))
      .toMatchObject({ item_id: "other", sku_snapshot: "999", description: "Manguera", unit: "m", quantity: 2, unit_price: 0 });
  });
});
