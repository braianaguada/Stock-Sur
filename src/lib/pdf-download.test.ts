import { afterEach, describe, expect, it, vi } from "vitest";

const getSessionMock = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => ({
  IMPERSONATION_ACCESS_TOKEN_STORAGE_KEY: "stock-sur-impersonation-access-token",
  supabaseAuth: { auth: { getSession: getSessionMock } },
}));

import { choosePdfSaveTarget, savePrintHtmlAsPdf } from "./pdf-download";

describe("PDF download", () => {
  it("uses the browser download manager even when a save picker is available", async () => {
    const picker = vi.fn();
    (window as Window & { showSaveFilePicker?: typeof picker }).showSaveFilePicker = picker;
    await expect(choosePdfSaveTarget("remito.PDF")).resolves.toEqual({ fileName: "remito.pdf", handle: null });
    expect(picker).not.toHaveBeenCalled();
  });

  it("rejects an HTML success response instead of downloading a fake PDF", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>Error</html>", { status: 200, headers: { "content-type": "text/html" } })));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click");
    await expect(savePrintHtmlAsPdf({ html: "<html />", fileName: "remito", proof: { mode: "public", kind: "document", token: "public-token" } })).rejects.toThrow("PDF válido");
    expect(click).not.toHaveBeenCalled();
  });

  it("does not download if the company/identity changed during generation", async () => {
    let current = true;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => {
      current = false;
      return new Response("pdf", { status: 200, headers: { "content-type": "application/pdf" } });
    }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click");
    await expect(savePrintHtmlAsPdf({ html: "<html />", fileName: "remito", proof: { mode: "public", kind: "document", token: "public-token" }, isCurrent: () => current })).rejects.toMatchObject({ name: "AbortError" });
    expect(click).not.toHaveBeenCalled();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    delete (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker;
    getSessionMock.mockReset();
  });

  it("still supports an explicitly supplied save target for backwards compatibility", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const handle = { createWritable: vi.fn().mockResolvedValue({ write, close }) };
    const fetchMock = vi.fn().mockResolvedValue(new Response("pdf", {
      status: 200,
      headers: { "content-type": "application/pdf" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    await savePrintHtmlAsPdf({
      html: "<html><body>Documento</body></html>",
      fileName: "Presupuesto 12",
      proof: { mode: "public", kind: "service", token: "token-publico-valido-123456" },
      target: { fileName: "Presupuesto 12.pdf", handle },
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/render-pdf", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining('"mode":"public"'),
    }));
    const writtenFile = write.mock.calls[0]?.[0] as Blob;
    expect(writtenFile).toEqual(expect.objectContaining({
      size: 3,
      type: "application/pdf",
    }));
    expect(close).toHaveBeenCalled();
  });

  it("sends the active session when the document is private", async () => {
    getSessionMock.mockResolvedValue({ data: { session: { access_token: "access-token" } } });
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Blob(["pdf"], { type: "application/pdf" }), { status: 200, headers: { "content-type": "application/pdf" } }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:pdf");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("documento.pdf");
      expect(this.href).toBe("blob:pdf");
      expect(this.isConnected).toBe(true);
    });

    const result = await savePrintHtmlAsPdf({
      html: "<html><body>Documento</body></html>",
      fileName: "documento.pdf",
      proof: { mode: "authenticated", kind: "service", documentId: "document-1" },
      target: { fileName: "documento.pdf", handle: null },
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/render-pdf", expect.objectContaining({
      headers: expect.objectContaining({ authorization: "Bearer access-token" }),
    }));
    expect(getSessionMock).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ fileName: "documento.pdf", method: "downloaded" });
    expect(document.querySelector("a[download] ")).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });
});
