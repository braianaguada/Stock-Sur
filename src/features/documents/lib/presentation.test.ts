import { describe, expect, it } from "vitest";
import { documentHasVat, documentShowsPrices, readDocumentVatDisplay, vatDisplayFromSearch, writeDocumentVatDisplay } from "./presentation";

describe("document presentation", () => {
  it("persists only the display preference, with company and document isolation", () => {
    expect(readDocumentVatDisplay("co-a", "doc-a")).toBe("detailed");
    writeDocumentVatDisplay("co-a", "doc-a", "compact");
    expect(localStorage.getItem("stock-sur:document-vat-display:co-a:doc-a")).toBe("compact");
    expect(readDocumentVatDisplay("co-a", "doc-a")).toBe("compact");
    expect(readDocumentVatDisplay("co-b", "doc-a")).toBe("detailed");
    expect(readDocumentVatDisplay("co-a", "doc-b")).toBe("detailed");
    writeDocumentVatDisplay("co-a", "doc-a", "detailed");
    expect(localStorage.getItem("stock-sur:document-vat-display:co-a:doc-a")).toBeNull();
  });
  it("reads the persisted value when first entering a document after reload", () => {
    localStorage.setItem("stock-sur:document-vat-display:reloaded:document", "compact");
    expect(readDocumentVatDisplay("reloaded", "document")).toBe("compact");
  });
  it("validates query presentation and preserves the historic default", () => {
    expect(vatDisplayFromSearch(new URLSearchParams("iva=oculto"))).toBe("compact");
    expect(vatDisplayFromSearch(new URLSearchParams("iva=unknown"))).toBe("detailed");
    expect(vatDisplayFromSearch(new URLSearchParams())).toBe("detailed");
  });
  it("does not offer the breakdown for returns or unvalued remitos", () => {
    expect(documentHasVat({ doc_type: "REMITO_DEVOLUCION", tax_total: 21 })).toBe(false);
    expect(documentHasVat({ doc_type: "REMITO", tax_total: 0 })).toBe(false);
    expect(documentShowsPrices({ doc_type: "REMITO", total: 0 }, [{ unit_price: 0, line_total: 0 }])).toBe(false);
    expect(documentShowsPrices({ doc_type: "PRESUPUESTO", total: 0 }, [])).toBe(true);
  });
});
