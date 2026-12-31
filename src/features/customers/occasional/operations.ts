import type { BillingDocumentRow } from "@/features/billing/types";
import type { CashSaleRow, PaymentMethod, RemitoOption } from "@/features/cash/types";
import type { CustomerKind, InternalRemitoType } from "@/features/documents/types";

export type OccasionalRemito = Omit<RemitoOption, "customer_name"> & {
  customer_name: string | null;
  customer_kind: CustomerKind;
  internal_remito_type: InternalRemitoType | null;
};
export type OccasionalSale = CashSaleRow & { customer_id: string | null };
export type OccasionalFiscalSource = Pick<OccasionalSale, "id" | "document_id">;
export type OccasionalAdjustment = {
  id: string;
  document_id: string;
  customer_id: string | null;
  refund_origin_cash_sale_id: string | null;
  business_date: string;
  closure_id: string | null;
  amount_total: number;
  signed_amount: number;
  cancelled_at: string | null;
  adjustment_kind: string;
};
export type OccasionalFiscalDocument = Pick<BillingDocumentRow,
  "id" | "source_type" | "source_id" | "source_remito_id" | "related_billing_document_id" |
  "document_kind" | "invoice_type" | "fiscal_status" | "total" | "voucher_full_number" | "created_at">;
export type OccasionalClosure = { id: string; status: string };

export type OccasionalFiscalStatus =
  | "PENDING_INVOICE_B"
  | "DRAFT_BILLING"
  | "INVOICE_B_AUTHORIZED"
  | "CREDIT_NOTE_B_AUTHORIZED"
  | "REJECTED_BILLING"
  | "CANCELLED"
  | "UNKNOWN"
  | "NOT_APPLICABLE"
  | "UNAVAILABLE";

export type OccasionalClosureStatus = "PENDING_CLOSURE" | "IN_CLOSED_CASH" | "WITHOUT_CASH_SALE" | "UNAVAILABLE" | "UNVERIFIED";
export type OccasionalOperation = {
  id: string;
  date: string;
  remito: OccasionalRemito;
  sale: OccasionalSale | null;
  adjustment: OccasionalAdjustment | null;
  adjustmentUnverified: boolean;
  invoiceB: OccasionalFiscalDocument | null;
  creditNoteB: OccasionalFiscalDocument | null;
  fiscalDocuments: OccasionalFiscalDocument[];
  fiscalStatus: OccasionalFiscalStatus;
  closureStatus: OccasionalClosureStatus;
  // Signed document amount; null is an unverified commercial return, not zero.
  amount: number | null;
};

export type OccasionalOperationFilters = {
  search: string;
  paymentMethod: PaymentMethod | "ALL";
  fiscalStatus: OccasionalFiscalStatus | "ALL";
  closureStatus: OccasionalClosureStatus | "ALL";
};

export type OccasionalTotals = {
  operationsCount: number;
  remitosCount: number;
  returnsCount: number;
  unverifiedReturnsCount: number;
  cashSalesCount: number;
  cashSalesTotal: number;
  cashAdjustmentsCount: number;
  commercialAdjustmentTotal: number;
  unverifiedAdjustmentsCount: number;
  withoutSaleCount: number;
  grossDocumentTotal: number;
  returnedDocumentTotal: number;
  totalAmount: number;
  authorizedInvoiceBTotal: number;
  authorizedCreditNoteBTotal: number;
  pendingInvoiceBTotal: number;
  netFiscalTotal: number;
  invoiceBAuthorizedCount: number;
  creditNoteBAuthorizedCount: number;
  pendingInvoiceBCount: number;
  draftBillingCount: number;
  rejectedBillingCount: number;
  electronicPendingCount: number;
  byPaymentMethod: Partial<Record<PaymentMethod, number>>;
};

const DRAFT_STATUSES = new Set<BillingDocumentRow["fiscal_status"]>([
  "DRAFT", "BLOCKED", "READY_TO_AUTHORIZE", "AUTHORIZING",
]);
const ELECTRONIC_PAYMENT_METHODS = new Set<PaymentMethod>(["POINT", "TRANSFERENCIA", "EFECTIVO_FACTURABLE"]);
const REFUNDABLE_PAYMENT_METHODS = new Set<PaymentMethod>(["EFECTIVO", "EFECTIVO_REMITO", "EFECTIVO_FACTURABLE", "POINT", "TRANSFERENCIA"]);

