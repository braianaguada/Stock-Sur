import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StockMovementDialog } from "./StockMovementDialog";
import type { SearchableItem, StockMovementForm } from "@/features/stock/types";

const form: StockMovementForm = {
  item_id: "",
  type: "IN",
  adjustment_direction: "ADD",
  quantity: "",
  reference: "",
};

const item: SearchableItem = {
  id: "item-1",
  name: "Filtro de aceite",
  sku: "FIL-01",
  unit: "UN",
  supplier: null,
  brand: "Marca",
  model: null,
  attributes: null,
  category: null,
};

describe("StockMovementDialog", () => {
  it("starts with the product search control and no selected-product fallback", () => {
    render(
      <StockMovementDialog
        open
        form={form}
        itemSearch=""
        availableItems={[]}
        stockByItemId={new Map()}
        selectedItem={null}
        searchingItems={false}
        isSaving={false}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        onFormChange={vi.fn()}
        onItemSearchChange={vi.fn()}
        onSelectedItemChange={vi.fn()}
      />,
    );

    expect(screen.getByPlaceholderText(/Buscar por nombre/)).toBeInTheDocument();
    expect(screen.getByText("Seleccioná un producto para registrar el movimiento.")).toBeInTheDocument();
    expect(screen.queryByText("Producto seleccionado")).not.toBeInTheDocument();
    expect(screen.queryByText("Item sin nombre")).not.toBeInTheDocument();
    expect(screen.queryByText(/Escribe para buscar/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No hay ítems/)).not.toBeInTheDocument();
  });

  it("selects a search result and clears the search inside the unified control", () => {
    const onFormChange = vi.fn();
    const onItemSearchChange = vi.fn();
    const onSelectedItemChange = vi.fn();

    render(
      <StockMovementDialog
        open
        form={form}
        itemSearch="filtro"
        availableItems={[item]}
        stockByItemId={new Map([["item-1", 12]])}
        selectedItem={null}
        searchingItems={false}
        isSaving={false}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        onFormChange={onFormChange}
        onItemSearchChange={onItemSearchChange}
        onSelectedItemChange={onSelectedItemChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Filtro de aceite/ }));

    expect(onSelectedItemChange).toHaveBeenCalledWith(item);
    expect(onFormChange).toHaveBeenCalledWith({ ...form, item_id: "item-1", unit_cost_ars: "", purchase_supplier: "" });
    expect(onItemSearchChange).toHaveBeenCalledWith("");
  });

  it("shows canonical details in the search result, not legacy or internal text, and retries failed searches",()=>{
    const current={...item,attributes:"Detalle anterior",characteristics_v2:[
      {key:"diametro",label:"Diámetro",value:"3/8",unit:"pulg",commercial:true,order:10},
      {key:"privado",label:"Nota",value:"Uso privado",unit:null,commercial:false,order:20}
    ]};
    const retry=vi.fn(),props={open:true,form,itemSearch:"3/8",availableItems:[current],stockByItemId:new Map(),selectedItem:null,searchingItems:false,isSaving:false,onOpenChange:vi.fn(),onSubmit:vi.fn(),onFormChange:vi.fn(),onItemSearchChange:vi.fn(),onSelectedItemChange:vi.fn(),onRetrySearch:retry};
    const {rerender}=render(<StockMovementDialog {...props}/>);
    expect(screen.getByRole("button",{name:/Diámetro: 3\/8 pulg/})).toBeInTheDocument();
    expect(screen.queryByText(/Detalle anterior|Uso privado/)).not.toBeInTheDocument();
    rerender(<StockMovementDialog {...props} searchError={new Error("503")}/>);
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo consultar el catálogo.");
    expect(screen.queryByRole("button",{name:/Diámetro/})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Reintentar"}));expect(retry).toHaveBeenCalledOnce();
  });

  it("offers cost snapshots only for positive ingress and blocks invalid values", () => {
    const props = { open: true, form: {...form,item_id:item.id,quantity:"3",unit_cost_ars:"abc"}, itemSearch:"", availableItems:[],stockByItemId:new Map([[item.id,2]]),selectedItem:item,searchingItems:false,isSaving:false,onOpenChange:vi.fn(),onSubmit:vi.fn(),onFormChange:vi.fn(),onItemSearchChange:vi.fn(),onSelectedItemChange:vi.fn() };
    const { rerender } = render(<StockMovementDialog {...props} />);
    expect(screen.getByLabelText("Costo unitario sin IVA (ARS)")).toBeVisible();
    expect(screen.getByRole("button", {name:"Registrar"})).toBeDisabled();
    rerender(<StockMovementDialog {...props} form={{...props.form,unit_cost_ars:"0"}} />);
    expect(screen.getByRole("button", {name:"Registrar"})).toBeEnabled();
    rerender(<StockMovementDialog {...props} form={{...props.form,type:"OUT"}} />);
    expect(screen.queryByLabelText("Costo unitario sin IVA (ARS)")).not.toBeInTheDocument();
    expect(screen.getByRole("button", {name:"Registrar"})).toBeEnabled();
  });
  it("closes a confirmed same-item state without discard and preserves genuinely edited drafts",()=>{
    const close=vi.fn(),selected={...form,item_id:item.id};
    const props={open:true,form: {...selected,quantity:"3"},cleanForm:form,itemSearch:"",availableItems:[],stockByItemId:new Map([[item.id,2]]),selectedItem:item,searchingItems:false,isSaving:false,onOpenChange:close,onSubmit:vi.fn(),onFormChange:vi.fn(),onItemSearchChange:vi.fn(),onSelectedItemChange:vi.fn()};
    const {rerender}=render(<StockMovementDialog {...props}/>);
    fireEvent.click(screen.getByRole("button",{name:"Cancelar"}));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("¿Descartar los cambios?");
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Seguir editando"}));
    rerender(<StockMovementDialog {...props} form={selected} cleanForm={selected}/>);
    fireEvent.click(screen.getByRole("button",{name:"Cancelar"}));
    expect(close).toHaveBeenCalledExactlyOnceWith(false);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("previews the stock effect and only registers a removal after confirmation", () => {
    const onSubmit = vi.fn();
    render(<StockMovementDialog open form={{...form, item_id: item.id, type: "ADJUSTMENT", adjustment_direction: "REMOVE", quantity: "3"}} itemSearch="" availableItems={[]} stockByItemId={new Map([[item.id, 2]])} selectedItem={item} searchingItems={false} isSaving={false} onOpenChange={vi.fn()} onSubmit={onSubmit} onFormChange={vi.fn()} onItemSearchChange={vi.fn()} onSelectedItemChange={vi.fn()}/>);
    expect(screen.getByText(/2 → -1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name:"Registrar"}));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {name:"Cancelar"}));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {name:"Registrar"}));
    fireEvent.click(screen.getByRole("button", {name:"Registrar movimiento"}));
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
