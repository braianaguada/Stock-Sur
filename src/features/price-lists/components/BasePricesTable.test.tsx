import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BasePricesTable } from "@/features/price-lists/components/BasePricesTable";
import type { BasePriceRow } from "@/features/price-lists/types";

const row: BasePriceRow = {
  item_id: "item-1",
  sku: "SKU-1",
  name: "Producto prueba",
  attributes: null,
  brand: null,
  model: null,
  category: null,
  unit: "un",
  previous_base_cost: null,
  base_cost: 0,
  cost_variation_pct: null,
  updated_at: null,
  updated_by: null,
};

describe("BasePricesTable", () => {
  it("allows replacing a zero base cost without keeping a leading zero", async () => {
    const user = userEvent.setup();
    const onSaveDraftValue = vi.fn();

    render(
      <TooltipProvider>
        <BasePricesTable
          rows={[row]}
          isSaving={false}
          pageSize={10}
          columnVisibility={{}}
          renderUserName={() => ""}
          onSaveDraftValue={onSaveDraftValue}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Cambiar costo base" }));

    const input = screen.getByLabelText("Nuevo costo");
    expect(input).toHaveValue(null);

    await user.type(input, "125");
    expect(input).toHaveValue(125);

    await user.click(screen.getByRole("button", { name: "Guardar" }));
    expect(onSaveDraftValue).toHaveBeenCalledWith("item-1", 125);
  });

  it("retains explicit, recorded zero in the edit field", async () => {
    const user=userEvent.setup();
    render(<TooltipProvider><BasePricesTable rows={[{...row,cost_known:true}]} isSaving={false} pageSize={10} columnVisibility={{}} renderUserName={()=>""} onSaveDraftValue={vi.fn()}/></TooltipProvider>);
    await user.click(screen.getByRole("button",{name:"Cambiar costo base"}));
    expect(screen.getByLabelText("Nuevo costo")).toHaveValue(0);
  });
  it("keeps the editor and entered value when saving fails", async () => {
    const user = userEvent.setup();
    const handler = vi.fn().mockRejectedValue(new Error("network"));
    render(<TooltipProvider><BasePricesTable rows={[row]} isSaving={false} pageSize={10} columnVisibility={{}} renderUserName={() => ""} onSaveDraftValue={handler}/></TooltipProvider>);
    await user.click(screen.getByRole("button", { name: "Cambiar costo base" }));
    await user.type(screen.getByLabelText("Nuevo costo"), "125");
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se confirmó");
    expect(screen.getByLabelText("Nuevo costo")).toHaveValue(125);
  });
  it("opens the readonly product detail without exposing a write action", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<TooltipProvider><BasePricesTable rows={[row]} isSaving={false} canEdit={false} pageSize={10} columnVisibility={{}} renderUserName={() => "Operador"} onSaveDraftValue={onSave}/></TooltipProvider>);
    await user.click(screen.getByRole("button", { name: "Producto prueba" }));
    expect(screen.getByRole("dialog", { name: "Detalle del costo" })).toBeInTheDocument();
    expect(screen.getByText("Costo actual")).toBeInTheDocument();
    expect(screen.queryByRole("button", {name:"Cambiar costo base"})).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", {name:"Cerrar"}));
    expect(onSave).not.toHaveBeenCalled();
  });

  it("protects a changed draft on cancel", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<TooltipProvider><BasePricesTable rows={[row]} isSaving={false} pageSize={10} columnVisibility={{}} renderUserName={() => ""} onSaveDraftValue={onSave}/></TooltipProvider>);
    await user.click(screen.getByRole("button", { name: "Cambiar costo base" }));
    await user.type(screen.getByLabelText("Nuevo costo"), "125");
    await user.click(screen.getByRole("button", {name:"Cancelar"}));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });
});