const latestDocument = (documents: OccasionalFiscalDocument[]) => [...documents].sort((a, b) =>
  Number(b.fiscal_status === "AUTHORIZED") - Number(a.fiscal_status === "AUTHORIZED") ||
  b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))[0] ?? null;

function cents(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
  const result = Math.round(Number(value) * 100);
  return Number.isSafeInteger(result) ? result : null;
}
const moneyValue = (value: number | null | undefined) => (cents(value) ?? 0) / 100;
const addMoney = (a: number, b: number) => ((cents(a) ?? 0) + (cents(b) ?? 0)) / 100;

export function isEligibleOccasionalDocument(remito: OccasionalRemito) {
  return remito.status === "EMITIDO"
    && remito.customer_kind === "GENERAL"
    && remito.customer_id === null
    && remito.technician_id === null
    && remito.internal_remito_type === null
    && (remito.doc_type === "REMITO" || remito.doc_type === "REMITO_DEVOLUCION");
}

export function resolveOccasionalFiscalStatus(params: {
  remito: Pick<RemitoOption, "status">;
  sale: Pick<CashSaleRow, "status" | "receipt_kind"> | null;
  invoiceB: OccasionalFiscalDocument | null;
  creditNoteB: OccasionalFiscalDocument | null;
}): OccasionalFiscalStatus {
  const { remito, sale, invoiceB, creditNoteB } = params;
  if (remito.status === "ANULADO" || sale?.status === "ANULADA") return "CANCELLED";
  if (creditNoteB?.invoice_type === "NOTA_CREDITO_B" && creditNoteB.fiscal_status === "AUTHORIZED") return "CREDIT_NOTE_B_AUTHORIZED";
  if (invoiceB?.invoice_type === "FACTURA_B" && invoiceB.fiscal_status === "AUTHORIZED") return "INVOICE_B_AUTHORIZED";
  if (invoiceB?.invoice_type === "FACTURA_B" && invoiceB.fiscal_status === "REJECTED") return "REJECTED_BILLING";
  if (invoiceB?.invoice_type === "FACTURA_B" && DRAFT_STATUSES.has(invoiceB.fiscal_status)) return "DRAFT_BILLING";
  if (sale && sale.receipt_kind === "REMITO") return "PENDING_INVOICE_B";
  return "UNKNOWN";
}

function pushTo<T>(map: Map<string, T[]>, id: string, value: T) {
  const bucket = map.get(id) ?? [];
  bucket.push(value);
  map.set(id, bucket);
}

