import { describe, expect, it, vi } from "vitest";
import { saveDraftWithCapability, type AtomicDraftArgs } from "./atomic-draft-save";

const args: AtomicDraftArgs = { p_company_id:"company-a", p_document_id:null, p_header:{total:121}, p_lines:[{quantity:1}] };
describe("draft persistence RPC capability and unknown outcomes", () => {
  it("uses the atomic RPC exclusively when it saves", async () => {
    const rpc=vi.fn().mockResolvedValue({data:"doc-id",error:null}), legacy=vi.fn(), state={uncertain:false};
    await expect(saveDraftWithCapability(args,rpc,legacy,state)).resolves.toBe("doc-id");
    expect(rpc).toHaveBeenCalledExactlyOnceWith(args);
    expect(legacy).not.toHaveBeenCalled();
  });
  it("falls back only when PostgREST positively reports the specific function missing before SQL execution", async () => {
    const rpc=vi.fn().mockResolvedValue({data:null,error:{code:"PGRST202",message:"Could not find the function public.save_document_draft_atomic in the schema cache"}}), legacy=vi.fn().mockResolvedValue("legacy-id"), state={uncertain:false};
    await expect(saveDraftWithCapability(args,rpc,legacy,state)).resolves.toBe("legacy-id");
    expect(legacy).toHaveBeenCalledOnce();
  });
  it.each([{code:"PGRST202",message:"other RPC missing in schema cache"}, {code:"",message:"Failed to fetch"}, {code:"08006",message:"connection failure"}, {code:"40003",message:"completion unknown"}, null])("fails closed for uncertain response: %o", async (error) => {
    const rpc=vi.fn().mockResolvedValue({data:null,error}), legacy=vi.fn(), state={uncertain:false};
    await expect(saveDraftWithCapability(args,rpc,legacy,state)).rejects.toThrow("No se pudo confirmar");
    await expect(saveDraftWithCapability(args,rpc,legacy,state)).rejects.toThrow("No se pudo confirmar");
    expect(legacy).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledOnce();
  });
  it("rejects transport failure without attempting an old write",async ()=>{
    const rpc=vi.fn().mockRejectedValue(Error("timeout")), legacy=vi.fn(), state={uncertain:false};
    await expect(saveDraftWithCapability(args,rpc,legacy,state)).rejects.toThrow("No se pudo confirmar");
    expect(legacy).not.toHaveBeenCalled();
    expect(state.uncertain).toBe(true);
  });
  it("allows retrying a corrected payload after a known database transaction rejection",async ()=>{
    const rollback={code:"23514",message:"invalid quantity"}, rpc=vi.fn().mockResolvedValueOnce({data:null,error:rollback}).mockResolvedValueOnce({data:"doc",error:null}), legacy=vi.fn(), state={uncertain:false};
    await expect(saveDraftWithCapability(args,rpc,legacy,state)).rejects.toEqual(rollback);
    expect(state.uncertain).toBe(false);
    await expect(saveDraftWithCapability(args,rpc,legacy,state)).resolves.toBe("doc");
    expect(legacy).not.toHaveBeenCalled();
  });
  it("blocks a concurrent double submit while the RPC is still running",async ()=>{
    let complete:(value:unknown)=>void=()=>{};
    const rpc=vi.fn().mockReturnValue(new Promise(resolve=>{complete=resolve;})), legacy=vi.fn(), state={uncertain:false};
    const first=saveDraftWithCapability(args,rpc,legacy,state);
    await expect(saveDraftWithCapability(args,rpc,legacy,state)).rejects.toThrow("Ya hay un guardado");
    complete({data:"doc",error:null});
    await expect(first).resolves.toBe("doc");
    expect(rpc).toHaveBeenCalledOnce();
  });
});
