import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QuoteDetailDialog } from "./QuoteDetailDialog";
import type { QuoteListRow } from "../types";

const quote: QuoteListRow = { id:"quote-demo", quote_number:42, customer_name:"Cliente de prueba", status:"SENT", total:123456.78, notes:"Entrega acordada", created_at:"2026-12-28T15:00:00Z" };
const lines = [{ id:"line-1", description:"Compresor de prueba", quantity:2, unit_price:61728.39, subtotal:123456.78 }];

describe("quote detail action flow", () => {
  it("shows the selected record, saved lines and amount, no fabricated unit, and exports only when ready", async () => {
    const user = userEvent.setup();
    const onExport = vi.fn(), onOpenChange = vi.fn();
    render(<QuoteDetailDialog open quote={quote} lines={lines} isLoading={false} isError={false} exporting={false} onRetry={vi.fn()} onExport={onExport} onOpenChange={onOpenChange} />);
    const dialog = screen.getByRole("dialog", {name:"Presupuesto #42"});
    expect(within(dialog).getByText("Cliente de prueba")).toBeInTheDocument();
    expect(within(dialog).getByText("Enviado")).toBeInTheDocument();
    expect(within(dialog).getByText("Compresor de prueba")).toBeInTheDocument();
    expect(within(dialog).getByText("Entrega acordada")).toBeInTheDocument();
    expect(within(dialog).queryByRole("columnheader", {name:"Unidad"})).not.toBeInTheDocument();
    expect(within(dialog).getByText("Total guardado")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", {name:"Imprimir / PDF"}));
    expect(onExport).toHaveBeenCalledOnce();
    await user.click(within(dialog).getByRole("button", {name:"Cerrar"}));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
  it("does not show an empty or stale detail on error, and permits retry", async () => {
    const user = userEvent.setup(); const retry = vi.fn();
    render(<QuoteDetailDialog open quote={quote} lines={lines} isLoading={false} isError exporting={false} onRetry={retry} onExport={vi.fn()} onOpenChange={vi.fn()} />);
    expect(screen.getByText("No se pudieron cargar las líneas")).toBeInTheDocument();
    expect(screen.queryByText("Compresor de prueba")).not.toBeInTheDocument();
    expect(screen.getByRole("button", {name:"Imprimir / PDF"})).toBeDisabled();
    await user.click(screen.getByRole("button", {name:"Reintentar"})); expect(retry).toHaveBeenCalledOnce();
  });
});
