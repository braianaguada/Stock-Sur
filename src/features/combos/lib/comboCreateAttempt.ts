import { buildEmptyComboForm, createComboFormLineState } from "./comboForm";
import type { buildComboUpsertPayload } from "./buildComboUpsertPayload";

type UpsertPayload = ReturnType<typeof buildComboUpsertPayload>;
export type ComboCreatePayload = Pick<UpsertPayload, "p_company_id" | "p_name" | "p_description" | "p_lines" | "p_is_active"> & { p_request_id: string };
export type ComboCreateAttempt = { actorId: string; payload: ComboCreatePayload };
export type ComboCreateRecovery = { attempt: ComboCreateAttempt | null; broken: boolean };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function comboCreateStorageKey(companyId: string, actorId: string) {
  return "stock-sur.combo-create.v1:" + companyId + ":" + actorId;
}
function validAttempt(input: unknown, companyId: string, actorId: string): input is ComboCreateAttempt {
  const a = input as ComboCreateAttempt | null;
  const p = a?.payload;
  return Boolean(a?.actorId === actorId && p?.p_company_id === companyId && uuidPattern.test(p.p_request_id)
    && typeof p.p_name === "string" && p.p_name.trim() && (p.p_description === null || typeof p.p_description === "string")
    && typeof p.p_is_active === "boolean" && Array.isArray(p.p_lines) && p.p_lines.length > 0
    && p.p_lines.every((l, index) => l && typeof l.item_id === "string" && l.item_id && Number.isFinite(l.quantity)
      && l.quantity > 0 && l.line_order === index + 1 && (l.notes === null || typeof l.notes === "string"))
    && new Set(p.p_lines.map(l => l.item_id)).size === p.p_lines.length);
}
export function recoverComboCreate(companyId: string, actorId: string, storage: Storage = localStorage): ComboCreateRecovery {
  try {
    const raw = storage.getItem(comboCreateStorageKey(companyId, actorId));
    if (!raw) return { attempt: null, broken: false };
    const a: unknown = JSON.parse(raw);
    return validAttempt(a, companyId, actorId) ? { attempt: a, broken: false } : { attempt: null, broken: true };
  } catch {
    return { attempt: null, broken: true };
  }
}
export function persistComboCreate(payload: UpsertPayload, actorId: string, storage: Storage = localStorage): ComboCreateAttempt {
  const existing = recoverComboCreate(payload.p_company_id, actorId, storage);
  if (existing.broken || existing.attempt) throw new Error("Existe una creación pendiente. Recargá la pantalla para recuperarla y verificarla.");
  const attempt: ComboCreateAttempt = { actorId, payload: {
    p_company_id: payload.p_company_id, p_request_id: crypto.randomUUID(), p_name: payload.p_name,
    p_description: payload.p_description, p_is_active: payload.p_is_active, p_lines: payload.p_lines,
  } };
  if (!validAttempt(attempt, payload.p_company_id, actorId)) throw new Error("No se pudo preparar una solicitud válida.");
  storage.setItem(comboCreateStorageKey(payload.p_company_id, actorId), JSON.stringify(attempt));
  return attempt;
}
export function clearComboCreate(attempt: ComboCreateAttempt, storage: Storage = localStorage) {
  const key = comboCreateStorageKey(attempt.payload.p_company_id, attempt.actorId);
  const recovery = recoverComboCreate(attempt.payload.p_company_id, attempt.actorId, storage);
  if (recovery.broken || (recovery.attempt && recovery.attempt.payload.p_request_id !== attempt.payload.p_request_id)) {
    throw new Error("No se pudo confirmar el intento guardado; volvé a cargarlo.");
  }
  storage.removeItem(key);
}
export function restoreComboCreateForm(attempt: ComboCreateAttempt) {
  const p = attempt.payload;
  return {
    ...buildEmptyComboForm(), name: p.p_name, description: p.p_description ?? "", is_active: p.p_is_active,
    lines: p.p_lines.map(line => createComboFormLineState({ ...line, notes: line.notes ?? "" })),
  };
}
export function parseComboCreateResult(data: unknown): { state: "CREATED"; comboId: string } | { state: "CANCELLED"; comboId: null } {
  const result = data as { state?: unknown; comboId?: unknown } | null;
  if (result?.state === "CREATED" && typeof result.comboId === "string" && result.comboId) return { state: "CREATED", comboId: result.comboId };
  if (result?.state === "CANCELLED" && result.comboId === null) return { state: "CANCELLED", comboId: null };
  throw new Error("No se pudo confirmar el resultado de la creación. Conservamos el intento.");
}
