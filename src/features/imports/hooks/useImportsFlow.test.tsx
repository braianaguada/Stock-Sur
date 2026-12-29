import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { act,renderHook,waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach,describe,expect,it,vi } from "vitest";
import { useImportsFlow } from "./useImportsFlow";
import { webcrypto } from "node:crypto";
const mocks=vi.hoisted(()=>({writes:[] as Record<string,unknown>[],receipt:null as unknown,readFile:vi.fn(),failOnce:true}));
vi.mock("@/lib/importParser",()=>({parseImportFile:mocks.readFile}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
 from:(table:string)=>{const q={select:()=>q,eq:()=>q,order:()=>q,range:async()=>({data:table==="price_lists"?[{id:"list-1",name:"Lista Uno",supplier_id:null}]:[],error:null})};return q;},
 rpc:async(name:string,args:Record<string,unknown>)=>{
  if(name==="review_price_list_import")return {data:{rows:[{row_index:2,supplier_code:"",raw_description:"Caño",price:100,previous_price:null,change:"NO_HISTORY",match:"PENDING",item_id:null,item_name:null}],token:"review-token",previous_version_id:null},error:null};
  if(name==="archive_price_list_import"){mocks.writes.push(args);mocks.receipt={version_id:"version-fixture",total:1,matched:0,rejected:1,operation_id:args.p_operation_id,semantics:"ARCHIVE",currency:"ARS"};return mocks.failOnce?{data:null,error:{message:"respuesta de red perdida"}}:{data:mocks.receipt,error:null};}
  if(name==="get_reviewed_import_receipt")return {data:mocks.receipt,error:null};throw new Error(name);
 }
}}));
describe("import atomic recovery",()=>{
 beforeEach(()=>{localStorage.clear();mocks.writes=[];mocks.receipt=null;mocks.failOnce=true;vi.stubGlobal("crypto",webcrypto);mocks.readFile.mockResolvedValue({headers:["nombre","precio"],rows:[{nombre:"Caño",precio:"100"},{nombre:"Inválido",precio:""}],rowNumbers:[2,3],sheet:"CSV",visibleSheets:["CSV"],hiddenRows:0,hiddenSheets:0,emptyRows:0});});
 it("recovers a committed attempt after network failure and remount without sending another write",async()=>{
  const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});const wrapper=({children}:{children:ReactNode})=><QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const args={currentCompanyId:"company-1",actorId:"user-1",toast:vi.fn()};
  const first=renderHook(()=>useImportsFlow(args),{wrapper});await waitFor(()=>expect(first.result.current.priceLists.length).toBe(1));
  act(()=>{first.result.current.setSelectedPriceListId("list-1");first.result.current.setDeclared(true)});
  await act(()=>first.result.current.handleFileUpload(new File(["x"],"lista.csv")));
  act(()=>first.result.current.setMapping({description:"nombre",price:"precio",supplier_code:"__none__"}));await act(()=>first.result.current.goPreview());
  expect(first.result.current.review?.rows).toHaveLength(1);expect(first.result.current.issues).toHaveLength(1);
  act(()=>first.result.current.importMutation.mutate());await waitFor(()=>expect(first.result.current.importMutation.isError).toBe(true));expect(first.result.current.pendingId).toBeTruthy();expect(mocks.writes).toHaveLength(1);
  first.unmount();const second=renderHook(()=>useImportsFlow(args),{wrapper});expect(second.result.current.pendingId).toBe(mocks.writes[0].p_operation_id);
  act(()=>second.result.current.consult.mutate());await waitFor(()=>expect(second.result.current.step).toBe("done"));expect(second.result.current.result?.version_id).toBe("version-fixture");expect(mocks.writes).toHaveLength(1);
  const other=renderHook(()=>useImportsFlow({...args,currentCompanyId:"company-2"}),{wrapper});expect(other.result.current.pendingId).toBeNull();
 });
});
