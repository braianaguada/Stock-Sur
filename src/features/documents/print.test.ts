import { describe, expect, it } from "vitest";
import { DEFAULT_COMPANY_SETTINGS } from "@/contexts/company-brand-context";
import { buildDocumentPrintHtml } from "./print";
import type { DocLineRow, DocRow } from "./types";

const document: DocRow = {
  id: "doc-1",
  doc_type: "REMITO",
  status: "EMITIDO",
  point_of_sale: 9,
  document_number: 32,
  issue_date: "2026-05-06",
  customer_id: "customer-1",
  technician_id: "tech-1",
  origin_document_id: null,
  customer_name: "Cliente Demo",
  customer_tax_id: "20-12345678-9",
  customer_tax_condition: "Responsable inscripto",
  customer_kind: "GENERAL",
  internal_remito_type: null,
  payment_terms: "Contado",
  delivery_address: "Deposito central",
  salesperson: "Ventas",
  valid_until: null,
  price_list_id: null,
  source_document_id: null,
  source_document_type: "PRESUPUESTO",
  source_document_number_snapshot: "0009-00000012",
  external_invoice_number: "FA-0001-00000123",
  external_invoice_date: "2026-05-05",
  external_invoice_status: "ACTIVE",
  notes: "Entregar con remito firmado",
  subtotal: 100,
  tax_total: 21,
  total: 121,
  created_at: "2026-05-06T12:00:00.000Z",
};

const line: Pick<
  DocLineRow,
  "line_order" | "sku_snapshot" | "description" | "quantity" | "unit" | "unit_price" | "line_total"
> = {
  line_order: 1,
  sku_snapshot: "SS-000015",
  description: "Aceite - refrigeracion",
  quantity: 2,
  unit: "un",
  unit_price: 50,
  line_total: 100,
};

