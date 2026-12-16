import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import PublicServiceDocumentPage from "./PublicServiceDocument";

const { payload, savePdf } = vi.hoisted(() => ({
  payload: vi.fn(),
  savePdf: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/features/services/hooks/usePublicServiceDocument", () => ({
  usePublicServiceDocument: () => ({ data: payload() }),
}));
vi.mock("@/lib/pdf-download", () => ({ savePrintHtmlAsPdf: savePdf }));

function renderLink() {
  return render(<MemoryRouter initialEntries={["/compartido/demo-token"]}>
    <Routes><Route path="/compartido/:token" element={<PublicServiceDocumentPage />} /></Routes>
  </MemoryRouter>);
}

describe("enlace público de presupuesto de servicio", () => {
  it("usa tipografía grande en el documento y el PDF descargado desde el enlace", async () => {
    payload.mockReturnValue({
      status: "ok",
      document: { id: "demo", number: 9, type: "QUOTE", status: "APPROVED", issue_date: "2026-08-01", currency: "ARS", subtotal: 100, total: 100 },
      lines: [{ id: "linea", description: "Revisión de equipo", line_total: 100, unit_price: 100, quantity: 1 }],
      attachments: [],
      company: {},
    });
    const { container } = renderLink();
    expect(container.querySelector(".sheet")).toHaveClass("readable-quote");
    expect(screen.getByText("Revisión de equipo")).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Guardar PDF" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Guardar PDF" }));
    await waitFor(() => expect(savePdf).toHaveBeenCalledWith(expect.objectContaining({
      html: expect.stringContaining("density-normal readable-quote"),
      proof: { mode: "public", kind: "service", token: "demo-token" },
    })));
  });

  it("sigue ocultando presupuestos con enlace revocado", () => {
    payload.mockReturnValue({ status: "revoked" });
    const { container } = renderLink();
    expect(screen.getByText("Este presupuesto ya no esta disponible")).toBeVisible();
    expect(container.querySelector(".sheet")).toBeNull();
  });
});
