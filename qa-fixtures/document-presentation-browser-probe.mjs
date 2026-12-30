import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "vite";
import puppeteer from "puppeteer-core";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const vite = await createServer({ server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
const { buildDocumentPrintHtml } = await vite.ssrLoadModule("/src/features/documents/print.ts");
const { DEFAULT_COMPANY_SETTINGS } = await vite.ssrLoadModule("/src/contexts/company-brand-context.ts");
const brand = { ...DEFAULT_COMPANY_SETTINGS, app_name: "Empresa de ejemplo", legal_name: "Empresa Demo SRL", address: "Dirección ilustrativa", phone: "111", whatsapp: "222", email: "ventas@example.invalid", primary_color: "#15354d", secondary_color: "#267b7f", document_tagline: null };
const makeDoc = (count, internal = false) => ({
  id: "synthetic", doc_type: internal ? "REMITO" : "PRESUPUESTO", status: internal ? "EMITIDO" : "ENVIADO",
  document_number: 42, point_of_sale: 7, issue_date: "2026-12-29", valid_until: internal ? null : "2027-01-05",
  customer_kind: internal ? "INTERNO" : "EMPRESA", customer_id: internal ? null : "registered", customer_name: internal ? null : "Cliente de ejemplo",
  customer_tax_id: null, customer_tax_condition: null, payment_terms: internal ? null : "Contado",
  internal_remito_type: internal ? "MATERIALES_TRABAJO" : null, delivery_address: "Lugar ilustrativo de entrega",
  notes: "Observaciones de ejemplo. Entrega sujeta a las condiciones confirmadas.",
  subtotal: internal ? 0 : count * 100, tax_total: internal ? 0 : count * 21, total: internal ? 0 : count * 121,
});
const makeLines = (count, internal = false) => Array.from({ length: count }, (_, i) => ({
  line_order: i + 1, sku_snapshot: "QA-" + String(i + 1).padStart(3, "0"),
  description: "PRODUCTO-" + String(i + 1).padStart(3, "0") + " · Descripción de producto de prueba extensa para comprobar ajuste de línea",
  quantity: 1, unit: "un", unit_price: internal ? 0 : 121, line_total: internal ? 0 : 121,
}));
const htmlFor = (count, internal = false, vatDisplay = "detailed", docType, shortDescription = false) => buildDocumentPrintHtml({
  document: { ...makeDoc(count, internal), ...(docType ? { doc_type: docType, status: "EMITIDO", valid_until: null } : {}) }, lines: makeLines(count, internal).map((line,i)=>shortDescription ? {...line,description:"PRODUCTO-"+String(i+1).padStart(3,"0")+" · Manguera A"}:line), companySettings: brand, vatDisplay,
  ...(internal ? { technicianName: "Técnico de ejemplo", internalContext: { destination: "Instalación de demo sin trabajo asociado" } } : {}),
});
const executablePath = process.env.BROWSER_PATH;
assert(executablePath, "Set BROWSER_PATH to Chromium/Edge executable");
const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-first-run", "--no-sandbox"] });
const out = process.env.QA_OUTPUT;
if (out) await mkdir(out, { recursive: true });
try {
  const page = await browser.newPage();
  for (const [count, internal, mode, name, docType, shortDescription] of [[1, false, "detailed", "one-budget"], [1, false, "compact", "one-budget-compact"], [3, false, "detailed", "few-budget"], [1, false, "detailed", "one-valued-remito", "REMITO"], [1, true, "compact", "one-unpriced-remito"], [6, false, "detailed", "short-budget"], [6, true, "compact", "short-remito"], [46, false, "detailed", "long-budget"], [46, true, "compact", "long-remito"], [46, false, "detailed", "normal-budget", undefined, true], [46, true, "compact", "normal-remito", undefined, true]]) {
    await page.setViewport({ width: 1100, height: 1300 });
    await page.emulateMediaType("print");
    await page.setContent(htmlFor(count, internal, mode, docType, shortDescription));
    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    const doc = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: true }).promise;
    const pages = []; const textItems = [];
    for (let i=1;i<=doc.numPages;i++) {
      const p = await doc.getPage(i);
      const content = await p.getTextContent();
      pages.push(content.items.map(item => item.str || "").join(" "));
      textItems.push(content.items);
    }
    const all = pages.join(" ");
    if (count <= 6) assert.equal(doc.numPages, 1, name);
    else assert(doc.numPages > 1 && doc.numPages < 6, name);
    if (shortDescription) assert(doc.numPages <= 3, name+" inflated pagination");
    for (let i=1;i<=count;i++) {
      const label = "PRODUCTO-" + String(i).padStart(3, "0");
      assert.equal(all.split(label).length - 1, 1, label);
      const rowPage = pages.findIndex(text => text.includes(label));
      assert(pages[rowPage].includes("QA-" + String(i).padStart(3, "0")), label + " SKU split");
    }
    assert.equal(all.split("Observaciones de ejemplo").length - 1, 1, "notes repeated");
    if (internal) {
      assert(!all.includes("Total valorizado") && !all.includes("Precio unitario"), "internal amounts leaked");
      assert(all.includes("Instalación de demo sin trabajo asociado"));
      assert(all.includes("Recibió conforme"));
    } else assert(all.includes((count * 121).toLocaleString("es-AR", { minimumFractionDigits: 2 })), "total changed");
    if (count > 6) assert(pages.slice(1).some(text=>text.includes("Producto / SKU")), "header not repeated");
    if (count <= 6) {
      const items = textItems[0];
      const footer = items.find(item => /No reemplaza comprobante fiscal/i.test(item.str || ""));
      assert(footer && footer.transform[5] < 65, "footer not at A4 bottom: " + name + " " + footer?.transform[5]);
      const close = items.find(item => internal ? /Recibió conforme/i.test(item.str || "") : /TOTAL PRESUPUESTO|TOTAL VALORIZADO/i.test(item.str || ""));
      assert(close && close.transform[5] < 200, "total/signatures not near A4 bottom: " + name + " " + close?.transform[5]);
      console.log(name, "footer y", footer.transform[5].toFixed(1), "total/signature y", close.transform[5].toFixed(1));
    }
    console.log(name, doc.numPages, "pages, rows/totals verified");
    if (out) await writeFile(`${out}/${name}.pdf`, pdf);
    await doc.destroy();
  }
  for (const width of [360, 390, 1024]) {
    await page.emulateMediaType("screen");
    await page.setViewport({ width, height: 900 });
    await page.setContent(htmlFor(6, false, "detailed"));
    const result = await page.evaluate(() => ({ max: document.documentElement.scrollWidth, viewport: window.innerWidth, tableDisplay: getComputedStyle(document.querySelector(".stock-doc-table")).display, grand: document.querySelector(".grand-total").textContent }));
    assert(result.max <= result.viewport, "horizontal overflow at " + width);
    assert.equal(result.tableDisplay, width < 621 ? "block" : "table", "responsive table");
    assert(result.grand.includes("726,00"));
    if (out) await page.screenshot({ path: `${out}/mobile-${width}.png`, fullPage: true });
    console.log("viewport", width, result);
  }
} finally {
  await browser.close();
  await vite.close();
}
