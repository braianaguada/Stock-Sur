import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StockRecordDialog } from "./StockRecordDialog";
import type { StockRow, Movement } from "../types";

const row: StockRow = { item_id: "p", item_name: "Caño industrial", item_sku: "A-001", item_unit: "m", item_supplier: "Proveedor demo", item_brand: "Marca", item_model: "M", item_attributes:"Atributo completo", item_category:"Cañería", total: 4.5, avg_daily_out_30d: 1, avg_daily_out_90d: 1, avg_daily_out_365d: 1, demand_daily:1, days_of_cover:4.5, months_of_cover_low_rotation:null, health:"RED", low_rotation:false, demand_profile:"HIGH", demand_monthly_estimate:30 };
const movement: Movement = { id:"m", item_id:"p",type:"OUT",quantity:2,reference:"Remito de prueba, referencia completa",created_by:"u",created_by_name:"Operador",created_at:"2026-12-28T13:12:00Z",items:{name:row.item_name,sku:row.item_sku,unit:row.item_unit} };
describe("StockRecordDialog", () => {
  it("exposes actual stock facts; permissions control optional mutation action", () => {
    const view = vi.fn(); const close = vi.fn();
    render(<StockRecordDialog stock={row} onClose={close} onViewMovements={view}/>);
    expect(screen.getByRole("dialog", {name:"Detalle de existencias"})).toBeInTheDocument();
    expect(screen.getByText("Proveedor demo")).toBeInTheDocument();
    expect(screen.getByText("Crítico")).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Nuevo movimiento"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Ver movimientos"})); expect(view).toHaveBeenCalledOnce();
  });
  it("only exposes lot costs through the explicitly authorized action", () => {
    const open = vi.fn();
    const { rerender } = render(<StockRecordDialog stock={row} onClose={vi.fn()} />);
    expect(screen.queryByRole("button", {name:"Ver lotes y costos"})).not.toBeInTheDocument();
    rerender(<StockRecordDialog stock={row} onClose={vi.fn()} onViewCostLots={open} />);
    fireEvent.click(screen.getByRole("button", {name:"Ver lotes y costos"}));
    expect(open).toHaveBeenCalledOnce();
  });
  it("shows immutable movement rather than inventing a historical balance", () => {
    const view = vi.fn();
    render(<StockRecordDialog movement={movement} onClose={vi.fn()} onViewStock={view}/>);
    expect(screen.getByText(movement.reference!)).toBeInTheDocument();
    expect(screen.getByText("Salida")).toBeInTheDocument();
    expect(screen.queryByText("Existencia actual")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Ver existencias"})); expect(view).toHaveBeenCalledOnce();
  });
  it("renders the egress and stock descriptions using current structured commercial characteristics",()=>{
    const canonical=[{key:"diametro",label:"Diámetro",value:"3/8",unit:"pulg",commercial:true,order:10},{key:"interno",label:"Nota",value:"privado",unit:null,commercial:false,order:20}];
    const {rerender}=render(<StockRecordDialog stock={{...row,item_characteristics_v2:canonical}} onClose={vi.fn()}/>);
    expect(screen.getByText("Diámetro: 3/8 pulg")).toBeInTheDocument();
    expect(screen.queryByText("Atributo completo")).not.toBeInTheDocument();
    rerender(<StockRecordDialog movement={{...movement,items:{name:row.item_name,sku:row.item_sku,attributes:"Detalle anterior",characteristics_v2:canonical}}} onClose={vi.fn()}/>);
    expect(screen.getByText("Diámetro: 3/8 pulg")).toBeInTheDocument();
    expect(screen.queryByText(/Detalle anterior|privado/)).not.toBeInTheDocument();
  });

  it("does not show empty optional product metadata", () => {
    render(<StockRecordDialog stock={{...row,item_model:null,item_brand:null,item_supplier:null,item_category:null}} onClose={vi.fn()} />);
    expect(screen.queryByText("Modelo")).not.toBeInTheDocument();
    expect(screen.queryByText("Marca")).not.toBeInTheDocument();
    expect(screen.getByText("SKU")).toBeInTheDocument();
  });
});
