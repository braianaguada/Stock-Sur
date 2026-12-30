import type { Json } from "@/integrations/supabase/types";

export type AtomicDraftArgs = {
  p_company_id: string;
  p_document_id: string | null;
  p_header: Json;
  p_lines: Json;
};
type RpcFailure = { code?: string; message?: string; details?: string };
export function isDefiniteTransactionError(error: RpcFailure) {
  // Only definite validation, constraint, authorization and explicit rollback
  // codes allow another attempt. Connection errors / statement completion
  // unknown (40003) / server shutdown must keep the editor blocked.
  return Boolean(error.code && (/^(22|23|28|42)[0-9A-Z]{3}$/.test(error.code) ||
    ["P0001", "40001", "40P01"].includes(error.code)));
}
