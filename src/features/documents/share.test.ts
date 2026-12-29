import { describe, expect, it } from "vitest";
import { buildDocumentShareMessage, buildPublicDocumentUrl } from "./share";
import type { DocRow } from "./types";

const document = {
  doc_type: "PRESUPUESTO",
  document_number: 12,
  point_of_sale: 1,
  total: 12500,
} as DocRow;

describe("buildDocumentShareMessage", () => {
  it("preserves a chosen display in the public URL without changing the token", () => {
    expect(buildPublicDocumentUrl("a/b", "compact")).toMatch(/public\/document\/a%2Fb\?iva=oculto$/);
    expect(buildPublicDocumentUrl("a/b")).toMatch(/public\/document\/a%2Fb$/);
  });
  it("does not add a price to an unvalued remito share message", () => {
    expect(buildDocumentShareMessage({ ...document, doc_type: "REMITO", total: 0 }, "https://app.test/public/document/token")).not.toContain("Total:");
  });
  it("incluye el enlace público y no indica que se solicite el PDF", () => {
    const message = buildDocumentShareMessage(document, "https://app.test/public/document/token");
    expect(message).toContain("https://app.test/public/document/token");
    expect(message).toContain("descargar el PDF");
    expect(message).not.toContain("solicitar");
  });
});
