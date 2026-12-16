/** Read-only allocation for presentation. Never recomputes a document's final total. */
export function buildPrintVat(
  amounts: number[],
  saved: { subtotal: number | null | undefined; tax_total: number | null | undefined; total: number | null | undefined },
  rate: number,
  source: "gross" | "net",
) {
  const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100);
  if (!amounts.length || !Number.isFinite(rate) || rate <= 0
    || saved.subtotal == null || saved.tax_total == null || saved.total == null
    || [...amounts, saved.subtotal, saved.tax_total, saved.total].some((amount) => !Number.isFinite(Number(amount)) || Number(amount) < 0)) return null;
  const subtotal = cents(Number(saved.subtotal));
  const tax = cents(Number(saved.tax_total));
  const total = cents(Number(saved.total));
  const base = amounts.map((amount) => cents(amount));
  const expected = source === "gross" ? total : subtotal;
  if (subtotal + tax !== total || base.reduce((sum, amount) => sum + amount, 0) !== expected) return null;
  const expectedNet = source === "gross" ? Math.round(total * 100 / (100 + rate)) : subtotal;
  const expectedTax = source === "gross" ? total - expectedNet : Math.round(subtotal * rate / 100);
  if (expectedNet !== subtotal || expectedTax !== tax) return null;

  const rows = base.map((amount) => {
    const net = source === "gross" ? Math.round(amount * 100 / (100 + rate)) : amount;
    const vat = source === "gross" ? amount - net : Math.round(net * rate / 100);
    return { net: net / 100, vat: vat / 100, gross: (net + vat) / 100 };
  });
  const rowNet = rows.reduce((sum, row) => sum + cents(row.net), 0);
  const rowVat = rows.reduce((sum, row) => sum + cents(row.vat), 0);
  const deltaNet = subtotal - rowNet;
  const deltaVat = tax - rowVat;
  return { rows, adjustment: { net: deltaNet / 100, vat: deltaVat / 100, gross: (deltaNet + deltaVat) / 100 } };
}

export function formatPrintUnitPrice(value: number | string | null | undefined, currency: string) {
  return value == null ? "—" : Number(value).toLocaleString("es-AR", {
    style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 4,
  });
}

export const PRINT_AMOUNTS_CSS = `
  .amounts-table{font-variant-numeric:tabular-nums}
  .amounts-table th{line-height:1.2}
  .amounts-table th small{display:block;font-size:inherit;font-weight:500;letter-spacing:0;text-transform:none}
  .amounts-table .c-qty{width:15mm}
  .amounts-table .c-price{width:25mm;text-align:right;overflow-wrap:anywhere}
  .amounts-table .c-line-vat{width:23mm}
  .amounts-table .c-total-price{width:28mm;color:var(--amount-ink);font-weight:800;background:var(--amount-soft)}
  .amounts-table .vat-adjustment td{color:#475569;background:#f4f7fb}
  .amounts-summary.summary-row{display:block}
  .amounts-summary.summary-row .totals{border:0;border-radius:0;background:none;padding:0}
  .amounts-summary .totals-line{font-size:9pt;line-height:1.2;padding:1mm 0;gap:3mm;align-items:baseline}
  .amounts-summary .grand-total{display:flex;align-items:baseline;justify-content:space-between;gap:4mm;border-color:var(--amount-accent);padding:2mm 0 0}
  .amounts-summary .grand-total span{font-size:9pt;font-weight:800;letter-spacing:0;text-transform:none;color:#182c45}
  .amounts-summary .grand-total strong{margin:0;font-size:16pt;color:#182c45;text-align:right;overflow-wrap:anywhere}
  .amounts-summary.summary-row .signature-row{margin-top:8mm}
`;
