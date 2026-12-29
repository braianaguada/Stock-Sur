import { isRowEmpty, normalizeNumberString } from "@/lib/importParserCore";
import type { ImportMappingState, ImportPreviewRow, ParsedRow } from "@/features/imports/types";

export type ImportRowIssue = { row: number; description: string; price: string; reason: string };

export function validateImportRows(rows: ParsedRow[], mapping: ImportMappingState, rowNumbers?: number[], currency?: "ARS" | "USD") {
  const valid: ImportPreviewRow[] = [];
  const issues: ImportRowIssue[] = [];
  let empty = 0;
  rows.forEach((row, index) => {
    if (isRowEmpty(row)) {
      empty++;
      return;
    }
    const supplierCode = mapping.supplier_code && mapping.supplier_code !== "__none__" ? (row[mapping.supplier_code] ?? "").trim() : "";
    const description = (row[mapping.description] ?? "").trim();
    const rawPrice = (row[mapping.price] ?? "").trim();
    const normalized = normalizeNumberString(rawPrice);
    const price = Number(normalized);
    // Reject malformed values before the historical parser silently returns zero.
    // Explicit zero remains a valid price; currencies and locale separators are supported.
    const validPrice = normalized !== "" && /^[+-]?\d+(?:\.\d+)?$/.test(normalized) &&
      /^(?:(?:ARS|USD|U\$S|US\$|\$)\s*)?[+-]?\d[\d\s.,]*(?:\s*(?:ARS|USD|U\$S|US\$|\$))?$/i.test(rawPrice) &&
      Number.isFinite(price) && price >= 0;
    const markedUsd = /(?:USD|U\$S|US\$)/i.test(rawPrice);
    const markedArs = /ARS/i.test(rawPrice) || (!markedUsd && rawPrice.includes("$"));
    const wrongCurrency = currency && ((markedUsd && currency !== "USD") || (markedArs && currency !== "ARS"));
    const reason = wrongCurrency ? "Moneda incompatible con la seleccionada" : !description ? "Falta la descripción" : !validPrice ? "Precio vacío, negativo o inválido" : null;
    if (reason) {
      issues.push({ row: rowNumbers?.[index] ?? index + 2, description, price: rawPrice, reason });
      return;
    }
    valid.push({ supplier_code: supplierCode, raw_description: description, price, ...(rowNumbers ? { row_index: rowNumbers[index] ?? index + 2 } : {}) });
  });
  return { valid, issues, empty };
}

export function buildImportPreviewRows(rows: ParsedRow[], mapping: ImportMappingState): ImportPreviewRow[] {
  return validateImportRows(rows, mapping).valid.slice(0, 50);
}

export function validateImportMapping(headers: string[], mapping: ImportMappingState): boolean {
  const selected = [mapping.description, mapping.price, mapping.supplier_code].filter(value => value && value !== "__none__");
  return Boolean(mapping.description && mapping.price && selected.length === new Set(selected).size && selected.every(value => headers.includes(value)));
}
