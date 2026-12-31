import { fireEvent, render as rtlRender, screen,waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StockCostLotsDialog } from "./StockCostLotsDialog";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { StockRow } from "../types";

const state=vi.hoisted(()=>({result:{} as Record<string,unknown>,query:vi.fn(),retry:vi.fn(),rpc:vi.fn()}));
vi.mock("../hooks/useStockCostLots",()=>({useStockCostLots:(company:string,item:string)=>{state.query(company,item);return state.result;}}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:state.rpc}}));
function render(node:ReactNode) {
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 return rtlRender(node,{wrapper:({children}:{children:ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>});
}
beforeEach(()=>{vi.clearAllMocks();sessionStorage.clear();});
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
    expect(screen.getByText("Costo puesto promedio")).toBeVisible();
    expect(screen.getByText("Último costo neto")).toBeVisible();
    expect(state.rpc).not.toHaveBeenCalled();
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
  it("reads source links only with purchase permission",async()=>{
    state.result={data:lots,isLoading:false,isFetching:false,refetch:state.retry};
    state.rpc.mockResolvedValue({data:[{lot_id:"b",order_id:"order",order_number:104,receipt_id:"receipt",reference:"R-1",supplier:"Proveedor B",currency:"ARS",net_cost_per_order_unit:450,exchange_rate:1,conversion_factor:1}],error:null});
    render(<StockCostLotsDialog companyId="company-a" item={item} canReadPurchaseSources onClose={vi.fn()}/>);
    expect(await screen.findByText(/Pedido #104 · R-1/)).toBeVisible();
    expect(state.rpc).toHaveBeenCalledWith("list_item_purchase_lot_sources",{p_company_id:"company-a",p_item_id:"item-a"});
  });
  it("lets stock editors document a missing lot cost without stock or price writes; confirms current remaining quantity",async()=>{
    state.result={data:lots.map(l=>l.id==="c"?{...l,can_correct_cost:true,manual_revision_id:null,manual_cost_history:[]}:l),isLoading:false,isFetching:false,refetch:state.retry};
    state.rpc.mockImplementation(async(name,args)=>({data:{id:args.p_operation_id,company_id:"company-a",actor_id:"actor-a",lot_id:"c",revision:1,previous_revision_id:null,previous_unit_cost:null,unit_cost_ars:0,cost_source:"DOCUMENTED",reason:"Inventario",reference:"Remito QA",balance_at_confirmation:2,created_at:"2026-12-29T12:00:00Z",replayed:false},error:null}));
    render(<StockCostLotsDialog companyId="company-a" actorId="actor-a" canCorrectCosts item={item} onClose={vi.fn()}/>);
    fireEvent.click(screen.getByRole("button",{name:"Completar costo"}));
    const confirm=screen.getByRole("button",{name:"Confirmar corrección"});expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nuevo costo real neto (ARS por m)"),{target:{value:"0"}});
    fireEvent.click(screen.getByRole("radio",{name:/Documentado/}));
    fireEvent.change(screen.getByLabelText("Motivo *"),{target:{value:"Inventario"}});
    fireEvent.change(screen.getByLabelText("Evidencia o método de estimación *"),{target:{value:"Remito QA"}});
    fireEvent.click(screen.getByRole("checkbox",{name:/Confirmo el motivo/}));expect(confirm).toBeEnabled();fireEvent.click(confirm);
    await waitFor(()=>expect(screen.getByText(/Costo de partida confirmado/)).toBeVisible());
    expect(state.rpc).toHaveBeenCalledWith("correct_stock_lot_unit_cost",expect.objectContaining({p_company_id:"company-a",p_lot_id:"c",p_unit_cost_ars:0,p_cost_source:"DOCUMENTED",p_expected_revision_id:null,p_expected_remaining_quantity:2}));
    expect(state.rpc.mock.calls.every(call=>call[0]==="correct_stock_lot_unit_cost")).toBe(true);
  });
  it("does not expose editing of receipt-linked or unverified lots and keeps estimates separate",()=>{
    state.result={data:lots.map(l=>l.id==="b"?{...l,can_correct_cost:false,cost_correction_block_reason:"Corregir desde compras",manual_cost_source:"ESTIMATED"}:l),isLoading:false,isFetching:false,refetch:state.retry};
    render(<StockCostLotsDialog companyId="company-a" actorId="actor-a" canCorrectCosts item={item} onClose={vi.fn()}/>);
    expect(screen.getByText("Corregir desde compras")).toBeVisible();expect(screen.queryByRole("button",{name:"Corregir costo"})).not.toBeInTheDocument();
    expect(screen.getByText(/Valor estimado separado/)).toBeVisible();expect(screen.getByText(/Estimado · fuera del capital confirmado/)).toBeVisible();
  });
  it("warns if balances fetched at different times differ instead of inventing a reconciled total",()=>{
    state.result={data:lots,isLoading:false,isFetching:false,refetch:state.retry};render(<StockCostLotsDialog companyId="company-a" item={{...item,total:5}} onClose={vi.fn()}/>);
    expect(screen.getByRole("alert")).toHaveTextContent("Saldo de lotes consultado: 6 m");
  });
});
