import { describe, expect, it } from "vitest";
import { DEFAULT_COMPANY_SETTINGS } from "@/contexts/company-brand-context";
import { buildDocumentPrintHtml } from "./print";
import { DOC_LABEL } from "./constants";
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
    expect(html).not.toContain("IVA 21%");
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
    expect(html).toContain("IVA 21%");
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
    expect(html).toContain('class="stock-doc-notes"');
    expect(html).toContain("Observaciones / condiciones");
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

    expect(html).toContain("@page{size:A4 portrait;margin:9mm}");
    expect(html).toContain("thead{display:table-header-group");
    expect(html).toContain("break-inside:avoid");
    expect(html).toContain("table-layout:fixed");
    expect(html).toContain("stock-doc-signatures");
    expect(html).toContain("Recibió conforme");
    expect(html).toContain("SS-000015");
    expect(html).toContain("30-12345678-1");
    expect(html).toContain("Alpataco Refrigeracion SRL");
    expect(html).toContain("Responsable inscripto");
    expect(html).not.toContain(">Creado<");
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

    expect(html).toContain("Pendiente de numeración");
    expect(html).toContain("stock-doc-number is-pending");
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

    expect(html).toContain('class="stock-doc stock-doc-budget"');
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

    expect(html).toContain(DOC_LABEL.REMITO_DEVOLUCION);
    expect(html).toContain("Origen");
    expect(html).toContain("0009-00000032");
    expect(html).not.toContain("Descuento de sueldo");
  });
  it("uses configured branding only, keeps phone and WhatsApp distinct, and escapes text", () => {
    const brand = { ...DEFAULT_COMPANY_SETTINGS, app_name: "Empresa <demo>", logo_url: "https://example.invalid/logo.png", phone: "1234", whatsapp: "5678", address: "Destino comercial", email: "ventas@example.invalid", document_tagline: "  " };
    const html = buildDocumentPrintHtml({ document: { ...document, notes: " " }, lines: [line], companySettings: brand });
    expect(html).toContain("Empresa &lt;demo&gt;");
    expect(html).toContain('data-company-logo class="stock-doc-logo"');
    expect(html).toContain("<dt>Teléfono</dt><dd>1234</dd>");
    expect(html).toContain("<dt>WhatsApp</dt><dd>5678</dd>");
    expect(html).toContain("<dt>Dirección</dt><dd>Destino comercial</dd>");
    expect(html).not.toContain('class="stock-doc-tagline"');
    expect(html).not.toContain('class="stock-doc-notes"');
    const fallback = buildDocumentPrintHtml({ document, lines: [line], companySettings: { ...brand, logo_url: "javascript:alert(1)", document_tagline: "Eslogan propio" } });
    expect(fallback).not.toContain('src="javascript:');
    expect(fallback).toContain("Eslogan propio");
  });

  it("shows structured stock-only destination without inventing a linked job or amounts", () => {
    const html = buildDocumentPrintHtml({
      document: { ...document, customer_kind: "INTERNO", internal_remito_type: "MATERIALES_TRABAJO", subtotal: 0, tax_total: 0, total: 0, customer_id: null },
      lines: [{ ...line, unit_price: 0, line_total: 0 }],
      companySettings: DEFAULT_COMPANY_SETTINGS, technicianName: "Técnico prueba",
      internalContext: { destination: "Instalación sin trabajo vinculado" },
    });
    expect(html).toContain("Instalación sin trabajo vinculado");
    expect(html).toContain("Técnico prueba");
    expect(html).not.toContain("<dt>Trabajo</dt>");
    expect(html).not.toContain('class="stock-doc-totals"');
    expect(html).not.toContain(">Unitario");
  });
});
