import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Item } from "../types";
import { ItemOperationsDialog } from "./ItemOperationsDialog";
const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), update: vi.fn(), insert: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }));
const item: Item = {
  id: "fixture-item", sku: "10001", name: "Caño de cobre", supplier: null, brand: null, model: null,
  attributes: null, unit: "m", category: null, demand_profile: "LOW", demand_monthly_estimate: null, is_active: true,
};
let baseFixture:{base_cost:number;cost_known?:boolean}={base_cost:10000};
const snapshot = {
  price_list_id: "fixture-list", calculated_price: 20630.50, base_cost: 10000, final_price_override: 19900,
  manual_price_enabled: true, manual_price_note: "Vigente", needs_recalculation: false,
  price_lists: { name: "Consumidor Final", flete_pct: 10, utilidad_pct: 55, impuesto_pct: 21 },
};
beforeEach(() => {
  vi.clearAllMocks();
  baseFixture={base_cost:10000};
  sessionStorage.clear();
  mocks.rpc.mockImplementation(async(name)=>({data:name==="stock_entry_capabilities"?{legacy:true,v2:true}:{},error:null}));
  mocks.from.mockImplementation((table: string) => {
    const result = { data: table === "price_list_items" ? [snapshot] : [], error: null };
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "order", "limit"]) builder[method] = () => builder;
    builder.maybeSingle = () => Promise.resolve({ data: table === "item_pricing_base" ? baseFixture : null, error: null });
    builder.update = (...args: unknown[]) => { mocks.update(...args); return builder; };
    builder.insert = mocks.insert;
    builder.single = () => Promise.resolve({ data: {item_id:item.id}, error: null });
    builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
    return builder;
  });
});
function setup(overrides: Partial<Parameters<typeof ItemOperationsDialog>[0]> = {}) {
  const qc = new QueryClient({defaultOptions:{queries:{retry:false}}});
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(<QueryClientProvider client={qc}><ItemOperationsDialog item={item} companyId="fixture-company" userId="fixture-user" canPrice canPriceEdit canStock canStockEdit stock={2} rounding={{enabled:true,increment:500}} onClose={onClose} {...overrides}/></QueryClientProvider>);
  return {user,onClose};
}
describe("item operational sheet", () => {
  it("shows confirmed zero margin against a positive particular", async () => {
    baseFixture={base_cost:0,cost_known:true};
    const {user}=setup();
    await user.click(screen.getByRole("button",{name:"Costos y precios"}));
    expect(await screen.findByText("100%",{exact:true})).toBeInTheDocument();
    expect(screen.getByText(/Margen 100%/)).toBeInTheDocument();
    expect(screen.queryByText("Sin costo confirmado",{exact:true})).not.toBeInTheDocument();
  });
  it("keeps a positive particular with an unknown default but no fabricated margin", async () => {
    baseFixture={base_cost:0,cost_known:false};
    const {user}=setup();
    await user.click(screen.getByRole("button",{name:"Costos y precios"}));
    expect(await screen.findAllByText("Sin costo confirmado",{exact:true})).not.toHaveLength(0);
    expect(screen.getByText(/Margen sin verificar/)).toBeInTheDocument();
    expect(screen.queryByText("100%",{exact:true})).not.toBeInTheDocument();
  });

  it("shows existing list, protects its override in cost preview, and returns a failure without losing the draft", async () => {
    mocks.rpc.mockResolvedValue({error:new Error("network")});
    const {user} = setup();
    await user.click(screen.getByRole("button",{name:"Costos y precios"}));
    expect(await screen.findByText("Consumidor Final",{exact:true})).toBeInTheDocument();
    await user.type(screen.getByLabelText("Nuevo costo"), "12000");
    expect(screen.getByText(/Particular protegido/)).toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"Guardar costo"}));
    expect(await screen.findByText(/No se pudo confirmar la operación/)).toBeInTheDocument();
    expect(screen.getByLabelText("Nuevo costo")).toHaveValue(12000);
    expect(mocks.rpc).toHaveBeenCalledWith("update_item_base_cost", {p_company_id:"fixture-company",p_item_id:"fixture-item",p_base_cost:12000});
  });
  it("can edit a particular price from the same sheet, preserving its note", async () => {
    const {user} = setup();
    await user.click(screen.getByRole("button",{name:"Costos y precios"}));
    await user.click(await screen.findByRole("button",{name:"Cambiar precio"}));
    const input=screen.getByLabelText("Importe particular");
    await user.clear(input);
    await user.type(input,"21500");
    await user.click(screen.getByRole("button",{name:"Guardar precio"}));
    expect(await screen.findByText("Precio de lista actualizado.")).toBeInTheDocument();
    const [payload]=mocks.update.mock.calls[0];
    expect(payload).toMatchObject({manual_price_enabled:true,final_price_override:21500});
    expect(payload).not.toHaveProperty("manual_price_note");
  });
  it("makes stored technical details readable and keeps financial permissions separate", async () => {
    const {user}=setup({item: {...item, description:"Caño de instalación", technical_notes:"Guardar seco", structured_attributes:{"Diámetro":"1/2 pulgada"}, weight:0, weight_unit:"kg", length:150, dimension_unit:"cm", demand_monthly_estimate:7},canReadAliases:true,canPrice:false,canPriceEdit:false,canStock:false,canStockEdit:false});
    expect(screen.getByText("Caño de instalación")).toBeInTheDocument();
    expect(screen.getByText("Guardar seco")).toBeInTheDocument();
    expect(screen.getByText("1/2 pulgada")).toBeInTheDocument();
    expect(screen.getByText("0 kg")).toBeInTheDocument();
    expect(screen.getByText("150 cm")).toBeInTheDocument();
    expect(screen.getByText("7 m/mes")).toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"Proveedores y códigos"}));
    expect(await screen.findByText("Sin códigos registrados.")).toBeInTheDocument();
    expect(mocks.from).toHaveBeenCalledWith("item_aliases");
    expect(mocks.from).not.toHaveBeenCalledWith("price_list_items");
    expect(mocks.from).not.toHaveBeenCalledWith("stock_movements");
  });
  it("quick entry confirms missing cost, preserves pending UUID across a lost response, and retries without changing price",async()=>{
    let request:Record<string,unknown>|null=null;let first=true;
    mocks.rpc.mockImplementation(async(name,args)=>{if(name==="stock_entry_capabilities") return {data:{legacy:true,v2:true},error:null};if(name==="register_item_stock_entry_atomic_v2"){if(first){first=false;request=args;throw new Error("network");}return {data:{id:args.p_operation_id,company_id:"fixture-company",item_id:"fixture-item",created_by:"fixture-user",type:"IN",quantity:2,unit_cost_ars:null},error:null};}return {data:[],error:null};});
    const {user}=setup();await user.click(screen.getByRole("button",{name:"Stock y movimientos"}));
    await user.type(screen.getByLabelText("Cantidad de entrada (m)"),"2");expect(screen.getByRole("button",{name:"Registrar entrada"})).toBeDisabled();
    await user.click(screen.getByRole("checkbox",{name:/Confirmo que esta entrada/}));await user.click(screen.getByRole("button",{name:"Registrar entrada"}));
    expect(await screen.findByRole("alert")).toHaveTextContent(/No se pudo confirmar/);
    expect(screen.getByLabelText("Costo real unitario neto (ARS por m)")).toBeDisabled();
    await user.click(screen.getByRole("button",{name:"Verificar / reintentar entrada"}));expect(await screen.findByText("Entrada de stock registrada.")).toBeVisible();
    expect(mocks.rpc.mock.calls.filter(c=>c[0]==="register_item_stock_entry_atomic_v2").map(c=>c[1])).toEqual([request,request]);
    expect(mocks.rpc.mock.calls.some(c=>c[0]==="update_item_base_cost")).toBe(false);
  });
  it("keeps a pending entry intact and never writes when the schema is missing",async()=>{
    const pending={id:"pending-id",companyId:"fixture-company",itemId:"fixture-item",userId:"fixture-user",quantity:10,version:2,unitCostArs:6000,supplierId:null,costUnknownConfirmed:false};
    sessionStorage.setItem("item-entry-attempt:fixture-user:fixture-company:fixture-item",JSON.stringify(pending));
    mocks.rpc.mockImplementation(async(name)=>name==="stock_entry_capabilities"?{error:{code:"PGRST202"},data:null}:{data:[],error:null});
    setup();
    expect(await screen.findByText(/La versión de stock no está disponible/)).toBeVisible();
    expect(screen.getByRole("button",{name:"Verificar / reintentar entrada"})).toBeDisabled();
    expect(screen.getByLabelText("Cantidad de entrada (m)")).toHaveValue(10);
    expect(JSON.parse(sessionStorage.getItem("item-entry-attempt:fixture-user:fixture-company:fixture-item")!)).toEqual(pending);
    expect(mocks.rpc.mock.calls.some(c=>c[0]==="register_item_stock_entry_atomic_v2")).toBe(false);
  });
  it("does not request pricing data or enable unauthorized controls", async () => {
    const {user,onClose}=setup({canPrice:false,canPriceEdit:false,canStock:false,canStockEdit:false});
    expect(screen.getByText("Sin permiso para consultar precios.")).toBeInTheDocument();
    expect(screen.getByText("Sin permiso para consultar stock.")).toBeInTheDocument();
    expect(mocks.from).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button",{name:"Terminar"}));
    await waitFor(()=>expect(onClose).toHaveBeenCalledOnce());
  });
});
