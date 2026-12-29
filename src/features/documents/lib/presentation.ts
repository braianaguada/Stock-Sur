import type { DocLineRow, DocRow } from "../types";

export type DocumentVatDisplay = "detailed" | "compact";

type AmountDocument = Pick<DocRow, "doc_type" | "total"> & { customer_kind?: DocRow["customer_kind"] };
type PriceLine = Pick<DocLineRow, "unit_price" | "line_total">;

export function documentShowsPrices(document: AmountDocument, lines: PriceLine[]) {
  if (document.doc_type === "REMITO_DEVOLUCION" && document.customer_kind === "INTERNO" && Number(document.total) === 0) return false;
  return document.doc_type !== "REMITO" || Number(document.total) !== 0
    || lines.some((line) => Number(line.unit_price) !== 0 || Number(line.line_total) !== 0);
}

export function documentHasVat(document: Pick<DocRow, "doc_type"> & { tax_total?: number | null }) {
  return document.doc_type !== "REMITO_DEVOLUCION" && Number(document.tax_total) > 0;
}

// A local display preference only: no stored tax amounts or document records are mutated.
const preferences = new Map<string, DocumentVatDisplay>();
const storageKey = (companyId: string, documentId: string) => `stock-sur:document-vat-display:${companyId}:${documentId}`;

export function readDocumentVatDisplay(companyId: string | null | undefined, documentId: string): DocumentVatDisplay {
  if (!companyId) return "detailed";
  const key = storageKey(companyId, documentId);
  if (preferences.has(key)) return preferences.get(key)!;
  try { return localStorage.getItem(key) === "compact" ? "compact" : "detailed"; }
  catch { return "detailed"; }
}

export function writeDocumentVatDisplay(companyId: string | null | undefined, documentId: string, value: DocumentVatDisplay) {
  if (!companyId) return;
  const key = storageKey(companyId, documentId);
  preferences.set(key, value);
  try {
    if (value === "compact") localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch { /* browser storage may be unavailable; keep the selection in memory */ }
}

export function vatDisplayFromSearch(search: URLSearchParams): DocumentVatDisplay {
  return search.get("iva") === "oculto" ? "compact" : "detailed";
}
