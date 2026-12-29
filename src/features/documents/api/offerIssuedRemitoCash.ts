import { supabase } from "@/integrations/supabase/client";
import type { DocRow } from "../types";

/** Only a read and a commercial offer: no stock movements or cash writes. */
export async function offerIssuedRemitoCash({
  companyId, documentId, isCurrentContext, isAlreadyRegistered, onOpen, onError,
}: {
  companyId: string | null;
  documentId: string;
  isCurrentContext: () => boolean;
  isAlreadyRegistered: (id: string) => boolean;
  onOpen: (document: DocRow) => void;
  onError: () => void;
}) {
  if (!companyId || !isCurrentContext() || isAlreadyRegistered(documentId)) return;
  try {
    const { data, error } = await supabase.from("documents").select("*")
      .eq("company_id", companyId).eq("id", documentId).eq("status", "EMITIDO").maybeSingle();
    if (!isCurrentContext() || isAlreadyRegistered(documentId)) return;
    if (error) { onError(); return; }
    if (data?.id === documentId && data.doc_type === "REMITO" &&
        data.status === "EMITIDO" &&
        (data.customer_kind === "GENERAL" || data.customer_kind === "EMPRESA") &&
        Number.isFinite(Number(data.total)) && Number(data.total) > 0) {
      onOpen(data as DocRow);
    }
  } catch {
    if (isCurrentContext()) onError();
  }
}
