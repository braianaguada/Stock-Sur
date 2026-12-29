import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DocumentProductPicker, type DocumentPickerItem } from "./DocumentProductPicker";

const base: DocumentPickerItem = { id:"item", sku:"0001", name:"Manguera cristal", unit:"m", brand:"Plastiflex",
  characteristics_v2:[{key:"diameter",label:"Diámetro",value:"3/8",unit:"pulg",commercial:true,order:1},
    {key:"material",label:"Material",value:"PVC",unit:null,commercial:false,order:2}],
  available_stock: 4.5, effective_price:2500, price_state:"ready", price_source:"Fórmula", price_list_name:"Consumidor final" };
const setup=(items:DocumentPickerItem[], stockOnly=false, linkingManual=false)=>{
  const onAddItem=vi.fn();
  render(<DocumentProductPicker items={items} resultCount={items.length} selectedItemIds={new Set()} linkingManual={linkingManual} onAddItem={onAddItem} stockOnly={stockOnly}/>);
  return onAddItem;
};
describe("document product picker",()=>{
 it("shows localized quantity and final list price with no internal characteristics",()=>{
  const add=setup([base]);
  expect(screen.getByText(/Stock disponible:/).parentElement).toHaveTextContent("4,5 m");
  expect(screen.getByText(/2.500,00/)).toBeInTheDocument();
  expect(screen.getByText(/Consumidor final/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Ver características"}));
  expect(screen.getByText(/3/8 pulg/)).toBeInTheDocument();
  expect(screen.queryByText("PVC")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Agregar"}));expect(add).toHaveBeenCalledWith("item");
 });
 it.each(["pending","missing","unknown","manual"] as const)("does not add a product with %s price in a commercial document",price_state=>{
  const add=setup([{...base,price_state,effective_price:null,available_stock:undefined}]);
  expect(screen.getByText(/Stock disponible:/).parentElement).toHaveTextContent("Sin consultar");
  expect(screen.getByRole("button",{name:"Revisar precio"})).toBeDisabled();expect(add).not.toHaveBeenCalled();
 });
 it("stock-only can select a catalog item without exposing any price",()=>{
  const add=setup([{...base,price_state:"missing", effective_price:null}],true);
  expect(screen.queryByText(/Sin precio en lista/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Agregar"}));expect(add).toHaveBeenCalledWith("item");
 });
});
