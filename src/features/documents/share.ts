import { getPublicAppOrigin } from "@/lib/public-app-url";
import type { DocRow } from "./types";
import { formatNumber } from "./utils";
import type { DocumentVatDisplay } from "./lib/presentation";

export function buildPublicDocumentUrl(token: string, vatDisplay: DocumentVatDisplay = "detailed") {
  return `${getPublicAppOrigin()}/public/document/${encodeURIComponent(token)}${vatDisplay === "compact" ? "?iva=oculto" : ""}`;
}

export type ShareableDocument = Pick<DocRow, "id" | "doc_type" | "document_number" | "point_of_sale" | "total" | "customer_id"> & { tax_total?: number | null };

export function buildDocumentShareMessage(document: ShareableDocument, publicLink: string) {
  const label = document.doc_type === "PRESUPUESTO" ? "presupuesto" : "remito";
  return [
    `Hola, te compartimos el ${label} N° ${formatNumber(document.document_number, document.point_of_sale)}.`,
    "",
    ...(document.doc_type === "REMITO" && Number(document.total) === 0 ? [] : [`Total: $${Number(document.total).toLocaleString("es-AR", { minimumFractionDigits: 2 })}`, ""]),
    "Podés verlo y descargar el PDF acá:",
    publicLink,
  ].join("\n");
}
