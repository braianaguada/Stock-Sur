import DOCUMENT_ARTICLE_CSS from "./document-presentation.css?raw";
import type { CompanySettings } from "@/contexts/company-brand-context";
import { escapeHtml, PRINT_FAVICON_TAG } from "@/lib/print";
import { buildPrintVat, formatPrintUnitPrice } from "@/lib/print-vat";
import { formatBusinessDate } from "@/lib/formatters";
import { CUSTOMER_KIND_LABEL, DOC_LABEL, INTERNAL_REMITO_LABEL, STATUS_LABEL } from "./constants";
import type { DocLineRow, DocRow } from "./types";
import { formatNumber, resolveDocumentRecipient } from "./utils";
import { documentHasVat, documentShowsPrices, type DocumentVatDisplay } from "./lib/presentation";

type PrintableLine = Pick<DocLineRow, "line_order" | "sku_snapshot" | "description" | "quantity" | "unit" | "unit_price" | "line_total">;

export interface InternalDocumentContext {
  destination: string | null;
  service_id?: string | null;
  service_title?: string | null;
  job_id?: string | null;
  job_title?: string | null;
  technician_id?: string;
  origin_document_id?: string;
  historical?: boolean;
}

type BuildDocumentPrintHtmlParams = {
  document: DocRow;
  lines: PrintableLine[];
  companySettings: CompanySettings;
  technicianName?: string | null;
  vatDisplay?: DocumentVatDisplay;
  internalContext?: InternalDocumentContext | null;
  originInternal?: boolean;
  /** Public links intentionally carry only a boolean, never customer IDs. */
  registeredCustomer?: boolean;
  sourceDocumentLabel?: string | null;
};