export function buildOccasionalOperations(params: {
  remitos: OccasionalRemito[];
  origins?: OccasionalRemito[];
  externalReferenceDocuments?: OccasionalRemito[];
  sales: OccasionalSale[];
  fiscalSourceSales?: OccasionalFiscalSource[];
  billingDocuments: OccasionalFiscalDocument[];
  adjustments?: OccasionalAdjustment[];
  closures?: OccasionalClosure[];
  cashAvailable?: boolean;
  fiscalAvailable?: boolean;
}): OccasionalOperation[] {
  const cashAvailable = params.cashAvailable !== false;
  const fiscalAvailable = params.fiscalAvailable !== false;
  const documentsById = new Map([...params.remitos, ...(params.origins ?? [])].map(doc => [doc.id, doc]));
  const eligibleRemitoIds = new Set([...documentsById.values()].filter(doc => isEligibleOccasionalDocument(doc) && doc.doc_type === "REMITO").map(doc => doc.id));
  const salesByDocumentId = new Map<string, OccasionalSale[]>();
  const saleOwner = new Map<string, string>();
  const ambiguousReferenceIds = new Set<string>();
  const externalReferences = new Map<string, OccasionalRemito[]>();
  // Reference-only links are valid only when the active external reference identifies exactly one remito in the company.
  for (const doc of new Map((params.externalReferenceDocuments ?? []).map(row => [row.id, row])).values()) {
    const reference = doc.external_invoice_number;
    if (doc.doc_type === "REMITO" && doc.status === "EMITIDO" && doc.external_invoice_status === "ACTIVE" && reference && reference === reference.trim()) {
      pushTo(externalReferences, reference, doc);
    }
  }
  const salesById = new Map([...params.sales, ...(params.fiscalSourceSales ?? [])].map(sale => [sale.id, sale]));
  const adjustmentsByDocumentId = new Map<string, OccasionalAdjustment[]>();
  const closureById = new Map((params.closures ?? []).map(closure => [closure.id, closure.status]));

  // Only exact, active document links. A cancelled sale or a return cannot act as a sale.
  if (cashAvailable) {
    for (const sale of params.sales) {
      if (sale.status === "ANULADA") continue;
      let owner = sale.document_id;
      if (!owner && sale.receipt_kind === "FACTURA" && sale.receipt_reference) {
        const matches = externalReferences.get(sale.receipt_reference) ?? [];
        if (matches.length === 1) owner = matches[0].id;
        else for (const match of matches) ambiguousReferenceIds.add(match.id);
      }
      if (!owner || !eligibleRemitoIds.has(owner)) continue;
      pushTo(salesByDocumentId, owner, sale);
      saleOwner.set(sale.id, owner);
    }
    for (const adjustment of params.adjustments ?? []) {
      if (!adjustment.cancelled_at && adjustment.adjustment_kind === "REMITO_DEVOLUCION") {
        pushTo(adjustmentsByDocumentId, adjustment.document_id, adjustment);
      }
    }
  }
  const verifiedSale = (id: string) => {
    const candidates = salesByDocumentId.get(id) ?? [];
    if (candidates.length !== 1 || ambiguousReferenceIds.has(id)) return null;
    const candidate = candidates[0];
    return candidate.customer_id === null && candidate.receipt_kind !== "REMITO_DEVOLUCION"
      && candidate.payment_method !== "CUENTA_CORRIENTE" && (cents(candidate.amount_total) ?? -1) > 0
      ? candidate : null;
  };
  const invoicesByDocumentId = new Map<string, OccasionalFiscalDocument[]>();
  const invoiceOwner = new Map<string, string>();
  const creditNotesByInvoiceId = new Map<string, OccasionalFiscalDocument[]>();
  const uniqueFiscalDocuments = [...new Map(params.billingDocuments.map(document => [document.id, document])).values()];

  if (fiscalAvailable) {
    for (const document of uniqueFiscalDocuments) {
      if (document.invoice_type !== "FACTURA_B" || document.document_kind !== "INVOICE"
        || document.source_type !== "CASH_SALE_FROM_REMITO") continue;
      const sourceSale = salesById.get(document.source_id);
      // If two exact references disagree, do not attribute the fiscal document twice or guess its owner.
      const sourceOwner = sourceSale?.document_id ?? (sourceSale ? saleOwner.get(sourceSale.id) : undefined);
      if (sourceSale && document.source_remito_id && sourceOwner !== document.source_remito_id) continue;
      const owner = document.source_remito_id ?? sourceOwner;
      if (!owner || !eligibleRemitoIds.has(owner)) continue;
      if (!document.source_remito_id && verifiedSale(owner)?.id !== sourceSale?.id) continue;
      pushTo(invoicesByDocumentId, owner, document);
      invoiceOwner.set(document.id, owner);
    }
    for (const document of uniqueFiscalDocuments) {
      if (document.invoice_type !== "NOTA_CREDITO_B" || document.document_kind !== "CREDIT_NOTE"
        || document.source_type !== "CREDIT_NOTE_FROM_INVOICE") continue;
      const invoiceId = document.related_billing_document_id;
      if (!invoiceId || document.source_id !== invoiceId) continue;
      const owner = invoiceOwner.get(invoiceId);
      if (!owner || (document.source_remito_id && document.source_remito_id !== owner)) continue;
      pushTo(creditNotesByInvoiceId, invoiceId, document);
    }
  }

  const resolveClosure = (closureId: string | null): OccasionalClosureStatus => {
    if (!closureId) return "PENDING_CLOSURE";
    const status = closureById.get(closureId);
    if (status === "CERRADO") return "IN_CLOSED_CASH";
    if (status === "ABIERTO") return "PENDING_CLOSURE";
    return "UNVERIFIED";
  };

  const operations: OccasionalOperation[] = [];
  for (const remito of params.remitos) {
    if (!isEligibleOccasionalDocument(remito)) continue;
    const isReturn = remito.doc_type === "REMITO_DEVOLUCION";
    const origin = isReturn && remito.origin_document_id ? documentsById.get(remito.origin_document_id) : undefined;
    // A wrongly classified historical return must not bring a registered/internal customer into this view.
    if (isReturn && origin && (!isEligibleOccasionalDocument(origin) || origin.doc_type !== "REMITO")) continue;
    const documentAmount = cents(remito.total);
    const validReturn = !!origin && documentAmount !== null && documentAmount >= 0
      && (cents(origin.total) ?? -1) >= documentAmount;
    const amount = isReturn ? (validReturn ? -documentAmount! / 100 : null) : (documentAmount !== null && documentAmount >= 0 ? documentAmount / 100 : null);
    const sale = isReturn ? null : verifiedSale(remito.id);
    const returnAdjustments = isReturn ? adjustmentsByDocumentId.get(remito.id) ?? [] : [];
    const originalSale = origin ? verifiedSale(origin.id) : null;
    const candidate = returnAdjustments.length === 1 ? returnAdjustments[0] : null;
    const adjustmentAmount = cents(candidate?.amount_total);
    const adjustment = validReturn && candidate && originalSale && candidate.customer_id === null &&
      candidate.refund_origin_cash_sale_id === originalSale.id &&
      originalSale.status === "COMPROBANTADA" && REFUNDABLE_PAYMENT_METHODS.has(originalSale.payment_method)
      && adjustmentAmount !== null && adjustmentAmount > 0 &&
      adjustmentAmount <= documentAmount! && adjustmentAmount <= (cents(originalSale.amount_total) ?? -1) &&
      cents(candidate.signed_amount) === -adjustmentAmount ? candidate : null;
    const adjustmentUnverified = returnAdjustments.length > 0 && !adjustment;
    const invoices = isReturn ? [] : invoicesByDocumentId.get(remito.id) ?? [];
    const notes = invoices.flatMap(invoice => creditNotesByInvoiceId.get(invoice.id) ?? []);
    const invoiceB = latestDocument(invoices);
    const creditNoteB = latestDocument(notes);
    const fiscalStatus = !fiscalAvailable ? "UNAVAILABLE" : isReturn ? "NOT_APPLICABLE" :
      resolveOccasionalFiscalStatus({ remito, sale, invoiceB, creditNoteB });
    const closureStatus = !cashAvailable ? "UNAVAILABLE" : sale ? resolveClosure(sale.closure_id)
      : adjustment ? resolveClosure(adjustment.closure_id)
      : adjustmentUnverified || ambiguousReferenceIds.has(remito.id) || (salesByDocumentId.get(remito.id)?.length ?? 0) > 0 ? "UNVERIFIED" : "WITHOUT_CASH_SALE";
    operations.push({
      id: remito.id, date: remito.issue_date, remito, sale, adjustment, adjustmentUnverified,
      invoiceB, creditNoteB, fiscalDocuments: [...invoices, ...notes], fiscalStatus, closureStatus, amount,
    });
  }
  return operations.sort((a, b) => b.date.localeCompare(a.date) || b.remito.created_at.localeCompare(a.remito.created_at) || b.id.localeCompare(a.id));
}

