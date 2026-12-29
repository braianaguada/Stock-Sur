import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PrintServiceDocumentPage from "./PrintServiceDocument";
import type { ServiceDocumentPrintResources } from "@/features/services/print-resources";

const mocks = vi.hoisted(() => ({
  routeId: "doc-a" as string | undefined,
  companyId: "company-a" as string | null,
  brandCompanyId: "company-a" as string | null,
  brandLoading: false,
  brandError: null as Error | null,
  switchingCompany: false,
  hasPermission: true,
  fetch: vi.fn(),
  retryBrand: vi.fn(),
  build: vi.fn(),
}));

vi.mock("react-router-dom", () => ({ useParams: () => ({ id: mocks.routeId }) }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    currentCompany: mocks.companyId ? { id: mocks.companyId } : null,
    user: { id: "user-a" },
    session: { user: { id: "actor-a" } },
    loading: false,
    switchingCompany: mocks.switchingCompany,
    companyRoleCodes: [],
    companyPermissionCodes: mocks.hasPermission ? ["documents.print"] : [],
    impersonationMeta: null,
  }),
}));
vi.mock("@/contexts/company-brand-context", () => ({
  useCompanyBrand: () => ({
    settings: { company_id: mocks.brandCompanyId },
    isLoading: mocks.brandLoading,
    error: mocks.brandError,
    retry: mocks.retryBrand,
  }),
}));
vi.mock("@/features/services/print-resources", () => ({ fetchServiceDocumentForPrint: mocks.fetch }));
vi.mock("@/features/services/print", () => ({
  buildServiceDocumentPrintHtml: mocks.build,
}));

const print = vi.spyOn(window, "print").mockImplementation(() => undefined);

function fixture(companyId = "company-a", documentId = "doc-a", image = false): ServiceDocumentPrintResources {
  return {
    document: { id: documentId, company_id: companyId, type: "QUOTE" } as ServiceDocumentPrintResources["document"],
    lines: [{ description: "Renglón final", quantity: 2, unit: "un", unit_price: 1, line_total: 2, sort_order: 1 }],
    attachments: image ? [{ id: "attachment-a", signed_url: "https://example.invalid/image.png" } as ServiceDocumentPrintResources["attachments"][number]] : [],
  };
}
function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const component = () => <QueryClientProvider client={client}><PrintServiceDocumentPage /></QueryClientProvider>;
  const view = render(component());
  return { ...view, rerenderPage: () => view.rerender(component()), client };
}

beforeEach(() => {
  mocks.routeId = "doc-a";
  mocks.companyId = "company-a";
  mocks.brandCompanyId = "company-a";
  mocks.brandLoading = false;
  mocks.brandError = null;
  mocks.switchingCompany = false;
  mocks.hasPermission = true;
  mocks.fetch.mockReset();
  mocks.retryBrand.mockReset();
  mocks.build.mockReset().mockImplementation(({ document, lines, attachments }) =>
    `<article><h1>Documento ${document.id} • ${document.company_id}</h1><p>${lines[0].description}</p>${attachments.map((attachment: { signed_url: string }) => `<img src="${attachment.signed_url}" alt="Adjunto" />`).join("")}</article>`);
  print.mockClear();
});
afterEach(() => { focusManager.setFocused(undefined); });

