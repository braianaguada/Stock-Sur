import type { Json } from "@/integrations/supabase/types";

export type AtomicDraftArgs = {
  p_company_id: string;
  p_document_id: string | null;
  p_header: Json;
  p_lines: Json;
};
type RpcFailure = { code?: string; message?: string; details?: string };
export type AtomicDraftRpc = (args: AtomicDraftArgs) => PromiseLike<{ data: string | null; error: RpcFailure | null }>;

const UNKNOWN_SAVE = "No se pudo confirmar si el borrador se guardó. No repitas la operación: cerrá el editor y revisá Documentos antes de volver a guardar.";

export type DraftSaveState = { uncertain: boolean; inFlight?: boolean };

function isMissingRpc(error: RpcFailure) {
  // PostgREST rejects a missing RPC at schema lookup, *before* calling SQL.
  // Never assume a timeout, transport rejection, 503, or generic error means
  // that the transaction did not execute.
  return error.code === "PGRST202" &&
    /save_document_draft_atomic/i.test(error.message ?? "") &&
    /schema cache/i.test(error.message ?? "");
}

export function isDefiniteTransactionError(error: RpcFailure) {
  // Only definite validation, constraint, authorization and explicit rollback
  // codes allow another attempt. Connection errors / statement completion
  // unknown (40003) / server shutdown must keep the editor blocked.
  return Boolean(error.code && (/^(22|23|28|42)[0-9A-Z]{3}$/.test(error.code) ||
    ["P0001", "40001", "40P01"].includes(error.code)));
}

export async function saveDraftWithCapability(
  args: AtomicDraftArgs,
  atomic: AtomicDraftRpc,
  legacy: () => Promise<string>,
  state: DraftSaveState,
): Promise<string> {
  if (state.uncertain) throw new Error(UNKNOWN_SAVE);
  if (state.inFlight) throw new Error("Ya hay un guardado en curso.");
  state.inFlight = true;
  try {
    let result: Awaited<ReturnType<AtomicDraftRpc>>;
    try {
      result = await atomic(args);
    } catch {
      state.uncertain = true;
      throw new Error(UNKNOWN_SAVE);
    }
    if (!result.error && typeof result.data === "string" && result.data) return result.data;
    if (result.error && isMissingRpc(result.error)) {
      // Compatibility path only for servers on the old schema. It is not atomic.
      // If any of those older requests fail, the later outcome is uncertain too.
      try { return await legacy(); }
      catch { state.uncertain = true; throw new Error(UNKNOWN_SAVE); }
    }
    if (result.error && isDefiniteTransactionError(result.error)) throw result.error;
    state.uncertain = true;
    throw new Error(UNKNOWN_SAVE);
  } finally { state.inFlight = false; }
}
