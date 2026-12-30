import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PurchaseOrdersWorkspace } from "./PurchaseOrdersWorkspace";

function setup(canEdit: boolean, canReceive: boolean) {
  const newOrder = vi.fn();
  const direct = vi.fn();
  const catalog = vi.fn();
  const compare = vi.fn();
  const invoice = vi.fn();
  render(<PurchaseOrdersWorkspace orders={[]} loading={false} retry={vi.fn()} scope={null}
    canEdit={canEdit} canReceive={canReceive} receiptSchemaAvailable onOpen={vi.fn()} onAction={vi.fn()}
    onNew={newOrder} onDirect={direct} onCatalog={catalog} onCompare={compare}
    operations={canEdit ? [{label:"Facturas y costos", onSelect:invoice}] : []}/>);
  return {newOrder, direct, catalog, compare, invoice};
}

describe("compact purchase workspace header", () => {
  it("retains the single primary action and reveals every permitted secondary action in the dialog", async () => {
    const actions = setup(true,true);
    fireEvent.click(screen.getByRole("button",{name:"Nueva orden de compra"}));
    expect(actions.newOrder).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button",{name:"Cargar compra directa"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Más acciones de compras"}));
    const menu=await screen.findByRole("dialog",{name:"Más acciones de compras"});
    expect(within(menu).getByRole("button",{name:"Armar desde catálogos"})).toBeInTheDocument();
    expect(within(menu).getByRole("button",{name:"Cargar compra directa"})).toBeInTheDocument();
    expect(within(menu).getByRole("button",{name:"Comparar proveedores"})).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("button",{name:"Facturas y costos"}));
    expect(actions.invoice).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("preserves readonly catalog access without showing unauthorized mutations",async () => {
    const actions=setup(false,false);
    expect(screen.queryByRole("button",{name:"Nueva orden de compra"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Comparar proveedores"}));
    expect(actions.compare).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button",{name:"Más acciones de compras"}));
    const menu=await screen.findByRole("dialog");
    expect(within(menu).queryByRole("button",{name:"Cargar compra directa"})).not.toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("button",{name:"Armar desde catálogos"}));
    expect(actions.catalog).toHaveBeenCalledOnce();
  });
});
