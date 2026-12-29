import { fireEvent,render,screen,waitFor } from "@testing-library/react";
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe,it,expect,vi,beforeEach } from "vitest";
import { WorkMaterialsPanel } from "./WorkMaterialsPanel";
import type { WorkMaterialRow } from "../lib/workMaterials";
const {rpc}=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/features/services/db",()=>({serviceDb:{rpc}}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({companyRoleCodes:[],companyPermissionCodes:["customers.view","customers.edit","documents.view","documents.create","stock.view"]})}));
vi.mock("@/hooks/use-toast",()=>({useToast:()=>({toast:vi.fn()})}));
const row:WorkMaterialRow={job_id:"j1",job_title:"Trabajo",service_id:"s1",service_title:"Instalación",document_id:"doc1",document_number:184,point_of_sale:1,document_status:"EMITIDO",technician_id:"t1",line_id:"l1",item_id:"i1",description:"Caño de cobre",unit:"m",delivered:15,returned:5,consumed:6,pending:4,unit_cost:null};
function view(readonly=false){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><WorkMaterialsPanel companyId="c1" jobId="j1" technicians={[{id:"t1",name:"Ana"}]} readonly={readonly}/></MemoryRouter></QueryClientProvider>)}
describe("WorkMaterialsPanel",()=>{
 beforeEach(()=>{rpc.mockReset();rpc.mockImplementation(async(fn)=>fn==="work_material_rows"?{data:[row],error:null}:{data:null,error:null})});
 it("renders delivered, returned, confirmed and pending, independent of period",async()=>{
  view();
  expect((await screen.findAllByText("Caño de cobre")).length).toBeGreaterThan(0);
  expect(screen.getAllByText("4 m").length).toBeGreaterThan(0);
  expect(screen.getByText("No disponible")).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Nuevo retiro interno"})).toBeEnabled();
  expect(rpc).toHaveBeenCalledWith("work_material_rows",{p_company_id:"c1",p_job_id:"j1",p_after_document_id:null,p_after_line_id:null,p_limit:500});
 });
 it("requires explicit amount and evidence before verification, persists via RPC",async()=>{
  view(); fireEvent.click((await screen.findAllByRole("button",{name:"Verificar"}))[0]);
  const button=screen.getByRole("button",{name:"Confirmar"});
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Consumo real total *"),{target:{value:"11"}});
  fireEvent.change(screen.getByLabelText("Evidencia u observación *"),{target:{value:"Parte firmado"}});
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Consumo real total *"),{target:{value:"8"}});
  expect(button).toBeEnabled();fireEvent.click(button);
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith("confirm_work_material",{p_line_id:"l1",p_consumed:8,p_reason:"Parte firmado"}));
 });
 it("fails closed with a retry instead of showing zero balances",async()=>{
  rpc.mockResolvedValue({data:null,error:new Error("offline")});view();
  expect(await screen.findByText("No se pudieron cargar materiales")).toBeInTheDocument();
  expect(screen.queryByText("Retiros emitidos")).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Nuevo retiro interno"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"Reintentar"})).toBeInTheDocument();
  rpc.mockResolvedValue({data:[row],error:null});
  fireEvent.click(screen.getByRole("button",{name:"Reintentar"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Nuevo retiro interno"})).toBeEnabled());
 });
 it("does not invite creation before the module responds",async()=>{
  view();expect(screen.getByRole("button",{name:"Nuevo retiro interno"})).toBeDisabled();
  await waitFor(()=>expect(screen.getByRole("button",{name:"Nuevo retiro interno"})).toBeEnabled());
 });
 it("explains an absent RPC without allowing writes and re-enables only after a successful check",async()=>{
  rpc.mockResolvedValue({data:null,error:{code:"PGRST202",message:"Function not found in schema cache"}});
  view();
  expect(await screen.findByText("Módulo de materiales aún no disponible")).toBeInTheDocument();
  const cta=screen.getByRole("button",{name:"Nuevo retiro interno"});
  expect(cta).toBeDisabled();fireEvent.click(cta);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByText("Retiros emitidos")).not.toBeInTheDocument();
  expect(rpc.mock.calls.map(c=>c[0])).toEqual(["work_material_rows"]);
  rpc.mockResolvedValue({data:[],error:null});
  fireEvent.click(screen.getByRole("button",{name:"Comprobar disponibilidad"}));
  await waitFor(()=>expect(cta).toBeEnabled());
 });
 it("readonly work exposes no write actions",async()=>{view(true);await screen.findAllByText("Caño de cobre");expect(screen.queryByRole("button",{name:"Nuevo retiro interno"})).not.toBeInTheDocument();expect(screen.queryByRole("button",{name:"Verificar"})).not.toBeInTheDocument()});
});
