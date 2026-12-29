import { beforeEach,describe,expect,it,vi } from "vitest";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/features/services/db",()=>({serviceDb:{rpc}}));
import { EMPTY_INTERNAL_FORM, fetchInternalMaterialContext, fetchInternalMaterialDraft, formFromInternalDraft, searchInternalMaterialItems, saveInternalMaterial, validateInternalForm, type InternalForm } from "./internal-material";
import { buildItemDisplayName } from "@/lib/item-display";
const source={id:"item",name:"Filtro",sku:"SKU1",unit:"un",brand:"Marca",model:null,attributes:"LEGACY VIEJO",stock:7};
const approved={key:"diametro",label:"Diámetro",value:"1/4",unit:null,commercial:true,order:20};
const privateField={key:"privado",label:"Nota privada",value:"No mostrar",unit:null,commercial:false,order:30};
const form:InternalForm={...EMPTY_INTERNAL_FORM,technicianId:"tech",destination:"  Reparación de cámara QA ",lines:[{itemId:"item",sku:"SKU1",description:"Filtro",unit:"un",quantity:"3",stock:5,active:true}]};
describe("internal stock-only material workflow",()=>{
 beforeEach(()=>rpc.mockReset());
 it("requires a technician, destination and catalog lines, but not a formal job",()=>{
  expect(validateInternalForm(form)).toBeNull();
  expect(validateInternalForm({...form,technicianId:""})).toMatch(/técnico/);
  expect(validateInternalForm({...form,destination:" "})).toMatch(/destino/);
  expect(validateInternalForm({...form,lines:[]})).toMatch(/materiales/);
  expect(validateInternalForm({...form,serviceId:"linked"})).toBeNull();
 });
 it("rejects fractional units, changing units and duplicated items",()=>{
  const line=form.lines[0];
  expect(validateInternalForm({...form,lines:[{...line,unit:"unidades",quantity:"1,5"}]})).toMatch(/cantidades/i);
  expect(validateInternalForm({...form,lines:[{...line,active:false}]})).toMatch(/unidad/);
  expect(validateInternalForm({...form,lines:[line,line]})).toMatch(/repitas/);
  expect(validateInternalForm({...form,lines:[{...line,unit:"m",quantity:"1,500"}]})).toBeNull();
  expect(validateInternalForm({...form,lines:[{...line,unit:"m",quantity:"1,1234"}]})).toMatch(/cantidades/i);
 });
 it("submits exact request UUID and no commercial pricing or financial records",async()=>{
  rpc.mockResolvedValue({data:"request",error:null});
  await expect(saveInternalMaterial({companyId:"company",requestId:"request",documentId:null,pointOfSale:7,form})).resolves.toBe("request");
  expect(rpc).toHaveBeenCalledWith("create_internal_material_withdrawal",{p_company_id:"company",p_request_id:"request",p_point_of_sale:7,p_technician_id:"tech",p_destination:"Reparación de cámara QA",p_service_id:null,p_lines:[{item_id:"item",quantity:3,unit:"un"}]});
 });
 it("edits only destination and materials of saved draft, preserving technical recipient and link",async()=>{
  rpc.mockResolvedValue({data:"saved",error:null});
  await saveInternalMaterial({companyId:"company",requestId:"request",documentId:"saved",pointOfSale:7,form:{...form,serviceId:"linked"}});
  expect(rpc).toHaveBeenCalledWith("update_internal_material_withdrawal",{p_company_id:"company",p_document_id:"saved",p_destination:"Reparación de cámara QA",p_lines:[{item_id:"item",quantity:3,unit:"un"}]});
 });
 it("uses validated v2 labels, treats [] as approved empty and null as historical fallback",async()=>{
  rpc.mockResolvedValueOnce({data:[{...source,characteristics_v2:[approved,privateField]},{...source,characteristics_v2:[]},{...source,characteristics_v2:null}],error:null});
  const rows=await searchInternalMaterialItems("company","filtro");
  expect(rpc).toHaveBeenCalledWith("search_internal_material_items_v2",{p_company_id:"company",p_query:"filtro",p_limit:20});
  const labels=rows.map(row=>buildItemDisplayName({name:row.name,brand:row.brand,model:row.model,attributes:row.attributes,characteristics_v2:row.characteristics_v2}));
  expect(labels).toEqual(["Filtro · Marca · Diámetro: 1/4","Filtro · Marca","Filtro - Marca | LEGACY VIEJO"]);
 });
 it("falls back only if new RPC is missing; malformed v2 never revives legacy fields",async()=>{
  rpc.mockResolvedValueOnce({data:null,error:{code:"PGRST202"}}).mockResolvedValueOnce({data:[source],error:null});
  expect((await searchInternalMaterialItems("company","filtro"))[0].characteristics_v2).toBeNull();
  expect(rpc.mock.calls[1][0]).toBe("search_internal_material_items");
  rpc.mockReset();rpc.mockResolvedValueOnce({data:[source],error:null});
  await expect(searchInternalMaterialItems("company","filtro")).rejects.toThrow();
  expect(rpc).toHaveBeenCalledTimes(1);
  rpc.mockReset();rpc.mockResolvedValueOnce({data:null,error:{code:"42501"}});
  await expect(searchInternalMaterialItems("company","filtro")).rejects.toEqual({code:"42501"});
  expect(rpc).toHaveBeenCalledTimes(1);
 });
 it("retains previously saved line descriptions, SKU, unit and quantities when reopening",async()=>{
  const context={destination:"Destino",service_id:null,service_title:null,job_id:null,job_title:null,linked:false,technician_id:"tech",origin_document_id:"doc",historical:false};
  rpc.mockResolvedValueOnce({data:{document_id:"doc",status:"BORRADOR",point_of_sale:1,context,lines:[{item_id:"item",description:"Snapshot anterior",sku:"SKU anterior",unit:"m",quantity:1.25,stock:8,active:true}]},error:null});
  const draft=await fetchInternalMaterialDraft("company","doc");
  expect(formFromInternalDraft(draft!).lines[0]).toMatchObject({description:"Snapshot anterior",sku:"SKU anterior",unit:"m",quantity:"1.25"});
 });
 it("does not turn absent stock or context into fake values",async()=>{
  rpc.mockResolvedValueOnce({data:null,error:null});
  await expect(fetchInternalMaterialDraft("company","existing")).resolves.toBeNull();
  rpc.mockResolvedValueOnce({data:null,error:null});
  await expect(fetchInternalMaterialContext("company","legacy")).resolves.toBeNull();
  rpc.mockResolvedValueOnce({data:{destination:"x"},error:null});
  await expect(fetchInternalMaterialContext("company","existing")).rejects.toThrow();
 });
});
