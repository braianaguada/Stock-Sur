import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import PublicDocumentPage from "./PublicDocument";

const { payload, savePdf } = vi.hoisted(() => ({
  payload: vi.fn(),
  savePdf: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/features/documents/hooks/usePublicDocument", () => ({
  usePublicDocument: () => ({ data: payload(), isError: false, isLoading: false }),
}));
vi.mock("@/lib/pdf-download", () => ({ savePrintHtmlAsPdf: savePdf }));

function renderLink(query = "") {
  return render(<MemoryRouter initialEntries={[`/public/document/demo-token${query}`]}>
    <Routes><Route path="/public/document/:token" element={<PublicDocumentPage />} /></Routes>
  </MemoryRouter>);
}

describe("public document presentation", () => {
  it.each(["", "?iva=oculto"] as const)("keeps the link presentation in preview and saved PDF (%s)", async (query) => {
    payload.mockReturnValue({
      status: "ok",
      document: { id: "demo", document_number: 4, point_of_sale: 1, doc_type: "PRESUPUESTO", status: "ENVIADO", customer_kind: "GENERAL", customer_name: "Cliente demo", issue_date: "2026-12-28", subtotal: 100, tax_total: 21, total: 121, created_at: "2026-12-28T12:00:00Z" },
      lines: [{ line_order: 1, description: "Producto demo", line_total: 121, unit_price: 60.5, quantity: 2 }],
      company: {},
    });
    const { container } = renderLink(query);
    expect(screen.getByText("Producto demo")).toBeVisible();
    expect(container.querySelector(".grand-total")?.textContent).toContain("121,00");
    if (query) expect(screen.queryByText("IVA incluido (21%)")).not.toBeInTheDocument();
    else expect(screen.getByText("IVA incluido (21%)")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }));
    await waitFor(() => expect(savePdf).toHaveBeenCalledWith(expect.objectContaining({
      html: expect.stringContaining(query ? ">Importe</th>" : "IVA 21%"),
      proof: { mode: "public", kind: "document", token: "demo-token" },
    })));
  });
  it("does not open a revoked document even with display query parameter", () => {
    payload.mockReturnValue({ status: "revoked" });
    renderLink("?iva=oculto");
    expect(screen.getByText("Este documento ya no está disponible")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Descargar PDF" })).not.toBeInTheDocument();
  });
  it("preserves the registered public recipient without exposing their identifier and blocks internal links", () => {
    const doc = { document_number: 4, point_of_sale: 1, doc_type: "PRESUPUESTO", status: "ENVIADO", customer_kind: "EMPRESA", customer_name: "Empresa demo registrada", issue_date: "2026-12-28", subtotal: 100, tax_total: 21, total: 121 };
    payload.mockReturnValue({ status: "ok", document: doc, registered_customer: true, lines: [], company: { app_name: "Marca demo", phone: "123", whatsapp: "456" } });
    const view = renderLink();
    expect(screen.getByText("Empresa demo registrada")).toBeVisible();
    expect(screen.getByText("WhatsApp")).toBeVisible();
    expect(screen.queryByText("Consumidor Final")).not.toBeInTheDocument();
    view.unmount();
    payload.mockReturnValue({ status: "ok", document: { ...doc, customer_kind: "INTERNO" }, lines: [], company: {} });
    renderLink();
    expect(screen.getByText("Este documento ya no está disponible")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Descargar PDF" })).not.toBeInTheDocument();
  });
});
