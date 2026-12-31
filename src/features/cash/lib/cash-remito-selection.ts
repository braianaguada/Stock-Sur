import { formatDocumentNumber } from "@/lib/formatters";
import type { RemitoOption } from "../types";

/** Match backend business meaning, not the visual technician label. A
 * commercial remito may still have a technician assigned to a real customer. */
function isCommercial(row: RemitoOption) {
  return row.customer_kind !== "INTERNO" && row.internal_remito_type !== "MATERIALES_TRABAJO" &&
    !(row.technician_id && !row.customer_id) && row.status === "EMITIDO" && Number(row.total) > 0;
}
export const isCommercialCashRemito = (row: RemitoOption) => row.doc_type === "REMITO" && isCommercial(row);
export const isCommercialCashReturn = (row: RemitoOption) => row.doc_type === "REMITO_DEVOLUCION" && isCommercial(row);

export function matchingCashReferences(remitos: RemitoOption[]) {
  const ids = new Set<string>(), references = new Set<string>();
  for (const row of remitos) {
    if (!isCommercialCashRemito(row)) continue;
    ids.add(row.id);
    if (row.document_number !== null) references.add(formatDocumentNumber(row.point_of_sale, row.document_number));
    if (row.external_invoice_number) references.add(row.external_invoice_number);
  }
  return { ids: [...ids].sort(), references: [...references].sort() };
}

/** Keep IN filters small; always use complete, stable pagination in each chunk. */
export function chunkCashReferences(values: string[], size = 40) {
  const chunks: string[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));
  return chunks;
}
