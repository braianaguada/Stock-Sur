import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrintModelButton } from "./PrintModelButton";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn(), brandCompany: "company-1", permissions: ["suppliers.edit"] as string[], roles: ["user"] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ currentCompany: { id: "company-1" }, companyPermissionCodes: mocks.permissions, roles: mocks.roles }) }));
vi.mock("@/contexts/company-brand-context", () => ({ useCompanyBrand: () => ({ isLoading: false, settings: { company_id: mocks.brandCompany, app_name: "QA" } }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));

function nativePrint() {
  vi.spyOn(document,"hasFocus").mockReturnValue(false);
  const open = vi.spyOn(window,"open").mockReturnValue(null);
  vi.spyOn(window,"focus").mockImplementation(()=>undefined);
  const print = vi.spyOn(window,"print").mockImplementation(()=>undefined);
  return {open,print};
}
async function printPreview() {
  const frame = await screen.findByTitle("Vista previa de impresión");
  const html = frame.getAttribute("srcdoc")!;
  await waitFor(() => expect(screen.getByRole("button",{name:"Imprimir ahora"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Imprimir ahora"}));
  fireEvent.click(screen.getByRole("button",{name:"Cerrar"}));
  return html;
}
describe("PrintModelButton", () => {
  beforeEach(() => { mocks.rpc.mockReset(); mocks.toast.mockReset(); mocks.brandCompany = "company-1"; mocks.permissions = ["suppliers.edit"]; mocks.roles = ["user"]; });
  afterEach(() => vi.restoreAllMocks());

  it("keeps purchase-order printing in its own section", () => {
    expect(readFileSync("src/pages/Documents.tsx", "utf8")).not.toContain("PrintModelButton");
    expect(readFileSync("src/pages/PurchaseOrders.tsx", "utf8")).toContain("<PrintModelButton");
  });

  it("keeps the action visible and explains missing permission without allocating numbers", () => {
    mocks.permissions = [];
    render(<PrintModelButton />);
    const button = screen.getByRole("button", { name: "Imprimir plantillas" });
    expect(button).toBeDisabled();
    expect(screen.getByText(/Necesitás permiso para editar proveedores/)).toBeVisible();
    fireEvent.click(button);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("allows an effective superadmin without explicit supplier permissions", async () => {
    mocks.roles = ["user", "superadmin"];
    mocks.permissions = [];
    const win = nativePrint();
    mocks.rpc.mockResolvedValue({ data: { firstNumber: 1, secondNumber: 2, sheetCount: 1, lastNumber: 1 }, error: null });
    render(<PrintModelButton />);
    fireEvent.click(screen.getByRole("button", { name: /Imprimir/ }));
    await printPreview();
    expect(win.print).toHaveBeenCalledTimes(1);
    expect(win.open).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("reserve_purchase_order_template_sheets", { p_company_id: "company-1", p_request_id: expect.any(String), p_sheet_count: 1 });
  });

  it("does not reserve numbers using another company's branding", () => {
    mocks.brandCompany = "company-2";
    render(<PrintModelButton />);
    expect(screen.getByRole("button", { name: "Imprimir plantillas" })).toBeDisabled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("reprints the same sheet without allocating more numbers", async () => {
    const win = nativePrint();
    mocks.rpc.mockResolvedValue({ data: { firstNumber: 1, secondNumber: 2, sheetCount: 1, lastNumber: 1 }, error: null });
    render(<PrintModelButton />);
    fireEvent.click(screen.getByRole("button", { name: "Imprimir plantillas" }));
    await printPreview();
    expect(win.print).toHaveBeenCalledTimes(1);
    expect(win.open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reimprimir mismo lote" }));
    await printPreview();
    expect(win.print).toHaveBeenCalledTimes(2);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("reserve_purchase_order_template_sheets", { p_company_id: "company-1", p_request_id: expect.any(String), p_sheet_count: 1 });
  });

  it("closes pending previews when leaving the company context", async () => {
    const win = nativePrint();
    let resolve!: (value: unknown) => void;
    mocks.rpc.mockReturnValue(new Promise(done => { resolve = done; }));
    const view = render(<PrintModelButton />);
    fireEvent.click(screen.getByRole("button", { name: "Imprimir plantillas" }));
    view.unmount();
    await act(async () => { resolve({ data: { firstNumber: 1, secondNumber: 2, sheetCount: 1, lastNumber: 1 }, error: null }); });
    expect(win.print).not.toHaveBeenCalled();
    expect(win.open).not.toHaveBeenCalled();
    expect(screen.queryByTitle("Vista previa de impresión")).not.toBeInTheDocument();
  });

  it("reserves the chosen sheet count and reprints that batch after changing the next quantity", async () => {
    const win = nativePrint();
    mocks.rpc.mockResolvedValue({ data: { firstNumber: 11, secondNumber: 12, sheetCount: 3, lastNumber: 13 }, error: null });
    render(<PrintModelButton />);
    fireEvent.change(screen.getByLabelText("Hojas A4"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: /Imprimir/ }));
    const firstHtml = await printPreview();
    expect(win.print).toHaveBeenCalledTimes(1);
    expect(win.open).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("reserve_purchase_order_template_sheets", expect.objectContaining({ p_sheet_count: 3 }));
    const printedHtml = firstHtml;
    expect(new DOMParser().parseFromString(printedHtml, "text/html").querySelectorAll("main.page")).toHaveLength(3);
    fireEvent.change(screen.getByLabelText("Hojas A4"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Reimprimir mismo lote" }));
    const secondHtml = await printPreview();
    expect(win.print).toHaveBeenCalledTimes(2);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(secondHtml).toBe(printedHtml);
  });
  it.each(["0", "101", "1.5", ""])("does not reserve invalid sheet quantity %s", value => {
    const open = vi.spyOn(window, "open");
    render(<PrintModelButton />);
    fireEvent.change(screen.getByLabelText("Hojas A4"), { target: { value } });
    expect(screen.getByRole("button", { name: /Imprimir/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Imprimir/ }));
    expect(open).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("retries a failed reservation with the original request and quantity", async () => {
    const win = nativePrint();
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "Connection interrupted" } });
    render(<PrintModelButton />);
    fireEvent.change(screen.getByLabelText("Hojas A4"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: /Imprimir/ }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Hojas A4"), { target: { value: "5" } });
    mocks.rpc.mockResolvedValueOnce({ data: { firstNumber: 1, secondNumber: 2, sheetCount: 3, lastNumber: 3 }, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Reimprimir mismo lote" }));
    await printPreview();
    expect(win.print).toHaveBeenCalled();
    expect(mocks.rpc.mock.calls[1]).toEqual(mocks.rpc.mock.calls[0]);
  });
});
