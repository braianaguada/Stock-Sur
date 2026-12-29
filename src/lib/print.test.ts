import { describe, expect, it, vi } from "vitest";
import { PRINT_FAVICON_TAG, renderOptionalPrintMeta, requestPrintWhenReady, withPrintFavicon, writePrintWindow } from "./print";

describe("withPrintFavicon", () => {
  it("adds the Stock Sur favicon to printable HTML", () => {
    expect(withPrintFavicon("<html><head><title>Documento</title></head><body /></html>"))
      .toContain(`${PRINT_FAVICON_TAG}</head>`);
  });

  it("does not duplicate an existing favicon", () => {
    const html = `<html><head>${PRINT_FAVICON_TAG}</head><body /></html>`;
    expect(withPrintFavicon(html)).toBe(html);
  });
});

describe("renderOptionalPrintMeta", () => {
  it.each([null, undefined, ""])("omits empty value %s", (value) => {
    expect(renderOptionalPrintMeta("Etiqueta", value)).toBe("");
  });

  it.each([
    [0, "0"],
    [false, "false"],
    [" ", " "],
  ])("preserves meaningful value %p", (value, renderedValue) => {
    expect(renderOptionalPrintMeta("Etiqueta", value)).toBe(
      `<div class="meta-line"><span>Etiqueta</span><strong>${renderedValue}</strong></div>`,
    );
  });

  it("escapes labels and values without changing the print markup", () => {
    expect(renderOptionalPrintMeta("<Tipo>", '"Servicio" & más')).toBe(
      '<div class="meta-line"><span>&lt;Tipo&gt;</span><strong>&quot;Servicio&quot; &amp; más</strong></div>',
    );
  });
});

describe("writePrintWindow", () => {
  it("reuses an already opened window for asynchronously prepared content", () => {
    const printWindow = {
      document: {
        open: vi.fn(),
        write: vi.fn(),
        close: vi.fn(),
      },
      focus: vi.fn(),
    } as unknown as Window;

    writePrintWindow(printWindow, "<html><head></head><body>Documento</body></html>");

    expect(printWindow.document.open).toHaveBeenCalledOnce();
    expect(printWindow.document.write).toHaveBeenCalledWith(
      expect.stringContaining("<body>Documento</body>"),
    );
    expect(printWindow.document.close).toHaveBeenCalledOnce();
    expect(printWindow.focus).toHaveBeenCalledOnce();
  });
});

describe("requestPrintWhenReady", () => {
  it("omits a failed company logo while preserving the configured name and manual print", async () => {
    const doc = document.implementation.createHTMLDocument("print");
    doc.body.innerHTML = '<h1>Marca de prueba</h1><img data-company-logo><img><button onclick="window.print()">Imprimir</button>';
    const [logo, other] = Array.from(doc.querySelectorAll("img"));
    Object.defineProperty(logo, "complete", { value: true });
    Object.defineProperty(logo, "naturalWidth", { value: 0 });
    Object.defineProperty(other, "complete", { value: true });
    const print = vi.fn();
    await requestPrintWhenReady({ closed: false, document: doc, print, focus: vi.fn(), close: vi.fn() } as unknown as Window);
    expect(logo.hidden).toBe(true);
    expect(other.hidden).toBe(false);
    expect(doc.body.textContent).toContain("Marca de prueba");
    expect(print).toHaveBeenCalledOnce();
  });
  it("waits for final assets, requests print once and leaves a manual retry", async () => {
    const doc = document.implementation.createHTMLDocument("print");
    doc.body.innerHTML = '<button onclick="window.print()">Imprimir</button><img />';
    const img = doc.querySelector("img")!;
    Object.defineProperty(img, "complete", { value: false });
    const print = vi.fn(); const focus = vi.fn();
    const popup = { closed: false, document: doc, print, focus, close: vi.fn() } as unknown as Window;
    const pending = requestPrintWhenReady(popup);
    expect(print).not.toHaveBeenCalled();
    img.dispatchEvent(new Event("load"));
    await pending;
    expect(print).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledOnce();
    const button = doc.querySelector("button")!;
    expect(button.getAttribute("onclick")).toBeNull();
    button.click();
    expect(print).toHaveBeenCalledTimes(2);
  });

  it("does not print after identity changes during asset loading", async () => {
    const doc = document.implementation.createHTMLDocument("print");
    doc.body.innerHTML = "<img />";
    const img = doc.querySelector("img")!; Object.defineProperty(img, "complete", { value: false });
    const print = vi.fn(), close = vi.fn();
    const popup = { closed: false, document: doc, focus: vi.fn(), print, close } as unknown as Window;
    let current = true;
    const pending = requestPrintWhenReady(popup, () => current);
    current = false; img.dispatchEvent(new Event("load")); await pending;
    expect(print).not.toHaveBeenCalled(); expect(close).toHaveBeenCalledOnce();
  });
});
