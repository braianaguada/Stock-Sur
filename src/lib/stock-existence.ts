/** Availability is not coverage. Low-stock evaluation must come from the caller's existing rule. */
export function isLowCatalogStock(total: number, demand?: string | null) {
  return total > 0 && ((demand === "HIGH" && total < 15) || (demand === "MEDIUM" && total < 5) || total < 2);
}

export function resolveStockExistence(total: number | null | undefined, low = false) {
  if (total == null || !Number.isFinite(total)) return { label: "Sin datos", tone: "muted" } as const;
  if (total < 0) return { label: "Negativo", tone: "danger" } as const;
  if (total === 0) return { label: "Sin stock", tone: "danger" } as const;
  if (low) return { label: "Stock bajo", tone: "warning" } as const;
  return { label: "Disponible", tone: "success" } as const;
}

// Display the received balance without rounding a negative/small saldo to zero or hiding fractional amounts.
export function formatStockBalance(total: number | null | undefined) {
  if (total == null || !Number.isFinite(total)) return "—";
  return total.toLocaleString("es-AR", { maximumFractionDigits: 20 });
}
