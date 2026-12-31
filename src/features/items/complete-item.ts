import { requireStockEntryCapability } from "@/features/stock/entry-capabilities";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { parsePriceDraft } from "@/features/price-lists/utils";
import { validateSaleQuantity } from "@/lib/stock-quantity";
import { normalizeAlias } from "@/lib/clean";
import type { ItemFormState } from "./form";

type Args = Database["public"]["Functions"]["create_item_complete"]["Args"];
type Attempt = { form: ItemFormState; args: Args };
export function loadItemCreationAttempt(key: string | null): Attempt | null {
  if (!key) return null;
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const parsed = JSON.parse(raw) as Attempt;
  if (!parsed.form || !parsed.args?.p_company_id || !parsed.args?.p_operation_id) throw new Error("Hay un intento de alta pendiente que no se pudo recuperar.");
  return parsed;
}
function parseOptional(value: string, label: string): number | null {
  if (!value.trim()) return null;
  const parsed = parsePriceDraft(value);
  if (parsed === null) throw new Error(label + " inválido");
  return parsed;
}
export function createCompleteItemArgs(companyId: string, item: Json, form: ItemFormState, operationId: string): Args {
  const stock = parseOptional(form.initial_stock, "Stock inicial") ?? 0;
  const cost = parseOptional(form.initial_cost, "Costo base vigente");
  validateSaleQuantity(stock, form.unit);
  // A recovered legacy attempt must keep the original wire shape: same UUID and
  // p_item. It may already have committed an unvalued lot; never reinterpret it.
  const modern = form.initial_lot_cost !== undefined;
  const actualLotCost = modern ? parseOptional(form.initial_lot_cost!, "Costo neto real de la partida") : null;
  if (modern && (stock > 1e15 || (actualLotCost !== null && actualLotCost > 1e15))) throw new Error("Stock o costo de partida fuera del rango permitido.");
  if (modern && stock <= 0 && actualLotCost !== null) throw new Error("Ingresá stock inicial para registrar su costo por partida.");
  if (modern && stock > 0 && actualLotCost === null && form.initial_unknown_cost_confirmed !== true) throw new Error("Confirmá expresamente que la entrada inicial queda sin costo valorado.");
  if (!modern && stock > 0 && cost === null && form.initial_unknown_cost_confirmed === false) throw new Error("Confirmá expresamente que la entrada inicial queda sin costo valorado.");
  if (modern && (item === null || typeof item !== "object" || Array.isArray(item))) throw new Error("Ficha de producto inválida.");
  const aliases = form.initial_aliases.split("\n").map(normalizeAlias).filter(Boolean);
  if (aliases.length !== new Set(aliases).size) throw new Error("Hay códigos alternativos duplicados");
  const prices: Record<string, number> = {};
  for (const [list, value] of Object.entries(form.initial_prices)) {
    const parsed = parseOptional(value, "Precio particular");
    if (parsed !== null) prices[list] = parsed;
  }
  return { p_company_id: companyId, p_operation_id: operationId, p_item: modern ? {...(item as Record<string,Json>),initial_unit_cost_ars:actualLotCost,initial_cost_unknown_confirmed:stock>0&&actualLotCost===null&&form.initial_unknown_cost_confirmed===true,initial_supplier_id:stock>0?(form.initial_lot_supplier_id||null):null} : item,
    p_cost: cost, p_initial_stock: stock, p_aliases: aliases, p_prices: prices };
}

/** Persist before sending. An ambiguous response must not mint another ID.
 * Explicit SQL validation/permission errors establish that the transaction failed. */
export async function saveCompleteItem(key: string, companyId: string, item: Json, form: ItemFormState) {
  const invoke = () => executeCompleteItem(key, companyId, item, form);
  // A second browser tab must wait to inspect the same pending receipt.
  return typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request(key,invoke)
    : invoke();
}
async function executeCompleteItem(key: string, companyId: string, item: Json, form: ItemFormState) {
  const pending = loadItemCreationAttempt(key);
  const args = createCompleteItemArgs(companyId,item,form,pending?.args.p_operation_id ?? (form.initial_operation_id || crypto.randomUUID()));
  if (pending && JSON.stringify(pending.args) !== JSON.stringify(args)) throw new Error("Hay un alta pendiente de confirmación. Volvé a abrir Nuevo ítem para recuperar los datos enviados.");
  // The old function accepted JSON fields it did not understand. A positive
  // initial lot cannot be sent until the schema explicitly supports its cost.
  if(form.initial_lot_cost!==undefined && Number(args.p_initial_stock)>0) await requireStockEntryCapability(companyId,"v2");
  if (!pending) localStorage.setItem(key,JSON.stringify({ form: {...form,initial_operation_id:args.p_operation_id}, args }));
  const { data, error } = await supabase.rpc("create_item_complete", args);
  if (error) {
    // A later rejection can establish that *this invocation* did not commit,
    // not that a previous ambiguous request never committed. Keep its receipt.
    if (!pending && ((/^(22|23)/.test(error.code ?? "") && !error.message.includes("intento anterior")) || error.code === "42501" || error.code === "PGRST202")) {
      localStorage.removeItem(key);
    }
    if (pending) throw new Error("No se pudo confirmar el alta anterior. El intento queda conservado. " + error.message);
    throw new Error(error.code === "PGRST202" ? "El alta integral todavía no está habilitada en esta base. No se guardó ningún dato en este intento." : error.message);
  }
  if (!data || data.company_id !== companyId) throw new Error("No se pudo confirmar el alta. Reintentá con los mismos datos.");
  localStorage.removeItem(key);
  return data;
}
