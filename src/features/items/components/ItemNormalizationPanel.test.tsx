import "@testing-library/jest-dom/vitest";
import {render,screen,waitFor,within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {beforeEach,describe,expect,it,vi} from "vitest";
import {ItemNormalizationPanel} from "./ItemNormalizationPanel";
const fake=vi.hoisted(()=>({rpc:vi.fn(),runAI:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:fake.rpc}}));
vi.mock("../normalization-ai",()=>({LOCAL_AI_DOWNLOAD_LABEL:"Descarga local opcional",supportsLocalSuggestions:()=>true,runLocalCategorySuggestion:fake.runAI}));
const rows=[
 {id:"fixture-1",sku:"00001",name:"mAnGuErA CRISTAL PVC 3/8",attributes:null,category:"Mangueras",structured_attributes:{},characteristics_v2:null,updated_at:"2026-12-29T00:00:00Z"},
 {id:"fixture-2",sku:"00002",name:"Motor 220 V",attributes:null,category:"Eléctricos",structured_attributes:{},characteristics_v2:null,updated_at:"2026-12-29T00:00:00Z"},
];
const setup=()=>{
 const user=userEvent.setup(),qc=new QueryClient({defaultOptions:{queries:{retry:false}}});
 const rendered=render(<QueryClientProvider client={qc}><ItemNormalizationPanel open companyId="company" actorId="actor" onClose={vi.fn()}/></QueryClientProvider>);
 return {user,qc,...rendered};
};
beforeEach(()=>{
 sessionStorage.clear();vi.clearAllMocks();
 fake.rpc.mockImplementation(async(name:string,args:Record<string,unknown>)=>{
  if(name==="list_item_normalization_candidates")return {data:{rows,page:1,total:2},error:null};
  if(name==="list_item_normalization_events")return {data:{rows:[],page:1,total:0},error:null};
  if(name==="apply_reviewed_item_normalization")return {data:{operation_id:args.p_operation_id,applied:1,items:[{item_id:"fixture-1",event_id:"event-1",updated_at:rows[0].updated_at}]},error:null};
  return {data:null,error:new Error("unexpected RPC "+name)};
 });
});
describe("item normalization review panel",()=>{
 it("never writes or downloads a model on mount, and submits only the explicitly accepted row and selected evidence",async()=>{
  const {user}=setup();
  await screen.findByText("mAnGuErA CRISTAL PVC 3/8",{selector:"h3"});
  expect(screen.getByRole("button",{name:"Aplicar 0 revisados"})).toBeDisabled();
  expect(fake.runAI).not.toHaveBeenCalled();
  expect(fake.rpc.mock.calls.every(x=>x[0]==="list_item_normalization_candidates")).toBe(true);
  const card=screen.getByText("mAnGuErA CRISTAL PVC 3/8",{selector:"h3"}).closest("article")!;
  const matches=within(card).getByRole("checkbox",{name:/Material: PVC/});
  await user.click(matches);
  expect(screen.getByRole("button",{name:"Aplicar 0 revisados"})).toBeDisabled();
  await user.click(within(card).getByRole("checkbox",{name:/Revisé y acepto/}));
  await user.click(screen.getByRole("button",{name:"Aplicar 1 revisados"}));
  expect(fake.rpc.mock.calls.some(x=>x[0]==="apply_reviewed_item_normalization")).toBe(false);
  await user.click(screen.getByRole("button",{name:"Confirmar cambios"}));
  await screen.findByText("1 productos normalizados y auditados.");
  const apply=fake.rpc.mock.calls.find(x=>x[0]==="apply_reviewed_item_normalization")!;
  expect(apply[1].p_rows).toEqual([{item_id:"fixture-1",expected_updated_at:rows[0].updated_at,name:"Manguera cristal PVC 3/8",characteristics_v2:[expect.objectContaining({key:"material",value:"PVC"})],accepted:true}]);
  expect(sessionStorage.getItem("item-normalization-attempt:company:actor")).toBeNull();
 });
 it("recovers a stored uncertain attempt without automatic replay, exact UUID on explicit retry",async()=>{
  const attempt={companyId:"company",actorId:"actor",operationId:"same-op",rows:[{item_id:"fixture-1",expected_updated_at:rows[0].updated_at,name:"Manguera cristal",characteristics_v2:[],accepted:true}]};
  sessionStorage.setItem("item-normalization-attempt:company:actor",JSON.stringify(attempt));
  const {user}=setup();
  await screen.findByText("Hay un intento anterior pendiente de comprobar.");
  expect(fake.rpc.mock.calls.some(x=>x[0]==="apply_reviewed_item_normalization")).toBe(false);
  await user.click(screen.getByRole("button",{name:"Verificar / reintentar"}));
  await waitFor(()=>expect(fake.rpc).toHaveBeenCalledWith("apply_reviewed_item_normalization",{p_company_id:"company",p_operation_id:"same-op",p_rows:attempt.rows}));
  await screen.findByText("1 productos normalizados y auditados.");
 });
});

