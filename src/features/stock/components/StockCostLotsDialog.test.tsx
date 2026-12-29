import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StockCostLotsDialog } from "./StockCostLotsDialog";
import type { StockRow } from "../types";

const state=vi.hoisted(()=>({result:{} as Record<string,unknown>,query:vi.fn(),retry:vi.fn()}));
vi.mock("../hooks/useStockCostLots",()=>({useStockCostLots:(company:string,item:string)=>{state.query(company,item);return state.result;}}));
const item={item_id:"item-a",item_name:"Caño",item_sku:"SKU-1",item_unit:"m",total:6} as StockRow;
const lots=[
  {id:"a",acquired_at:"2026-10-27T12:00:00Z",kind:"PURCHASE",supplier:"Proveedor A",unit_cost_ars:550,received_quantity:10,remaining_quantity:0,remaining_value_ars:0},
  {id:"b",acquired_at:"2026-10-28T12:00:00Z",kind:"PURCHASE",supplier:"Proveedor B",unit_cost_ars:450,received_quantity:10,remaining_quantity:4,remaining_value_ars:1800},
  {id:"c",acquired_at:"2026-10-26T12:00:00Z",kind:"OPENING",supplier:null,unit_cost_ars:null,received_quantity:2,remaining_quantity:2,remaining_value_ars:null},
];
describe("lots details",()=>{
  it("scopes lookup to company and item; shows actual cost, unvalued stock and history on demand",()=>{
    state.result={data:lots,isLoading:false,isFetching:false,refetch:state.retry};
    const close=vi.fn();render(<StockCostLotsDialog companyId="company-a" item={item} onClose={close}/>);
    expect(state.query).toHaveBeenCalledWith("company-a","item-a");
    expect(screen.getByText("Proveedor B")).toBeVisible();
    expect(screen.queryByText("Proveedor A")).not.toBeInTheDocument();
    expect(screen.getByText("Existencia sin costo")).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Mostrar agotados"}));expect(screen.getByText("Proveedor A")).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Volver a existencias"}));expect(close).toHaveBeenCalledOnce();
  });
  it("differentiates loading/error/empty and never reports zero when query failed",()=>{
    state.result={isLoading:true,refetch:state.retry};const {rerender}=render(<StockCostLotsDialog companyId="company-a" item={item} onClose={vi.fn()}/>);
    expect(screen.getByText("Consultando lotes y costos")).toBeVisible();
    state.result={error:new Error("503"),data:lots,refetch:state.retry};rerender(<StockCostLotsDialog companyId="company-a" item={item} onClose={vi.fn()}/>);
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron consultar los lotes");
    expect(screen.queryByText("Valor con costo registrado")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Reintentar"}));expect(state.retry).toHaveBeenCalledOnce();
  });
  it("warns if balances fetched at different times differ instead of inventing a reconciled total",()=>{
    state.result={data:lots,isLoading:false,isFetching:false,refetch:state.retry};render(<StockCostLotsDialog companyId="company-a" item={{...item,total:5}} onClose={vi.fn()}/>);
    expect(screen.getByRole("alert")).toHaveTextContent("Saldo de lotes consultado: 6 m");
  });
});