const moneyFormatter = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });
const numberFormatter = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 4 });

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
const e = escapeHtml;
function money(value: number | string | null | undefined): string {
  return value == null || !Number.isFinite(Number(value)) ? "Sin verificar" : moneyFormatter.format(Number(value));
}
function safeHex(value: unknown, fallback: string) {
  const normalized = text(value);
  return /^#?[a-f0-9]{6}$/i.test(normalized) ? `#${normalized.replace(/^#/, "")}` : fallback;
}
function foreground(hex: string) {
  const channels = hex.slice(1).match(/../g)?.map(c => parseInt(c, 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  const lum = channels ? .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2] : 0;
  return lum > .179 ? "#000000" : "#ffffff";
}
function logoUrl(value: unknown) {
  const url = text(value);
  // No executable URLs or external document embeds. Existing storage URLs are HTTPS.
  return /^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/i.test(url) ? url : "";
}
function fields(rows: Array<[string, unknown]>) {
  return rows.flatMap(([label, value]) => {
    const content = text(value);
    return content ? [`<div class="stock-doc-field"><dt>${e(label)}</dt><dd>${e(content)}</dd></div>`] : [];
  }).join("");
}
function stamp(label: string, value: string) {
  return value ? `<div><span>${e(label)}</span><strong>${e(value)}</strong></div>` : "";
}
function date(value: string | null | undefined) {
  return value ? formatBusinessDate(value) : "";
}

function buildRows(lines: PrintableLine[], showPrices: boolean, vat: ReturnType<typeof buildPrintVat>) {
  const columns = vat ? 6 : showPrices ? 4 : 2;
  if (!lines.length) return `<tr><td colspan="${columns}" class="stock-doc-empty">Sin productos para mostrar</td></tr>`;
  const rows = lines.map((line, index) => {
    const rowVat = vat?.rows[index];
    const sku = text(line.sku_snapshot);
    return `<tr>
      <td class="stock-doc-description"><strong>${e(line.description)}</strong>${sku ? `<small class="stock-doc-sku">${e(sku)}</small>` : ""}</td>
      <td class="stock-doc-qty" data-label="Cantidad">${numberFormatter.format(Number(line.quantity))} ${e(line.unit || "un")}</td>
      ${showPrices ? `<td class="stock-doc-price" data-label="${vat ? "Unitario sin IVA" : "Precio unitario"}">${formatPrintUnitPrice(Number(line.unit_price) / (rowVat ? 1.21 : 1), "ARS")}</td>` : ""}
      ${rowVat ? `<td class="stock-doc-price" data-label="Subtotal sin IVA">${money(rowVat.net)}</td><td class="stock-doc-price" data-label="IVA 21%">${money(rowVat.vat)}</td>` : ""}
      ${showPrices ? `<td class="stock-doc-price stock-doc-total-price" data-label="${vat ? "Total con IVA" : "Importe"}">${money(line.line_total)}</td>` : ""}
    </tr>`;
  }).join("");
  const adjustment = vat?.adjustment;
  return rows + (adjustment && (adjustment.net || adjustment.vat)
    ? `<tr class="stock-doc-adjustment"><td colspan="3">Ajuste de redondeo</td><td class="stock-doc-price" data-label="Subtotal sin IVA">${money(adjustment.net)}</td><td class="stock-doc-price" data-label="IVA 21%">${money(adjustment.vat)}</td><td class="stock-doc-price" data-label="Total con IVA">${money(adjustment.gross)}</td></tr>` : "");
}

/** Shared read-only presentation of document snapshots. All text is escaped,
 * colors/URL constrained, no injected scripts. The same article powers UI,
 * public links and PDF; layout adapts via container queries, never mutates values. */
export function buildDocumentArticle({
  document,
  lines,
  companySettings,
  technicianName,
  vatDisplay = "detailed",
  internalContext,
  originInternal,
  registeredCustomer,
  sourceDocumentLabel,
}: BuildDocumentPrintHtmlParams) {
  const label = DOC_LABEL[document.doc_type];
  const documentNumber = document.document_number == null ? "Pendiente de numeración" : formatNumber(document.document_number, document.point_of_sale);
  const isBudget = document.doc_type === "PRESUPUESTO";
  const isReturn = document.doc_type === "REMITO_DEVOLUCION";
  const internal = Boolean(internalContext || originInternal || document.customer_kind === "INTERNO");
  const stockOnly = Boolean(internalContext || document.internal_remito_type === "MATERIALES_TRABAJO");
  const recipientDoc = { ...document, customer_kind: internal ? "INTERNO" as const : document.customer_kind,
    customer_id: registeredCustomer ? "registered" : document.customer_id };
  const recipient = resolveDocumentRecipient(recipientDoc, { technicianName });
  // Do not hide monetized historical personal purchases accidentally.
  const showPrices = !internalContext && document.internal_remito_type !== "MATERIALES_TRABAJO" && documentShowsPrices(recipientDoc, lines);
  const hasVat = vatDisplay === "detailed" && documentHasVat(document);
  const vat = showPrices && hasVat ? buildPrintVat(lines.map(line => Number(line.line_total)), document, 21, "gross") : null;
  const logo = logoUrl(companySettings.logo_url);
  const appName = text(companySettings.app_name) || text(companySettings.legal_name) || "Empresa";
  const legalName = text(companySettings.legal_name);
  const tagline = text(companySettings.document_tagline);
  const primary = safeHex(companySettings.primary_color, "#15354d");
  const secondary = safeHex(companySettings.secondary_color, "#267b7f");
  const accent = safeHex(companySettings.accent_color, "#e8f3f2");
  const source = text(sourceDocumentLabel) || (document.source_document_type && document.source_document_number_snapshot
      ? `${DOC_LABEL[document.source_document_type]} ${document.source_document_number_snapshot}` : "");
  const externalInvoice = text(document.external_invoice_number) ?
    `${document.external_invoice_number}${document.external_invoice_date ? ` · ${date(document.external_invoice_date)}` : ""}` : "";
  const recipientName = internal && technicianName ? technicianName : recipient.primaryName;
  const recipientFields = fields([
    ...(internal ? [
      ["Tipo", recipient.primaryName === recipientName ? "" : recipient.primaryName],
      ["Tipo / motivo interno", stockOnly ? "Materiales de trabajo" : !isReturn && document.internal_remito_type ? INTERNAL_REMITO_LABEL[document.internal_remito_type] : ""],
      ["Servicio / destino de materiales", internalContext?.destination],
      ["Trabajo", internalContext?.job_title],
      ["Servicio asociado", internalContext?.service_title],
      ["Referencia", recipient.secondaryName],
    ] as Array<[string, unknown]> : [
      ["Nombre ocasional", recipient.secondaryName],
      ["CUIT", document.customer_tax_id],
      ["Condición fiscal", document.customer_tax_condition],
      ["Técnico asociado", technicianName],
    ] as Array<[string, unknown]>),
    ["Entrega", document.delivery_address],
    ["Vendedor", document.salesperson],
    ["Origen", source],
    ["Factura externa", externalInvoice],
  ]);
  const issuerFields = fields([
    ["CUIT", companySettings.tax_id],
    ["Dirección", companySettings.address],
    ["Teléfono", companySettings.phone],
    ["WhatsApp", companySettings.whatsapp],
    ["Correo electrónico", companySettings.email],
  ]);
  const note = text(document.notes);
  const configuredFooter = text(companySettings.document_footer);
  const footerNote = configuredFooter !== "Este documento no reemplaza comprobantes fiscales" ? configuredFooter : "";
  const totalsLabel = isBudget ? "Total presupuesto" : isReturn ? "Total documento" : "Total valorizado";
  const status = STATUS_LABEL[document.status] || document.status;
  return `<article class="stock-doc ${isBudget ? "stock-doc-budget" : "stock-doc-remito"}" style="--doc-primary:${primary};--doc-on-primary:${foreground(primary)};--doc-secondary:${secondary};--doc-accent:${accent}">
    <header class="stock-doc-hero">
      <div class="stock-doc-brand">${logo ? `<img data-company-logo class="stock-doc-logo" src="${e(logo)}" alt="" />` : ""}<div>
        <p class="stock-doc-brand-name">${e(appName)}</p>${tagline ? `<p class="stock-doc-tagline">${e(tagline)}</p>` : ""}
      </div></div>
      <div class="stock-doc-id"><p>${isBudget ? "Propuesta comercial" : isReturn ? "Comprobante de devolución" : "Comprobante de entrega"}</p><h2>${e(label)}</h2><p class="stock-doc-number ${document.document_number == null ? "is-pending" : ""}">${e(documentNumber)}</p></div>
    </header>
    <section class="stock-doc-band">
      ${stamp("Fecha", date(document.issue_date))}
      ${isBudget ? stamp("Válido hasta", date(document.valid_until)) : stamp("Operación", stockOnly ? "Retiro interno" : internal ? CUSTOMER_KIND_LABEL.INTERNO : "Entrega comercial")}
      ${!internal ? stamp("Condición de venta", text(document.payment_terms) ? `${text(document.payment_terms)} · ARS` : showPrices ? "ARS" : "") : ""}
      ${stamp("Estado", status)}
    </section>
    <div class="stock-doc-content">
      <div class="stock-doc-details">
        <section aria-label="${internal ? "Destinatario" : "Cliente"}"><h3>${internal ? "Destinatario" : "Cliente"}</h3><p class="stock-doc-party">${e(recipientName)}</p><dl>${recipientFields}</dl></section>
        <section aria-label="Emisor y contacto comercial"><h3>Emisor / contacto comercial</h3><p class="stock-doc-party">${e(legalName || appName)}</p>${issuerFields ? `<dl>${issuerFields}</dl>` : ""}</section>
      </div>
      ${internalContext?.historical && !text(internalContext.destination) ? '<p class="stock-doc-context-note">Destino histórico no registrado.</p>' : ""}
      <div class="stock-doc-section-title"><h3>${isBudget ? "Productos cotizados" : isReturn ? "Materiales devueltos" : "Productos entregados"}</h3><span>${lines.length} ${lines.length === 1 ? "línea" : "líneas"}${showPrices ? " · ARS" : " · Sin precios"}</span></div>
      <table class="stock-doc-table" role="table"><thead><tr>
        <th scope="col">Producto / SKU</th><th scope="col" class="stock-doc-qty">Cant. / U.</th>
        ${showPrices ? `<th scope="col" class="stock-doc-price">Unitario${vat ? "<small>sin IVA</small>" : ""}</th>` : ""}
        ${vat ? '<th scope="col" class="stock-doc-price">Subtotal<small>sin IVA</small></th><th scope="col" class="stock-doc-price">IVA 21%</th>' : ""}
        ${showPrices ? `<th scope="col" class="stock-doc-price">${vat ? "Total<small>con IVA</small>" : "Importe"}</th>` : ""}
      </tr></thead><tbody>${buildRows(lines, showPrices, vat)}</tbody></table>
      <section class="stock-doc-close ${showPrices ? "stock-doc-priced" : ""}">
        ${note ? `<section class="stock-doc-notes"><h3>Observaciones / condiciones</h3><p>${e(note)}</p></section>` : ""}
        ${showPrices ? `<section class="stock-doc-totals">
          ${hasVat || isReturn && Number(document.tax_total)>0 ? `<div><span>Subtotal neto (sin IVA)</span><strong>${money(document.subtotal)}</strong></div><div><span>${isReturn ? "IVA incluido histórico" : "IVA incluido (21%)"}</span><strong>${money(document.tax_total)}</strong></div>` : ""}
          <div class="stock-doc-grand grand-total"><span>${e(totalsLabel)}</span><strong>${money(document.total)}</strong></div>
        </section>` : ""}
      </section>
      ${!isBudget ? '<section class="stock-doc-signatures"><h3>Constancia de entrega y recepción</h3><div><section><strong>Entregó</strong><p>Firma y aclaración</p></section><section><strong>Recibió conforme</strong><p>Firma y aclaración</p></section></div></section>' : ""}
      ${footerNote ? `<p class="stock-doc-footer-note">${e(footerNote)}</p>` : ""}
    </div>
    <footer class="stock-doc-footer"><span>${e(appName)} · No reemplaza comprobante fiscal</span><span>${e(documentNumber)}</span></footer>
  </article>`;
}



export function buildDocumentPrintHtml(params: BuildDocumentPrintHtmlParams) {
  const { document } = params;
  const number = document.document_number == null ? "Pendiente de numeración" : formatNumber(document.document_number, document.point_of_sale);
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(DOC_LABEL[document.doc_type])} ${e(number)}</title>${PRINT_FAVICON_TAG}<style>
  @page{size:A4 portrait;margin:9mm}
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{margin:0;padding:0}body{background:#e9eef2}
  ${DOCUMENT_ARTICLE_CSS}
  .stock-doc-print{max-width:210mm;margin:0 auto;padding:6mm}.stock-doc-print .stock-doc{border-radius:0}
  .stock-doc-print-action{display:block;margin:16px auto;padding:10px 15px;background:#173e5b;color:#fff;border:0;border-radius:6px;font-weight:700;cursor:pointer}
  @media print{
    body{background:#fff}.stock-doc-print{width:100%;padding:0;max-width:none}.stock-doc{border:0!important;border-radius:0!important;container-type:normal;overflow:visible}.stock-doc-hero{border-radius:0;padding:4mm 5mm;break-inside:avoid}.stock-doc-hero:after{right:4mm}.stock-doc-brand-name{font-size:16pt}.stock-doc-id h2{font-size:16pt}.stock-doc-band{padding:2mm 5mm;break-inside:avoid}.stock-doc-content{padding:3mm 0 0}.stock-doc-details{break-inside:avoid;margin-bottom:3mm}.stock-doc-details>section{padding:2mm}.stock-doc-field{font-size:9pt;line-height:1.25;margin-top:2px}.stock-doc-party{margin-top:4px!important}.stock-doc-section-title{break-after:avoid}.stock-doc-table{font-size:9pt;display:table;table-layout:fixed}.stock-doc-table thead{display:table-header-group;position:static;width:auto;height:auto;overflow:visible;clip-path:none}.stock-doc-table tbody{display:table-row-group}.stock-doc-table tr{display:table-row;break-inside:avoid;page-break-inside:avoid;border:0;padding:0}.stock-doc-table td,.stock-doc-table th{display:table-cell;padding:1mm 1.4mm;border-bottom:1px solid #dce5eb}.stock-doc-table td[data-label]:before{display:none}.stock-doc-description strong{font-size:9.5pt}.stock-doc-table .stock-doc-qty{text-align:right;width:11%}.stock-doc-table .stock-doc-price{text-align:right;width:12.75%}.stock-doc-close{break-inside:avoid;page-break-inside:avoid;margin-top:3mm}.stock-doc-totals>div{padding:5px 9px}.stock-doc-totals .stock-doc-grand{padding:8px 9px}.stock-doc-signatures{break-inside:avoid;page-break-inside:avoid;margin-top:4mm}.stock-doc-footer-note,.stock-doc-footer{break-inside:avoid}.stock-doc-footer{margin-top:1.5mm;padding:1.5mm 3mm}.stock-doc-print-action{display:none}.stock-doc{display:flex;flex-direction:column;min-height:calc(279mm - 1px)}.stock-doc-content{display:flex;flex-direction:column;flex:1 0 auto}.stock-doc-table{flex-shrink:0}.stock-doc-close{margin-top:auto;padding-top:3mm}.stock-doc-footer{flex-shrink:0}
  }
  </style></head><body><main class="stock-doc-print">${buildDocumentArticle(params)}<button class="stock-doc-print-action print-action" onclick="window.print()">Imprimir / Guardar PDF</button></main></body></html>`;
}
