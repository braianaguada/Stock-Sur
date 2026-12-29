import { beforeEach,describe,expect,it,vi } from "vitest";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/features/services/db",()=>({serviceDb:{rpc}}));
import { EMPTY_INTERNAL_FORM, fetchInternalMaterialContext, fetchInternalMaterialDraft, saveInternalMaterial, validateInternalForm, type InternalForm } from "./internal-material";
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
 it("does not turn absent stock or context into fake values",async()=>{
  rpc.mockResolvedValueOnce({data:null,error:null});
  await expect(fetchInternalMaterialDraft("company","existing")).resolves.toBeNull();
  rpc.mockResolvedValueOnce({data:null,error:null});
  await expect(fetchInternalMaterialContext("company","legacy")).resolves.toBeNull();
  rpc.mockResolvedValueOnce({data:{destination:"x"},error:null});
  await expect(fetchInternalMaterialContext("company","existing")).rejects.toThrow();
 });
});
