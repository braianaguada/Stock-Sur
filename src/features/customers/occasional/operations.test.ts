import { describe, expect, it } from "vitest";
import type { BillingDocumentRow } from "@/features/billing/types";
import type { OccasionalAdjustment, OccasionalRemito, OccasionalSale } from "./operations";
import {
  buildOccasionalOperations,
  calculateOccasionalTotals,
  canCreateInvoiceBDraftForOccasionalOperation,
  filterOccasionalOperations,
  resolveOccasionalFiscalStatus,
} from "./operations";

const remito = (overrides: Partial<OccasionalRemito> = {}): OccasionalRemito => ({
  id: "remito-1",
  doc_type: "REMITO",
  customer_id: null,
  customer_kind: "GENERAL",
  internal_remito_type: null,
  customer_name: "Consumidor final",
  point_of_sale: 1,
  document_number: 42,
  issue_date: "2026-06-08",
  created_at: "2026-06-08T10:00:00.000Z",
  status: "EMITIDO",
  total: 100,
  origin_document_id: null,
  source_document_number_snapshot: null,
  technician_id: null,
  external_invoice_number: null,
  external_invoice_status: null,
  ...overrides,
});

const sale = (overrides: Partial<OccasionalSale> = {}): OccasionalSale => ({
  id: "sale-1",
  sold_at: "2026-06-08T10:15:00.000Z",
  business_date: "2026-06-08",
  amount_total: 100,
  payment_method: "POINT",
  receipt_kind: "REMITO",
  status: "REGISTRADA",
  document_id: "remito-1",
  customer_id: null,
  closure_id: null,
  receipt_reference: "0001-00000042",
  customer_name_snapshot: "Consumidor final",
  notes: null,
  ...overrides,
});

const billingDocument = (overrides: Partial<BillingDocumentRow> = {}): BillingDocumentRow => ({
  id: "billing-1",
  company_id: "company-1",
  source_type: "CASH_SALE_FROM_REMITO",
  source_id: "sale-1",
  source_remito_id: "remito-1",
  related_billing_document_id: null,
  document_kind: "INVOICE",
  invoice_type: "FACTURA_B",
  fiscal_status: "AUTHORIZED",
  provider: "AFIPSDK",
  environment: "dev",
  issuer_tax_id: null,
  issuer_name: null,
  issuer_tax_condition: null,
  receiver_name: "Consumidor final",
  receiver_doc_type: "DNI",
  receiver_doc_number: null,
  receiver_tax_condition: "CONSUMIDOR_FINAL",
  receiver_fiscal_snapshot: null,
  currency: "ARS",
  currency_rate: 1,
  subtotal: 100,
  discount_total: 0,
  tax_total: 0,
  total: 100,
  point_of_sale: 6,
  voucher_number: 1,
  voucher_full_number: "0006-00000001",
  voucher_date: "2026-06-08",
  cae: "CAE",
  cae_expires_at: null,
  authorized_at: "2026-06-08T10:30:00.000Z",
  authorized_by: "user-1",
  provider_errors: null,
  provider_observations: null,
  error_message: null,
  created_at: "2026-06-08T10:20:00.000Z",
  updated_at: "2026-06-08T10:30:00.000Z",
  ...overrides,
});

describe("occasional customer operations", () => {
  it("classifies pending, draft, authorized invoice and authorized credit note states", () => {
    expect(resolveOccasionalFiscalStatus({ remito: remito(), sale: sale(), invoiceB: null, creditNoteB: null })).toBe("PENDING_INVOICE_B");
    expect(resolveOccasionalFiscalStatus({ remito: remito(), sale: sale(), invoiceB: billingDocument({ fiscal_status: "DRAFT" }), creditNoteB: null })).toBe("DRAFT_BILLING");
    expect(resolveOccasionalFiscalStatus({ remito: remito(), sale: sale(), invoiceB: billingDocument(), creditNoteB: null })).toBe("INVOICE_B_AUTHORIZED");
    expect(resolveOccasionalFiscalStatus({
      remito: remito(),
      sale: sale(),
      invoiceB: billingDocument(),
      creditNoteB: billingDocument({
        id: "credit-1",
        source_type: "CREDIT_NOTE_FROM_INVOICE",
        document_kind: "CREDIT_NOTE",
        invoice_type: "NOTA_CREDITO_B",
        related_billing_document_id: "billing-1",
      }),
    })).toBe("CREDIT_NOTE_B_AUTHORIZED");
  });

  it("builds operations without mutating cash or customer account state", () => {
    const operations = buildOccasionalOperations({
      remitos: [remito()],
      sales: [sale()],
      billingDocuments: [],
    });

    expect(operations).toHaveLength(1);
    expect(operations[0].remito.customer_id).toBeNull();
    expect(operations[0].fiscalStatus).toBe("PENDING_INVOICE_B");
    expect(canCreateInvoiceBDraftForOccasionalOperation({
      operation: operations[0],
      billingEnabled: true,
      canCreateBilling: true,
    })).toBe(true);
  });

  it("calculates fiscal totals and filters by payment/fiscal status", () => {
    const invoice = billingDocument();
    const creditNote = billingDocument({
      id: "credit-1",
      source_type: "CREDIT_NOTE_FROM_INVOICE",
      source_id: "billing-1",
      document_kind: "CREDIT_NOTE",
      invoice_type: "NOTA_CREDITO_B",
      related_billing_document_id: "billing-1",
      total: 100,
      voucher_full_number: "0006-00000002",
    });
    const operations = buildOccasionalOperations({
      remitos: [remito(), remito({ id: "remito-2", document_number: 43, total: 50 })],
      sales: [sale(), sale({ id: "sale-2", document_id: "remito-2", amount_total: 50, payment_method: "EFECTIVO" })],
      billingDocuments: [invoice, creditNote],
    });

    const totals = calculateOccasionalTotals(operations);
    expect(totals.authorizedInvoiceBTotal).toBe(100);
    expect(totals.authorizedCreditNoteBTotal).toBe(100);
    expect(totals.netFiscalTotal).toBe(0);
    expect(totals.pendingInvoiceBTotal).toBe(50);

    expect(filterOccasionalOperations(operations, {
      search: "",
      paymentMethod: "EFECTIVO",
      fiscalStatus: "PENDING_INVOICE_B",
      closureStatus: "ALL",
    })).toHaveLength(1);
  });
});


