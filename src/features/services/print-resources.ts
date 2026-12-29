import { fetchAllPages } from "@/lib/supabase-pagination";
import { createServiceAttachmentSignedUrl } from "./api";
import { serviceDb } from "./db";
import type { ServiceDocument, ServiceDocumentAttachment, ServiceDocumentLine } from "./types";

export type ServiceDocumentPrintResources = {
  document: ServiceDocument;
  lines: ServiceDocumentLine[];
  attachments: ServiceDocumentAttachment[];
};

/** Read a single company-scoped document before accessing its related rows. */
export async function fetchServiceDocumentForPrint(
  companyId: string,
  documentId: string,
): Promise<ServiceDocumentPrintResources | null> {
  const { data, error } = await serviceDb
    .from("service_documents")
    .select("*, customers(id, name, cuit, email, phone)")
    .eq("company_id", companyId)
    .eq("id", documentId)
    .limit(1);
  if (error) throw error;
  const document = (data?.[0] as ServiceDocument | undefined) ?? null;
  if (!document || document.company_id !== companyId || document.id !== documentId) return null;

  const [lines, rawAttachments] = await Promise.all([
    fetchAllPages(() => serviceDb
      .from("service_document_lines")
      .select("*")
      .eq("document_id", documentId)
      .order("sort_order").order("id")) as Promise<ServiceDocumentLine[]>,
    fetchAllPages(() => serviceDb
      .from("service_document_attachments")
      .select("*")
      .eq("company_id", companyId)
      .eq("service_document_id", documentId)
      .eq("include_in_print", true)
      .order("sort_order").order("id")) as Promise<ServiceDocumentAttachment[]>,
  ]);
  const attachments = await Promise.all(rawAttachments.map(createServiceAttachmentSignedUrlForPrint));
  return { document, lines, attachments };
}

async function createServiceAttachmentSignedUrlForPrint(attachment: ServiceDocumentAttachment) {
  const signed = await createServiceAttachmentSignedUrl(attachment);
  // The shared helper tolerates missing URLs for editor previews. The print route
  // must fail closed instead of silently omitting images marked for printing.
  if (!signed.signed_url) throw new Error("No se pudo cargar una imagen incluida en el presupuesto.");
  return signed;
}