export function filterOccasionalOperations(operations: OccasionalOperation[], filters: OccasionalOperationFilters) {
  const search = filters.search.trim().toLowerCase();
  return operations.filter(operation => {
    if (filters.paymentMethod !== "ALL" && operation.sale?.payment_method !== filters.paymentMethod) return false;
    if (filters.fiscalStatus !== "ALL" && operation.fiscalStatus !== filters.fiscalStatus) return false;
    if (filters.closureStatus !== "ALL" && operation.closureStatus !== filters.closureStatus) return false;
    if (!search) return true;
    return [
      operation.remito.customer_name, operation.remito.document_number,
      operation.remito.source_document_number_snapshot,
      operation.sale?.receipt_reference, operation.sale?.customer_name_snapshot,
      ...operation.fiscalDocuments.map(document => document.voucher_full_number),
    ].some(value => String(value ?? "").toLowerCase().includes(search));
  });
}

export function calculateOccasionalTotals(operations: OccasionalOperation[]): OccasionalTotals {
  const countedFiscalIds = new Set<string>();
  return operations.reduce<OccasionalTotals>((totals, operation) => {
    totals.operationsCount += 1;
    const isReturn = operation.remito.doc_type === "REMITO_DEVOLUCION";
    if (isReturn) {
      totals.returnsCount += 1;
      if (operation.amount === null) totals.unverifiedReturnsCount += 1;
      else totals.returnedDocumentTotal = addMoney(totals.returnedDocumentTotal, -operation.amount);
    } else {
      totals.remitosCount += 1;
      totals.grossDocumentTotal = addMoney(totals.grossDocumentTotal, operation.amount ?? 0);
      if (!operation.sale && operation.closureStatus !== "UNAVAILABLE") totals.withoutSaleCount += 1;
    }
    if (operation.sale) {
      totals.cashSalesCount += 1;
      const amount = moneyValue(operation.sale.amount_total);
      totals.cashSalesTotal = addMoney(totals.cashSalesTotal, amount);
      const paymentKey = operation.sale.payment_method;
      totals.byPaymentMethod[paymentKey] = addMoney(totals.byPaymentMethod[paymentKey] ?? 0, amount);
    }
    if (operation.adjustment) {
      totals.cashAdjustmentsCount += 1;
      totals.commercialAdjustmentTotal = addMoney(totals.commercialAdjustmentTotal, moneyValue(operation.adjustment.signed_amount));
    }
    if (operation.adjustmentUnverified) totals.unverifiedAdjustmentsCount += 1;
    totals.totalAmount = addMoney(totals.grossDocumentTotal, -totals.returnedDocumentTotal);
    for (const doc of operation.fiscalDocuments) {
      if (countedFiscalIds.has(doc.id) || doc.fiscal_status !== "AUTHORIZED") continue;
      countedFiscalIds.add(doc.id);
      if (doc.invoice_type === "FACTURA_B") {
        totals.authorizedInvoiceBTotal = addMoney(totals.authorizedInvoiceBTotal, moneyValue(doc.total));
        totals.invoiceBAuthorizedCount += 1;
      } else if (doc.invoice_type === "NOTA_CREDITO_B") {
        totals.authorizedCreditNoteBTotal = addMoney(totals.authorizedCreditNoteBTotal, moneyValue(doc.total));
        totals.creditNoteBAuthorizedCount += 1;
      }
    }
    if (operation.sale && ["PENDING_INVOICE_B", "DRAFT_BILLING", "REJECTED_BILLING"].includes(operation.fiscalStatus)) {
      totals.pendingInvoiceBTotal = addMoney(totals.pendingInvoiceBTotal, moneyValue(operation.sale.amount_total));
      totals.pendingInvoiceBCount += operation.fiscalStatus === "PENDING_INVOICE_B" ? 1 : 0;
      if (ELECTRONIC_PAYMENT_METHODS.has(operation.sale.payment_method)) totals.electronicPendingCount += 1;
    }
    if (operation.fiscalStatus === "DRAFT_BILLING") totals.draftBillingCount += 1;
    if (operation.fiscalStatus === "REJECTED_BILLING") totals.rejectedBillingCount += 1;
    totals.netFiscalTotal = addMoney(totals.authorizedInvoiceBTotal, -totals.authorizedCreditNoteBTotal);
    return totals;
  }, {
    operationsCount: 0, remitosCount: 0, returnsCount: 0, unverifiedReturnsCount: 0,
    cashSalesCount: 0, cashSalesTotal: 0, cashAdjustmentsCount: 0, commercialAdjustmentTotal: 0,
    unverifiedAdjustmentsCount: 0, withoutSaleCount: 0, grossDocumentTotal: 0, returnedDocumentTotal: 0, totalAmount: 0,
    authorizedInvoiceBTotal: 0, authorizedCreditNoteBTotal: 0, pendingInvoiceBTotal: 0, netFiscalTotal: 0,
    invoiceBAuthorizedCount: 0, creditNoteBAuthorizedCount: 0, pendingInvoiceBCount: 0, draftBillingCount: 0,
    rejectedBillingCount: 0, electronicPendingCount: 0, byPaymentMethod: {},
  });
}

export function canCreateInvoiceBDraftForOccasionalOperation(params: {
  operation: OccasionalOperation;
  billingEnabled: boolean;
  canCreateBilling: boolean;
}) {
  return Boolean(params.billingEnabled && params.canCreateBilling
    && params.operation.remito.doc_type === "REMITO"
    && params.operation.fiscalStatus === "PENDING_INVOICE_B"
    && params.operation.sale?.status !== "ANULADA"
    && params.operation.sale?.receipt_kind === "REMITO"
    && params.operation.sale?.document_id === params.operation.remito.id
    && !params.operation.invoiceB);
}
