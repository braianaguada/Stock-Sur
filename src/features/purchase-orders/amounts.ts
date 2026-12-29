import type { SupplierPurchaseOrder } from "./types";

export function orderAmountBreakdown(net: number, order: Pick<SupplierPurchaseOrder, "vat_rate_snapshot" | "freight_rate_snapshot">) {
  const vatRate = order.vat_rate_snapshot ?? 0, freightRate = order.freight_rate_snapshot ?? 0;
  const vat = net * vatRate / 100, freight = net * freightRate / 100;
  return { net, vat, freight, total: net + vat + freight, hasCharges: vatRate !== 0 || freightRate !== 0 };
}