describe("buildDocumentPrintHtml", () => {
  it.each(["PRESUPUESTO", "REMITO"] as const)("compact mode keeps the saved price and hides the tax allocation for %s", (doc_type) => {
    const saved = Object.freeze({ ...document, doc_type });
    const lines = [Object.freeze({ ...line, unit_price: 60.5, line_total: 121 })];
    const html = buildDocumentPrintHtml({ document: saved, lines, companySettings: DEFAULT_COMPANY_SETTINGS, vatDisplay: "compact" });
    expect(html).toContain("60,50");
    expect(html).toContain("121,00");
    expect(html).toContain(">Importe</th>");
    expect(html).not.toContain("IVA incluido (21%)");
    expect(html).not.toContain("Subtotal neto (sin IVA)");
    expect(html).not.toContain("IVA<small>21 %</small>");
    expect(html).not.toContain("Ajuste de redondeo</td>");
    expect(saved).toMatchObject({ subtotal: 100, tax_total: 21, total: 121 });
  });
  it("does not introduce amounts in a non-valued remito in compact mode", () => {
    const html = buildDocumentPrintHtml({ document: { ...document, subtotal: 0, tax_total: 0, total: 0 }, lines: [{ ...line, unit_price: 0, line_total: 0 }], companySettings: DEFAULT_COMPANY_SETTINGS, vatDisplay: "compact" });
    expect(html).not.toContain(">Unitario");
    expect(html).not.toContain(">Total valorizado");
    expect(html).not.toContain(">IVA incluido");
  });
  it("muestra el neto e IVA incluidos sin aumentar el total manual", () => {
    const html = buildDocumentPrintHtml({ document: { ...document, subtotal: 223140.50, tax_total: 46859.50, total: 270000 }, lines: [], companySettings: DEFAULT_COMPANY_SETTINGS });
    expect(html).toContain("Subtotal neto");
    expect(html).toContain("IVA incluido (21%)");
    for (const amount of [223140.50, 46859.50, 270000]) {
      expect(html).toContain(new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(amount));
    }
  });
  it.each(["PRESUPUESTO", "REMITO"] as const)("displays included VAT by line for %s", (doc_type) => {
    const html = buildDocumentPrintHtml({ document: { ...document, doc_type }, lines: [{ ...line, unit_price: 60.5, line_total: 121 }], companySettings: DEFAULT_COMPANY_SETTINGS });
    expect(html).toContain("Unitario<small>sin IVA</small>");
    expect(html).toContain("IVA<small>21 %</small>");
    expect(html).toContain("Total<small>con IVA</small>");
    expect(html).toContain("121,00");
    expect(html).not.toContain("Ajuste de redondeo</td>");
  });

  it("keeps unvalued remitos free of price columns and totals", () => {
    const html = buildDocumentPrintHtml({ document: { ...document, subtotal: 0, tax_total: 0, total: 0 }, lines: [{ ...line, unit_price: 0, line_total: 0 }], companySettings: DEFAULT_COMPANY_SETTINGS });
    expect(html).toContain("Aceite - refrigeracion");
    expect(html).not.toContain(">Unitario");
    expect(html).not.toContain(">Total valorizado");
    expect(html).not.toContain(">IVA incluido");
  });

  it("destaca visualmente las notas para impresión", () => {
    const html = buildDocumentPrintHtml({
      document: { ...document, notes: "Entregar únicamente por la mañana" },
      lines: [],
      companySettings: DEFAULT_COMPANY_SETTINGS,
    });
    expect(html).toContain("Entregar únicamente por la mañana");
    expect(html).toContain(".notes{min-height:17mm;border:2px solid var(--accent)");
    expect(html).toContain("font-size:10px;font-weight:700");
  });

  it("builds a compact fixed A4 print layout with document data", () => {
    const html = buildDocumentPrintHtml({
      document,
      lines: [line],
      companySettings: {
        ...DEFAULT_COMPANY_SETTINGS,
        app_name: "Alpataco Refrigeracion",
        legal_name: "Alpataco Refrigeracion SRL",
        tax_id: "30-12345678-1",
        document_footer: "Footer configurado",
      },
      technicianName: "Tecnico Demo",
    });

    expect(html).toContain("@page{size:A4 portrait;margin:0}");
    expect(html).toContain(".sheet{width:210mm;min-height:297mm");
    expect(html).toContain(".content{display:flex;min-height:calc(297mm - 4px);flex:1;flex-direction:column;padding:10mm 11mm 8.5mm}");
    expect(html).toContain(".brand{display:grid;grid-template-columns:61mm minmax(0,1fr)");
    expect(html).toContain(".brand-logo{width:100%;height:100%");
    expect(html).toContain("table-layout:fixed");
    expect(html).toContain("height:5.5mm");
    expect(html).toContain("font-size:10.67px");
    expect(html).toContain("font-size:10.47px");
    expect(html).toContain("font-size:10.12px");
    expect(html).toContain(".density-compact");
    expect(html).toContain(".tone-remito");
    expect(html).toContain("Productos");
    expect(html).not.toContain("<th class=\"c-sku\">SKU</th>");
    expect(html).toContain("status-chip");
    expect(html).toContain("notes service-notes avoid-break");
    expect(html).toContain(".service-notes{margin-top:3.6mm}");
    expect(html).toContain(".signature-row{display:none;grid-template-columns:1fr 1fr 1fr;gap:8mm;margin-top:12mm");
    expect(html).toContain(".signature-line{padding-top:8mm");
    expect(html).toContain("Recibi conforme");
    expect(html).toContain("break-inside:avoid");
    expect(html).toContain(".summary-row{margin-top:auto");
    expect(html).toContain("Cliente Demo");
    expect(html).toContain("Tecnico Demo");
    expect(html).toContain("FA-0001-00000123");
    expect(html).toContain("0009-00000032");
    expect(html).toContain("Footer configurado");
  });

  it("shows pending numbering for draft documents", () => {
    const html = buildDocumentPrintHtml({
      document: {
        ...document,
        status: "BORRADOR",
        document_number: null,
      },
      lines: [line],
      companySettings: DEFAULT_COMPANY_SETTINGS,
    });

    expect(html).toContain("Pendiente de numeracion");
    expect(html).toContain("doc-number is-pending");
  });

  it("prints Consumidor Final when the document has no registered customer", () => {
    const html = buildDocumentPrintHtml({
      document: {
        ...document,
        customer_id: null,
        customer_name: "Snapshot legacy",
      },
      lines: [line],
      companySettings: DEFAULT_COMPANY_SETTINGS,
    });

    expect(html).toContain("Consumidor Final");
    expect(html).toContain("Nombre ocasional");
    expect(html).toContain("Snapshot legacy");
  });

  it("prints internal recipient, technician and internal type without commercial customer", () => {
    const html = buildDocumentPrintHtml({
      document: {
        ...document,
        customer_id: null,
        customer_name: null,
        customer_tax_id: null,
        customer_tax_condition: null,
        customer_kind: "INTERNO",
        internal_remito_type: "DESCUENTO_SUELDO",
        payment_terms: null,
      },
      lines: [line],
      companySettings: DEFAULT_COMPANY_SETTINGS,
      technicianName: "Tecnico Interno",
    });

    expect(html).toContain("Personal interno");
    expect(html).toContain("Tecnico Interno");
    expect(html).toContain("Tipo / motivo interno");
    expect(html).toContain("Descuento de sueldo");
    expect(html).not.toContain("Cliente ocasional");
  });

  it("uses a budget-specific totals close", () => {
    const html = buildDocumentPrintHtml({
      document: {
        ...document,
        doc_type: "PRESUPUESTO",
        technician_id: null,
        source_document_type: null,
        source_document_number_snapshot: null,
        external_invoice_number: null,
        external_invoice_date: null,
      },
      lines: [line],
      companySettings: DEFAULT_COMPANY_SETTINGS,
    });

    expect(html).toContain("tone-budget");
    expect(html).toContain("is-budget");
    expect(html).toContain(".is-budget .summary-row{grid-template-columns:66mm;justify-content:end}");
    expect(html).toContain(".is-budget .totals{border:1px solid #c7d2fe");
    expect(html).toContain("Total presupuesto");
    expect(html).not.toContain("Total documento");
  });

  it("shows origin and hides salary discount metadata on return remitos", () => {
    const html = buildDocumentPrintHtml({
      document: {
        ...document,
        doc_type: "REMITO_DEVOLUCION",
        internal_remito_type: "DESCUENTO_SUELDO",
        source_document_type: "REMITO",
        source_document_number_snapshot: "0009-00000032",
      },
      lines: [line],
      companySettings: DEFAULT_COMPANY_SETTINGS,
    });

    expect(html).toContain("Devolucion de remito");
    expect(html).toContain("Origen");
    expect(html).toContain("0009-00000032");
    expect(html).not.toContain("Descuento de sueldo");
  });
});