describe("direct authenticated service-document printing", () => {
  it("uses the active company and waits for the entire resources response", async () => {
    const pending = createDeferred<ServiceDocumentPrintResources>();
    mocks.fetch.mockReturnValue(pending.promise);
    renderPage();
    expect(screen.getByText("Cargando documento para imprimir…")).toBeInTheDocument();
    expect(mocks.fetch).toHaveBeenCalledWith("company-a", "doc-a");
    expect(print).not.toHaveBeenCalled();
    pending.resolve(fixture());
    expect(await screen.findByText("Renglón final")).toBeInTheDocument();
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(mocks.build).toHaveBeenCalledWith(expect.objectContaining({
      document: expect.objectContaining({ id: "doc-a", company_id: "company-a" }),
      lines: expect.arrayContaining([expect.objectContaining({ description: "Renglón final" })]),
      attachments: [],
      forPrinting: true,
      embedded: true,
    }));
  });

  it("waits for the included image before opening the print dialog", async () => {
    mocks.fetch.mockResolvedValue(fixture("company-a", "doc-a", true));
    renderPage();
    const image = await screen.findByAltText("Adjunto");
    expect(screen.queryByRole("button", { name: "Imprimir / Guardar PDF" })).not.toBeInTheDocument();
    expect(print).not.toHaveBeenCalled();
    fireEvent.load(image);
    await screen.findByRole("button", { name: "Imprimir / Guardar PDF" });
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it("blocks incomplete images, offers retry, and prints only after success", async () => {
    mocks.fetch.mockResolvedValueOnce(fixture("company-a", "doc-a", true)).mockResolvedValueOnce(fixture());
    renderPage();
    fireEvent.error(await screen.findByAltText("Adjunto"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron cargar todas las imágenes");
    expect(print).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it("shows error and retries after an incomplete resource request", async () => {
    mocks.fetch.mockRejectedValueOnce(new Error("line query failed")).mockResolvedValueOnce(fixture());
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo cargar el documento completo");
    expect(print).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it("distinguishes missing documents from loading and never prints", async () => {
    mocks.fetch.mockResolvedValue(null);
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Documento no encontrado en la empresa activa");
    expect(print).not.toHaveBeenCalled();
    expect(mocks.build).not.toHaveBeenCalled();
  });

  it("does not query without a document id or print permission", () => {
    mocks.routeId = undefined;
    const page = renderPage();
    expect(screen.getByRole("alert")).toHaveTextContent("Documento no encontrado");
    expect(mocks.fetch).not.toHaveBeenCalled();
    mocks.routeId = "doc-a";
    mocks.hasPermission = false;
    page.rerenderPage();
    expect(screen.getByRole("alert")).toHaveTextContent("No tenés permiso");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("waits for matching company brand settings and retries errors", async () => {
    mocks.brandLoading = true;
    mocks.fetch.mockResolvedValue(fixture());
    const page = renderPage();
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
    expect(print).not.toHaveBeenCalled();
    expect(mocks.build).not.toHaveBeenCalled();
    mocks.brandLoading = false;
    mocks.brandError = new Error("brand unavailable");
    page.rerenderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo cargar");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(mocks.retryBrand).toHaveBeenCalledOnce();
    mocks.brandError = null;
    mocks.brandCompanyId = "other-company";
    page.rerenderPage();
    expect(mocks.build).not.toHaveBeenCalled();
    mocks.brandCompanyId = "company-a";
    page.rerenderPage();
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it("invalidates the first document while changing company and never prints its old data", async () => {
    const pending = createDeferred<ServiceDocumentPrintResources>();
    mocks.fetch.mockImplementation((company: string) =>
      company === "company-a" ? pending.promise : Promise.resolve(fixture("company-b", "doc-a")));
    const page = renderPage();
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledWith("company-a", "doc-a"));
    mocks.switchingCompany = true;
    page.rerenderPage();
    expect(screen.getByText("Verificando empresa…")).toBeInTheDocument();
    mocks.companyId = "company-b";
    mocks.brandCompanyId = "company-b";
    mocks.switchingCompany = false;
    page.rerenderPage();
    pending.resolve(fixture());
    expect(await screen.findByText("Documento doc-a • company-b")).toBeInTheDocument();
    expect(screen.queryByText("Documento doc-a • company-a")).not.toBeInTheDocument();
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it("prints only once when focus returns from the dialog, but a manual print is still possible", async () => {
    mocks.fetch.mockResolvedValue(fixture());
    const page = renderPage();
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    window.dispatchEvent(new Event("focus"));
    page.rerenderPage();
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(print).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Imprimir / Guardar PDF" }));
    expect(print).toHaveBeenCalledTimes(2);
  });

  it("cleans up scheduled auto-print when navigating away", async () => {
    mocks.fetch.mockResolvedValue(fixture());
    const page = renderPage();
    await screen.findByRole("button", { name: "Imprimir / Guardar PDF" });
    page.unmount();
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(print).not.toHaveBeenCalled();
  });

  it("cleans up the first timer and prints the newly selected document", async () => {
    mocks.fetch.mockImplementation((_company: string, id: string) => Promise.resolve(fixture("company-a", id)));
    const page = renderPage();
    await screen.findByRole("button", { name: "Imprimir / Guardar PDF" });
    mocks.routeId = "doc-b";
    page.rerenderPage();
    await screen.findByText("Documento doc-b • company-a");
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Documento doc-a • company-a")).not.toBeInTheDocument();
  });
});
