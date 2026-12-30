import { describe, it, expect, vi, beforeEach } from "vitest";
import { createItemForm } from "./form";
import { createCompleteItemArgs, loadItemCreationAttempt, saveCompleteItem } from "./complete-item";

const { rpc } = vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
const key="test-creation:company:user";
const form={...createItemForm(),name:"Caño",unit:"m",initial_operation_id:"operation",initial_cost:"10000",initial_stock:"1,5",initial_aliases:" ABC\nDEF",initial_prices:{list:"19900"}};
const item={name:"Caño",unit:"m"};
beforeEach(()=>{localStorage.clear();rpc.mockReset();});
describe("Alta integral de ítem",()=>{
  it("prepara alias, cantidad y precios sin convertir campos vacíos en cero",()=>{
    const args=createCompleteItemArgs("company",item,form,"operation");
    expect(args).toMatchObject({p_company_id:"company",p_cost:10000,p_initial_stock:1.5,p_aliases:["abc","def"],p_prices:{list:19900}});
    expect(createCompleteItemArgs("company",item,createItemForm(),"operation").p_cost).toBeNull();
    expect(()=>createCompleteItemArgs("company",item,{...form,unit:"un"},"operation")).toThrow(/unidad entera/);
  });
  it("requires explicit acceptance of an unvalued initial lot without recording zero",()=>{
    const unknown={...form,initial_cost:"",initial_unknown_cost_confirmed:false};
    expect(()=>createCompleteItemArgs("company",item,unknown,"operation")).toThrow(/sin costo valorado/);
    expect(createCompleteItemArgs("company",item,{...unknown,initial_unknown_cost_confirmed:true},"operation").p_cost).toBeNull();
    // Undefined flag occurs only in an old pending attempt; keep identical wire parameters.
    expect(createCompleteItemArgs("company",item,{...unknown,initial_unknown_cost_confirmed:undefined},"operation"))
      .toEqual(createCompleteItemArgs("company",item,{...unknown,initial_unknown_cost_confirmed:true},"operation"));
    expect(createCompleteItemArgs("company",item,{...unknown,initial_cost:"0"},"operation").p_cost).toBe(0);
  });

  it("reutiliza el intento después de una respuesta perdida y una reapertura",async()=>{
    rpc.mockRejectedValueOnce(new Error("sin conexión")).mockResolvedValueOnce({data:{company_id:"company",id:"item"},error:null});
    await expect(saveCompleteItem(key,"company",item,form)).rejects.toThrow("sin conexión");
    const pending=loadItemCreationAttempt(key);
    expect(pending?.form).toEqual(form);
    await expect(saveCompleteItem(key,"company",item,pending!.form)).resolves.toMatchObject({id:"item"});
    expect(rpc.mock.calls[0][1]).toEqual(rpc.mock.calls[1][1]);
    expect(loadItemCreationAttempt(key)).toBeNull();
  });
  it("no permite cambiar un intento incierto ni crear otro",async()=>{
    rpc.mockRejectedValueOnce(new Error("red"));
    await expect(saveCompleteItem(key,"company",item,form)).rejects.toThrow("red");
    await expect(saveCompleteItem(key,"company",item,{...form,initial_stock:"2"})).rejects.toThrow("pendiente de confirmación");
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it.each(["42501","PGRST202","22023"])("conserva una respuesta incierta previa aunque el reintento rechace con %s",async(code)=>{
    rpc.mockRejectedValueOnce(new Error("red")).mockResolvedValueOnce({data:null,error:{code,message:"Rechazo posterior"}});
    await expect(saveCompleteItem(key,"company",item,form)).rejects.toThrow("red");
    const original=loadItemCreationAttempt(key);
    await expect(saveCompleteItem(key,"company",item,form)).rejects.toThrow("El intento queda conservado");
    expect(loadItemCreationAttempt(key)).toEqual(original);
    expect(rpc.mock.calls[0][1]).toEqual(rpc.mock.calls[1][1]);
  });
  it("permite corregir una validación SQL que rechazó la transacción",async()=>{
    rpc.mockResolvedValueOnce({data:null,error:{code:"22023",message:"Lista inválida"}});
    await expect(saveCompleteItem(key,"company",item,form)).rejects.toThrow("Lista inválida");
    expect(loadItemCreationAttempt(key)).toBeNull();
  });
});
