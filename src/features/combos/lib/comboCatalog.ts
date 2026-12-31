import type { ProductCombo, ProductComboLine } from "../types";

export type ComboCatalog = { combos: ProductCombo[]; lines: ProductComboLine[] };

export const EMPTY_COMBO_CATALOG: ComboCatalog = { combos: [], lines: [] };

// A server response is usable only when it is complete and tenant-scoped.
// The count is independent of client filters and all data came from one
// PostgreSQL snapshot, not separate paginated header/line requests.
export function parseComboCatalog(data: unknown, companyId: string): ComboCatalog {
  if (typeof data !== "object" || data === null) throw new Error("No se pudo confirmar que el catálogo de combos esté completo.");
  const value = data as { combos?: unknown; lines?: unknown; comboCount?: unknown; lineCount?: unknown };
  if (!Array.isArray(value.combos) || !Array.isArray(value.lines)
    || value.comboCount !== value.combos.length || value.lineCount !== value.lines.length) {
    throw new Error("No se pudo confirmar que el catálogo de combos esté completo.");
  }
  const combos = value.combos as ProductCombo[];
  const lines = value.lines as ProductComboLine[];
  if (combos.some(row => !row || typeof row.id !== "string" || row.company_id !== companyId || !row.updated_at)
    || new Set(combos.map(row => row.id)).size !== combos.length) {
    throw new Error("El catálogo de combos no corresponde a la empresa seleccionada.");
  }
  const ids = new Set(combos.map(row => row.id));
  if (lines.some(row => !row || typeof row.id !== "string" || !ids.has(row.combo_id)
    || typeof row.item_id !== "string" || !Number.isFinite(Number(row.quantity)) || Number(row.quantity) <= 0)
    || new Set(lines.map(row => row.id)).size !== lines.length
    || new Set(lines.map(row => row.combo_id + ":" + row.item_id)).size !== lines.length) {
    throw new Error("La composición de los combos no se pudo confirmar.");
  }
  return { combos, lines };
}
