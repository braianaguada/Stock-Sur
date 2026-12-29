import { validQuantity, type CartEntry } from "./cart";

export type CartSessionState = { entries: CartEntry[]; blockedSupplierIds: string[] };
export const EMPTY_CART: CartSessionState = { entries: [], blockedSupplierIds: [] };
const CART_PREFIX = "stock-sur-supplier-cart:";
export function cartSessionKey(identity: string, companyId: string) {
  return CART_PREFIX + encodeURIComponent(identity) + ":" + encodeURIComponent(companyId);
}

const validText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 5000;
const optionalText = (value: unknown) => value === null || validText(value);
function isCartEntry(value: unknown): value is CartEntry {
  if (!value || typeof value !== "object") return false;
  const row = value as CartEntry;
  return [row.id,row.versionId,row.supplierId,row.supplierName,row.listName,row.description].every(validText)
    && [row.normalizedDescription,row.supplierCode,row.matchedItemId].every(optionalText)
    && Number.isFinite(row.cost) && row.cost > 0 && validQuantity(row.quantity)
    && ["ARS","USD"].includes(row.currency)
    && ["INCLUDED","EXCLUDED","UNKNOWN"].includes(row.taxTreatment);
}

export function readCartSession(storage: Pick<Storage,"getItem">, key: string): CartSessionState {
  try {
    const raw = storage.getItem(key);
    if (!raw) return EMPTY_CART;
    const parsed = JSON.parse(raw);
    if (parsed.version !== 1 || parsed.scope !== key || !Array.isArray(parsed.entries) || !Array.isArray(parsed.blockedSupplierIds)) return EMPTY_CART;
    // Keep the ambiguity guard even if an individual cached product has become invalid.
    const blocks = [...new Set(parsed.blockedSupplierIds.filter(validText))] as string[];
    const ids = new Set<string>();
    const entries: CartEntry[] = parsed.entries.filter((entry: unknown) => {
      if (!isCartEntry(entry) || ids.has(entry.id)) return false;
      ids.add(entry.id);return true;
    });
    return { entries, blockedSupplierIds: blocks };
  } catch { return EMPTY_CART; }
}

export function writeCartSession(storage: Pick<Storage,"setItem">, key: string, state: CartSessionState) {
  try {
    storage.setItem(key,JSON.stringify({ version:1,scope:key,...state }));
    return true;
  } catch { return false; }
}

export function clearOtherCartSessions(storage: Storage, keep?: string) {
  for (let index=storage.length-1;index>=0;index--) {
    const key=storage.key(index);
    if (key?.startsWith(CART_PREFIX) && key!==keep) storage.removeItem(key);
  }
}
