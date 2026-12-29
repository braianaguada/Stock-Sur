import { describe, expect, it } from "vitest";
import { exactSku, formatQuantityText, inventoryProgress, isDifferent, parseCountInput, type InventoryLine } from "./model";

describe("inventario físico", () => {
  it("distinguishes absent from explicit zero and preserves exact fractional text", () => {
    expect(parseCountInput("", "un")).toBeNull();
    expect(parseCountInput("0", "un")).toBe("0");
    expect(parseCountInput("12,125000", "m")).toBe("12.125000");
    expect(parseCountInput("12.000", "unidad")).toBe("12.000");
    expect(formatQuantityText("12345.125000")).toBe("12.345,125");
    expect(formatQuantityText(null)).toBe("Sin contar");
  });
  it.each(["-1", "1e3", "Infinity", "NaN", "1.1234567", "00000000000001"])("rejects invalid count %s", value => {
    expect(() => parseCountInput(value, "kg")).toThrow();
  });
  it("rejects fractional pieces but not measured material", () => {
    expect(() => parseCountInput("1,5", "un")).toThrow(/enteras/);
    expect(parseCountInput("1,5", "kg")).toBe("1.5");
  });
  it("reads exact unique SKU without stripping leading zeros", () => {
    const rows = [{ item_sku: "001", item_id: "a" }, { item_sku: "01", item_id: "b" }];
    expect(exactSku(rows, "001")?.item_id).toBe("a");
    expect(exactSku(rows, "1")).toBeNull();
    expect(exactSku([...rows, rows[0]], "001")).toBeNull();
  });
  it("requires complete, nonstale observations and ignores zero differences", () => {
    const line = (counted_quantity: string | null, difference: string | null, stale = false) => ({ counted_quantity, difference, stale } as InventoryLine);
    expect(inventoryProgress([line("0", "-3"), line("2", "0.000"), line(null, null)])).toEqual({ total: 3, counted: 2, missing: 1, differences: 1, stale: 0, ready: false });
    expect(inventoryProgress([line("0", "0"), line("2", "1", true)]).ready).toBe(false);
    expect(inventoryProgress([line("0", "-2"), line("1", "0")]).ready).toBe(true);
    expect(isDifferent(line("0", "0.000"))).toBe(false);
  });
});
