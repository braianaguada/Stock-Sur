import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhysicalInventoryWorkspace } from "./PhysicalInventoryWorkspace";
import * as api from "./api";
import type { InventoryDetail } from "./model";
import type { StockRow } from "../types";
import { getNavigationRisk } from "@/hooks/use-navigation-risk";

vi.mock("./api");
const companyId = "00000000-0000-4000-8000-000000000001";
const userId = "00000000-0000-4000-8000-000000000002";
const id = "00000000-0000-4000-8000-000000000003";
const itemId = "00000000-0000-4000-8000-000000000004";
const when = "2026-12-29T12:00:00Z";
const catalog = [{ item_id:itemId,item_name:"Motor",item_sku:"0004",item_unit:"un",total:3 }] as StockRow[];
const props = { companyId, userId, canEdit: true, catalog, catalogLoading: false, catalogError: null, retryCatalog: vi.fn() };
let detail: InventoryDetail;
const load = (canEdit = true) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><PhysicalInventoryWorkspace {...props} canEdit={canEdit} /></QueryClientProvider>);
};
const open = async () => { fireEvent.click(await screen.findByRole("button", { name: "Retomar" })); await screen.findByRole("button", { name: "Guardar borrador" }); };
beforeEach(() => {
  cleanup(); sessionStorage.clear(); vi.resetAllMocks();
  detail = { id, title: "Lote motores", blind: true, status: "DRAFT", revision: 0, created_at: when, updated_at: when, closed_at: null, reason: null,
    lines: [{item_id:itemId,item_name:"Motor",item_sku:"0004",unit:"un",baseline_quantity:"3",counted_quantity:null,counted_at:null,baseline_at:when,difference:null,stale:false,item_available:true,movement_id:null}] };
  vi.mocked(api.listInventory).mockResolvedValue({ page:1,total:1,items:[{id,title:detail.title,blind:true,status:"DRAFT",revision:0,created_at:when,updated_at:when,closed_at:null,total:1,counted:0}] });
  vi.mocked(api.loadInventory).mockImplementation(async () => structuredClone(detail));
  vi.mocked(api.saveInventory).mockImplementation(async (_company,_id,_rev,payload) => {
    detail = {...detail,revision:detail.revision+1,lines:[{...detail.lines[0],counted_quantity:payload[itemId],difference:payload[itemId] === "0" ? "-3" : null}]}; return detail.revision;
  });
  vi.mocked(api.applyInventory).mockImplementation(async () => { detail={...detail,status:"APPLIED",revision:detail.revision+1,closed_at:when,reason:"Control"}; return {adjusted:1,already_applied:false}; });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe("physical inventory workspace", () => {
  it("saves zero and restores the persisted draft after F5/remount", async () => {
    const first = load(); await open();
    expect(screen.getByText("Ocultas")).toBeInTheDocument();
    const input = screen.getAllByLabelText("Cantidad física 0004")[0];
    fireEvent.change(input,{target:{value:"0"}});
    expect(screen.getByRole("button",{name:"Revisar diferencias"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"Guardar borrador"}));
    await waitFor(()=>expect(api.saveInventory).toHaveBeenCalledWith(companyId,id,0,{[itemId]:"0"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Revisar diferencias"})).not.toBeDisabled());
    first.unmount();load();
    await waitFor(()=>expect(screen.getAllByLabelText("Cantidad física 0004")[0]).toHaveValue("0"));
    expect(api.applyInventory).not.toHaveBeenCalled();
  });
  it("reviews server values then requires explicit confirmation to apply", async () => {
    detail.lines[0].counted_quantity="0";detail.lines[0].difference="-3";
    load();await open();
    fireEvent.click(screen.getByRole("button",{name:"Revisar diferencias"}));
    const field=await screen.findByLabelText("Motivo de cierre");
    fireEvent.change(field,{target:{value:"Control"}});
    fireEvent.click(screen.getByRole("button",{name:"Confirmar aplicación"}));
    expect(api.applyInventory).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Aplicar ajustes"}));
    await waitFor(()=>expect(api.applyInventory).toHaveBeenCalledTimes(1));
    expect(api.applyInventory).toHaveBeenCalledWith(companyId,id,0,"Control");
  });
  it("stale items are disabled and cannot be applied", async () => {
    detail.lines[0].stale=true; detail.lines[0].counted_quantity="0";detail.lines[0].difference="-3";
    load();await open();
    expect(screen.getAllByLabelText("Cantidad física 0004")[0]).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"Revisar diferencias"}));
    await screen.findByLabelText("Motivo de cierre");
    expect(screen.getByRole("button",{name:"Confirmar aplicación"})).toBeDisabled();
    expect(api.applyInventory).not.toHaveBeenCalled();
  });
  it("read-only users see history but no creation or writes", async () => {
    load(false);fireEvent.click(await screen.findByRole("button",{name:"Ver detalle"}));
    await screen.findByText("Control del conteo");
    expect(screen.queryByRole("button",{name:"Guardar borrador"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Confirmar aplicación"})).not.toBeInTheDocument();
    expect(api.saveInventory).not.toHaveBeenCalled();
  });
  it("persists exact creation request before call and retries same UUID after lost response and F5", async () => {
    const pendingKey = `stock-sur:physical-inventory:${companyId}:${userId}:pending-create`;
    let actualRequest: string[];
    vi.mocked(api.createInventory).mockImplementationOnce(async (_c, countId, title, blind, ids) => {
      const stored = JSON.parse(sessionStorage.getItem(pendingKey)!);
      expect(stored).toEqual({id:countId,title,blind,ids});
      actualRequest = [countId, title, String(blind), ...ids];
      detail = {...detail,id:countId,title};
      throw new Error("Respuesta perdida");
    }).mockImplementationOnce(async (_c, countId, title, blind, ids) => {
      expect([countId,title,String(blind),...ids]).toEqual(actualRequest!);
      return countId;
    });
    const first = load();
    await waitFor(()=>expect(screen.getByRole("button",{name:"Nuevo conteo"})).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button",{name:"Nuevo conteo"}));
    fireEvent.change(screen.getByLabelText("Nombre del lote"),{target:{value:"Lote de prueba"}});
    fireEvent.click(screen.getByRole("checkbox",{name:"Incluir 0004"}));
    fireEvent.click(screen.getByRole("button",{name:"Crear borrador"}));
    await screen.findByRole("button",{name:"Reintentar creación"});
    expect(api.createInventory).toHaveBeenCalledTimes(1);
    first.unmount();load();
    expect(await screen.findByText("Se recuperó una solicitud pendiente",{exact:false})).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Reintentar creación"}));
    await waitFor(()=>expect(api.createInventory).toHaveBeenCalledTimes(2));
    await screen.findByText("Control del conteo");
    expect(sessionStorage.getItem(pendingKey)).toBeNull();
  });
  it("does not create any server draft if request cannot be stored and verified", async () => {
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype,"setItem").mockImplementation(function(k: string,v: string) {
      if(k.endsWith(":pending-create")) throw new Error("Bloqueado");
      return original.call(this,k,v);
    });
    load();await waitFor(()=>expect(screen.getByRole("button",{name:"Nuevo conteo"})).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button",{name:"Nuevo conteo"}));
    fireEvent.change(screen.getByLabelText("Nombre del lote"),{target:{value:"Lote bloqueado"}});
    fireEvent.click(screen.getByRole("checkbox",{name:"Incluir 0004"}));
    fireEvent.click(screen.getByRole("button",{name:"Crear borrador"}));
    await screen.findByRole("button",{name:"Reintentar creación"});
    expect(await screen.findByRole("alert")).toHaveTextContent("No se envió");
    expect(api.createInventory).not.toHaveBeenCalled();
  });
  it("warns of local storage failure and protects unsaved values from silent navigation", async () => {
    load();await open();
    const original=Storage.prototype.setItem;
    vi.spyOn(Storage.prototype,"setItem").mockImplementation(function(k:string,v:string) {
      if(k.endsWith(":local-edits")) throw new Error("Bloqueado");
      return original.call(this,k,v);
    });
    fireEvent.change(screen.getAllByLabelText("Cantidad física 0004")[0],{target:{value:"0"}});
    expect(await screen.findByText("El navegador no pudo conservar tus valores locales.",{exact:false})).toBeInTheDocument();
    expect(getNavigationRisk()).toBe("dirty");
    const event=new Event("beforeunload",{cancelable:true});window.dispatchEvent(event);expect(event.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole("button",{name:"Volver a conteos"}));
    await screen.findByRole("alertdialog",{name:"¿Descartar cambios locales?"});
    expect(api.saveInventory).not.toHaveBeenCalled();
  });
  it("shows unavailable backend rather than fake empty history", async () => {
    vi.mocked(api.listInventory).mockRejectedValue({code:"PGRST202",message:"function missing"});
    load();await screen.findByText("No se pudieron consultar los conteos");
    expect(screen.getByRole("button",{name:"Nuevo conteo"})).toBeDisabled();
    expect(screen.queryByText("Todavía no hay conteos")).toBeNull();
  });
});
