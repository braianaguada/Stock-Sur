import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isDefiniteTransactionError } from "@/features/documents/lib/atomic-draft-save";

export type SaveKind = "commercial" | "service";
type Pending = { id: string; attachments: boolean };
type Scope = { company: string; actor: string; kind: SaveKind };
type RecoverResult = { status: "SAVED" | "CLOSED"; documentId: string | null };
type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };

function scopeKey(scope: Scope) {
  return `stock-sur:document-save:v1:${scope.company}:${scope.actor}:${scope.kind}`;
}
function read(scope: Scope): Pending | null {
  // A failed storage access means we cannot safely recover after reload.
  const raw = localStorage.getItem(scopeKey(scope));
  if (!raw) return null;
  const item = JSON.parse(raw) as Partial<Pending>;
  if (typeof item.id !== "string" || !item.id) throw Error("No se puede leer el intento anterior. Revisá Documentos antes de guardar.");
  return { id: item.id, attachments: item.attachments === true };
}
function rpc(name: string, args: Record<string, unknown>): PromiseLike<RpcResult> {
  return (supabase.rpc as unknown as (name: string, args: Record<string, unknown>) => PromiseLike<RpcResult>)(name, args);
}
const unresolved = "El resultado del guardado no está confirmado. Cerrá el formulario y recuperá el intento pendiente desde la lista antes de volver a guardar.";

export function useDocumentSaveAttempt(company: string | null, actor: string | null | undefined, kind: SaveKind) {
  const scope = company && actor ? { company, actor, kind } : null;
  const key = scope ? scopeKey(scope) : "";
  const latest = useRef(key);
  latest.current = key;
  const [stored, setStored] = useState<{ key: string; pending: Pending | null }>({ key: "", pending: null });
  const [recovering, setRecovering] = useState(false);
  const lock = useRef(false);
  const refresh = () => {
    if (!scope) return;
    try { setStored({ key, pending: read(scope) }); }
    catch { setStored({ key, pending: null }); }
  };
  useEffect(() => {
    refresh();
    const handler = (event: StorageEvent) => { if (event.key === key || event.key === null) refresh(); };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
    // The key fully identifies the scope, not the newly allocated object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  function clear(attempt: Pending) {
    if (!scope) return;
    if (read(scope)?.id === attempt.id) localStorage.removeItem(key);
    if (latest.current === key) setStored({ key, pending: read(scope) });
  }

  async function save(payload: Record<string, unknown>, attachments = false): Promise<{ documentId: string; attempt: Pending }> {
    if (!scope) throw Error("La sesión o empresa no está disponible.");
    if (lock.current) throw Error("Ya hay un guardado en curso.");
    if (read(scope)) throw Error(unresolved);
    const attempt = { id: crypto.randomUUID(), attachments };
    // Persist before any side effect; never store the customer/form/file content.
    localStorage.setItem(key, JSON.stringify(attempt));
    if (read(scope)?.id !== attempt.id) throw Error("No se pudo conservar el identificador del guardado.");
    lock.current = true;
    setStored({ key, pending: attempt });
    try {
      const result = await rpc("save_document_attempt_v1", {
        p_company_id: scope.company, p_request_id: attempt.id, p_kind: kind, p_payload: payload,
      });
      if (result.error) {
        const definitelyMissing = result.error.code === "PGRST202" &&
          /save_document_attempt_v1/i.test(result.error.message ?? "") && /schema cache/i.test(result.error.message ?? "");
        if (definitelyMissing || isDefiniteTransactionError(result.error)) {
          clear(attempt);
          if (definitelyMissing) throw Error("El servidor todavía no permite guardar con recuperación segura. No se enviaron datos.");
          throw result.error;
        }
        throw Error(unresolved);
      }
      if (typeof result.data !== "string" || !result.data) throw Error(unresolved);
      if (latest.current !== key) throw Error(unresolved);
      return { documentId: result.data, attempt };
    } finally { lock.current = false; }
  }

  async function recover(): Promise<RecoverResult | null> {
    if (!scope || lock.current) return null;
    const attempt = read(scope);
    if (!attempt) return null;
    lock.current = true;
    setRecovering(true);
    try {
      const result = await rpc("recover_document_save_attempt_v1", {
        p_company_id: scope.company, p_request_id: attempt.id, p_kind: kind, p_close_if_absent: true,
      });
      if (result.error) throw result.error;
      const recovery = result.data as Partial<RecoverResult> | null;
      if (!recovery || (recovery.status === "SAVED" && !recovery.documentId) ||
          (recovery.status !== "SAVED" && recovery.status !== "CLOSED")) throw Error("No se pudo verificar el intento.");
      clear(attempt);
      if (latest.current !== key) return null;
      return { status: recovery.status, documentId: recovery.documentId ?? null };
    } finally { lock.current = false; if (latest.current === key) setRecovering(false); }
  }

  return { pending: stored.key === key ? stored.pending : null, recovering, save, clear, recover, unresolved };
}
