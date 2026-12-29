import { describe, expect, it } from "vitest";
import { createManualBudgetLine, validateCatalogLineUnits, validateDraftDocumentLines, validateManualLineCatalogLink, quotedLinesTotal, quotedLineTotal } from "./manual-budget-lines";

const line = { ...createManualBudgetLine("Producto de internet"), quantity: 2, unit_price: 121 };
const quick = { doc_type: "PRESUPUESTO", price_list_id: "" } as const;

describe("manual budget line rules", () => {
  it("allows a manual budget without any price list and a mixed budget with a list", () => {
    expect(validateDraftDocumentLines([line], quick)).toEqual([line]);
    const catalog = { ...line, item_id: "catalog-item" };
    expect(validateDraftDocumentLines([line, catalog], { ...quick, price_list_id: "list" })).toEqual([line, catalog]);
  });
  it.each(["REMITO", "REMITO_DEVOLUCION"] as const)("rejects manual lines in %s before any write", doc_type => {
    expect(() => validateDraftDocumentLines([line], { doc_type, price_list_id: "list" })).toThrow(/catálogo/);
  });
  it("rejects blank, invalid or over-limit manual lines rather than silently dropping them", () => {
    expect(() => validateDraftDocumentLines([{ ...line, description: "" }], quick)).toThrow(/descripción/);
    expect(() => validateDraftDocumentLines([{ ...line, quantity: 0 }], quick)).toThrow(/cantidad/);
    expect(() => validateDraftDocumentLines([{ ...line, unit_price: Infinity }], quick)).toThrow(/precio/);
    expect(() => validateDraftDocumentLines([{ ...line, unit_price: 121.991 }], quick)).toThrow(/dos decimales/);
    expect(() => validateDraftDocumentLines([{ ...line, unit: "m", quantity: 0.0001 }], quick)).toThrow(/tres decimales/);
    expect(() => validateDraftDocumentLines(Array(501).fill(line), quick)).toThrow(/500/);
  });
  it("requires explicit unit match before linking, and catalog rows require a list", () => {
    expect(() => validateManualLineCatalogLink(line, "m")).toThrow(/unidad/);
    expect(() => validateManualLineCatalogLink(line, "un")).not.toThrow();
    expect(() => validateDraftDocumentLines([{ ...line, item_id: "item" }], quick)).toThrow(/lista/);
  });
});


it("reconciles fractional-quantity free-text amounts with persisted cents", () => {
  const fractional = { quantity: 0.5, unit_price: 1.01 };
  expect(quotedLineTotal(fractional)).toBe(0.51);
  expect(quotedLinesTotal([fractional, fractional])).toBe(1.02);
});

it("blocks a stale catalog unit and an unavailable product, never a free-text row", () => {
    const line = createManualBudgetLine("Manguera");
    const linked = { ...line, item_id: "item", unit: "m" };
    expect(() => validateCatalogLineUnits([line, linked], [{ id: "item", unit: "metro" }])).not.toThrow();
    expect(() => validateCatalogLineUnits([linked], [{ id: "item", unit: "kg" }])).toThrow(/unidad del catálogo cambió/);
    expect(() => validateCatalogLineUnits([linked], [])).toThrow(/no está disponible/);
});
