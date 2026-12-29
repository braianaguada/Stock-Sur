import { describe, expect, it } from "vitest";
import { formatStockBalance, isLowCatalogStock, resolveStockExistence } from "./stock-existence";
describe("stock balance and classification", () => {
  it.each([
    [-283, "Negativo"], [-18, "Negativo"], [-1, "Negativo"], [0, "Sin stock"], [56, "Disponible"], [115, "Disponible"], [undefined, "Sin datos"], [NaN, "Sin datos"]
  ] as const)("classifies %s without replacing the number", (value, label) => expect(resolveStockExistence(value).label).toBe(label));
  it("uses the pre-existing strict thresholds, not new thresholds", () => {
    expect(isLowCatalogStock(14, "HIGH")).toBe(true);
    expect(isLowCatalogStock(15, "HIGH")).toBe(false);
    expect(isLowCatalogStock(5, "MEDIUM")).toBe(false);
    expect(isLowCatalogStock(4.999, "MEDIUM")).toBe(true);
    expect(isLowCatalogStock(1.999, "LOW")).toBe(true);
    expect(isLowCatalogStock(0, "HIGH")).toBe(false);
    expect(resolveStockExistence(14, true).label).toBe("Stock bajo");
  });
  it("formats the exact received finite balance in Argentine locale", () => {
    expect(formatStockBalance(-0.00001)).toBe("-0,00001");
    expect(formatStockBalance(1234.56789)).toBe("1.234,56789");
    expect(formatStockBalance(undefined)).toBe("—");
    expect(formatStockBalance(0)).toBe("0");
  });
});