describe("integridad de Consumidor Final", () => {
  const original = remito({ total: 1000 });
  const returned = remito({ id: "return-1", doc_type: "REMITO_DEVOLUCION", total: 300, origin_document_id: original.id });
  const originalSale = sale({ amount_total: 1000, status: "COMPROBANTADA", closure_id: "cl-open" });
  const adjustment: OccasionalAdjustment = {
    id: "adjust-1", document_id: returned.id, customer_id: null, refund_origin_cash_sale_id: originalSale.id,
    business_date: "2026-06-09", closure_id: "cl-closed", amount_total: 250, signed_amount: -250,
    cancelled_at: null, adjustment_kind: "REMITO_DEVOLUCION",
  };

  it("incluye sólo remitos emitidos comerciales y descuenta devolución documental sin inventar reintegro", () => {
    const operations = buildOccasionalOperations({
      remitos: [original,
        remito({ id: "internal", customer_kind: "INTERNO", total: 0, technician_id: "tech" }),
        remito({ id: "draft", status: "BORRADOR", total: 800 }),
        remito({ id: "annulled", status: "ANULADO", total: 500 }),
        returned],
      sales: [originalSale], billingDocuments: [], closures: [{ id: "cl-open", status: "ABIERTO" }],
    });
    expect(operations.map(row => row.id)).toEqual(expect.arrayContaining(["remito-1", "return-1"]));
    expect(operations).toHaveLength(2);
    expect(operations.find(row => row.id === returned.id)).toMatchObject({ amount: -300, sale: null, adjustment: null, fiscalStatus: "NOT_APPLICABLE" });
    expect(operations.find(row => row.id === original.id)?.closureStatus).toBe("PENDING_CLOSURE");
    expect(calculateOccasionalTotals(operations)).toMatchObject({
      operationsCount: 2, remitosCount: 1, returnsCount: 1, grossDocumentTotal: 1000,
      returnedDocumentTotal: 300, totalAmount: 700, cashSalesTotal: 1000, commercialAdjustmentTotal: 0,
      byPaymentMethod: { POINT: 1000 },
    });
  });

  it("separa un ajuste comercial realmente registrado y no lo resta al medio original", () => {
    const operations = buildOccasionalOperations({
      remitos: [original, returned], sales: [originalSale], adjustments: [adjustment],
      billingDocuments: [], closures: [{ id: "cl-open", status: "ABIERTO" }, { id: "cl-closed", status: "CERRADO" }],
    });
    expect(operations.find(row => row.id === returned.id)).toMatchObject({
      adjustment, closureStatus: "IN_CLOSED_CASH", amount: -300, date: returned.issue_date,
    });
    expect(calculateOccasionalTotals(operations)).toMatchObject({
      totalAmount: 700, commercialAdjustmentTotal: -250, cashAdjustmentsCount: 1,
      cashSalesTotal: 1000, byPaymentMethod: { POINT: 1000 },
    });
  });

  it("agrupa por emisión aunque el original y ajuste sean de otra fecha, sin introducir una venta fuera del cohort", () => {
    const operations = buildOccasionalOperations({
      remitos: [returned], origins: [{ ...original, issue_date: "2026-06-01" }], sales: [originalSale],
      adjustments: [adjustment], billingDocuments: [],
    });
    expect(calculateOccasionalTotals(operations)).toMatchObject({ operationsCount: 1, totalAmount: -300, cashSalesTotal: 0, commercialAdjustmentTotal: -250 });
  });

  it("excluye devoluciones de un original interno o registrado, y advierte las de origen ausente", () => {
    const invalid = remito({ id: "missing", doc_type: "REMITO_DEVOLUCION", origin_document_id: "absent" });
    const wrong = { ...returned, id: "registered-return", origin_document_id: "registered" };
    const operations = buildOccasionalOperations({
      remitos: [returned, wrong, invalid, remito({ id: "legacy-tech", technician_id: "tech" })],
      origins: [{ ...original, customer_kind: "INTERNO" }, remito({ id: "registered", customer_id: "customer" })],
      sales: [], billingDocuments: [],
    });
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({ id: "missing", amount: null });
    expect(calculateOccasionalTotals(operations)).toMatchObject({ unverifiedReturnsCount: 1, totalAmount: 0 });
  });

  it.each([null, "different-sale"])("no presume vínculo financiero de un ajuste legado o contradictorio (%s)", refund_origin_cash_sale_id => {
    const operations = buildOccasionalOperations({
      remitos: [original, returned], sales: [originalSale],
      adjustments: [{ ...adjustment, refund_origin_cash_sale_id }], billingDocuments: [],
    });
    expect(operations.find(row => row.id === returned.id)).toMatchObject({ adjustment: null, adjustmentUnverified: true });
    expect(calculateOccasionalTotals(operations)).toMatchObject({ commercialAdjustmentTotal: 0, unverifiedAdjustmentsCount: 1 });
  });

  it("ignora ajuste anulado y venta anulada aunque existan referencias", () => {
    const operations = buildOccasionalOperations({
      remitos: [original, returned], sales: [{ ...originalSale, status: "ANULADA" }],
      adjustments: [{ ...adjustment, cancelled_at: "2026-06-09" }], billingDocuments: [],
    });
    expect(calculateOccasionalTotals(operations)).toMatchObject({ totalAmount: 700, cashSalesCount: 0, cashAdjustmentsCount: 0, withoutSaleCount: 1 });
  });

  it("no atribuye cobros duplicados ni de otro cliente", () => {
    const operations = buildOccasionalOperations({
      remitos: [original, remito({ id: "other", total: 10 })],
      sales: [originalSale, { ...originalSale, id: "duplicate" }, sale({ id: "other-sale", document_id: "other", customer_id: "other-customer" })],
      billingDocuments: [],
    });
    expect(operations.every(row => row.sale === null && row.closureStatus === "UNVERIFIED")).toBe(true);
    expect(calculateOccasionalTotals(operations).cashSalesTotal).toBe(0);
  });

  it("fiscal neto separado, NC parciales acumuladas una sola vez, borrador posterior no suplanta factura autorizada", () => {
    const invoice = billingDocument({ total: 1000 });
    const note1 = billingDocument({ id: "nc-1", source_type: "CREDIT_NOTE_FROM_INVOICE", source_id: invoice.id,
      related_billing_document_id: invoice.id, document_kind: "CREDIT_NOTE", invoice_type: "NOTA_CREDITO_B", total: 200 });
    const note2 = { ...note1, id: "nc-2", total: 100 };
    const operations = buildOccasionalOperations({
      remitos: [original, returned], sales: [originalSale], adjustments: [adjustment],
      billingDocuments: [invoice, invoice, note1, note2, note2, billingDocument({ id: "draft-new", fiscal_status: "DRAFT", created_at: "2026-06-09", total: 2000 })],
    });
    expect(operations.find(row => row.id === original.id)?.invoiceB?.id).toBe(invoice.id);
    expect(calculateOccasionalTotals(operations)).toMatchObject({
      totalAmount: 700, cashSalesTotal: 1000, commercialAdjustmentTotal: -250,
      authorizedInvoiceBTotal: 1000, authorizedCreditNoteBTotal: 300, netFiscalTotal: 700,
      invoiceBAuthorizedCount: 1, creditNoteBAuthorizedCount: 2,
    });
  });

  it("usa el origen fiscal sólo como evidencia de vínculo y no como venta adicional", () => {
    const operation = buildOccasionalOperations({ remitos: [original], sales: [], fiscalSourceSales: [{id: originalSale.id, document_id: original.id}], billingDocuments: [billingDocument({ total: 1000 })] })[0];
    expect(operation).toMatchObject({sale:null,fiscalStatus:"INVOICE_B_AUTHORIZED"});
    expect(calculateOccasionalTotals([operation])).toMatchObject({cashSalesTotal:0,authorizedInvoiceBTotal:1000,totalAmount:1000});
  });

  it("retiene importes documentales aunque Caja/Fiscal no sean accesibles, sin fingir estados verificados", () => {
    const operations = buildOccasionalOperations({
      remitos: [original, returned], sales: [originalSale], billingDocuments: [billingDocument()],
      cashAvailable: false, fiscalAvailable: false,
    });
    expect(operations.every(row => row.fiscalStatus === "UNAVAILABLE" && row.closureStatus === "UNAVAILABLE" && !row.sale)).toBe(true);
    expect(calculateOccasionalTotals(operations)).toMatchObject({ totalAmount: 700, cashSalesCount: 0, invoiceBAuthorizedCount: 0 });
  });
});
