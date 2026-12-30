import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDocumentSaveAttempt } from "./useDocumentSaveAttempt";

const {rpc} = vi.hoisted(() => ({rpc:vi.fn()}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{rpc}}));

describe("durable document attempts", () => {
  beforeEach(() => {localStorage.clear();rpc.mockReset();});
  it.each(["commercial","service"] as const)("recovers a lost response after remount without a second %s save", async kind => {
    const first = renderHook(() => useDocumentSaveAttempt("company-a","actor-a",kind));
    rpc.mockRejectedValueOnce(Error("transport"));
    await act(async () => {await expect(first.result.current.save({secret:"should not persist"},true)).rejects.toThrow();});
    const key = `stock-sur:document-save:v1:company-a:actor-a:${kind}`;
    const stored = JSON.parse(localStorage.getItem(key)!);
    expect(stored).toEqual({id:expect.any(String),attachments:true});
    expect(localStorage.getItem(key)).not.toContain("secret");
    first.unmount();
    const reloaded = renderHook(() => useDocumentSaveAttempt("company-a","actor-a",kind));
    await act(async () => {await expect(reloaded.result.current.save({new:"mistake"})).rejects.toThrow("resultado del guardado");});
    expect(rpc).toHaveBeenCalledTimes(1);
    const otherCompany = renderHook(() => useDocumentSaveAttempt("company-b","actor-a",kind));
    expect(otherCompany.result.current.pending).toBeNull();
    const otherActor = renderHook(() => useDocumentSaveAttempt("company-a","actor-b",kind));
    expect(otherActor.result.current.pending).toBeNull();
    rpc.mockResolvedValueOnce({data:{status:"SAVED",documentId:"document-a"},error:null});
    await act(async () => {await expect(reloaded.result.current.recover()).resolves.toEqual({status:"SAVED",documentId:"document-a"});});
    expect(rpc).toHaveBeenLastCalledWith("recover_document_save_attempt_v1",{p_company_id:"company-a",p_request_id:stored.id,p_kind:kind,p_close_if_absent:true});
    expect(localStorage.getItem(key)).toBeNull();
  });
  it("blocks writes on a missing schema and permits a new attempt only after definite rollback", async () => {
    const hook=renderHook(()=>useDocumentSaveAttempt("a","actor","commercial"));
    rpc.mockResolvedValueOnce({data:null,error:{code:"PGRST202",message:"Could not find save_document_attempt_v1 in the schema cache"}});
    await act(async()=>{await expect(hook.result.current.save({})).rejects.toThrow("todavía no permite guardar");});
    expect(localStorage.length).toBe(0);
    rpc.mockResolvedValueOnce({data:null,error:{code:"22023",message:"Cantidad inválida"}});
    await act(async()=>{await expect(hook.result.current.save({})).rejects.toMatchObject({code:"22023"});});
    expect(localStorage.length).toBe(0);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[0][1].p_request_id).not.toBe(rpc.mock.calls[1][1].p_request_id);
  });
  it("explicit recovery can close a missing attempt without resending the draft", async()=>{
    const hook=renderHook(()=>useDocumentSaveAttempt("a","actor","service"));
    rpc.mockResolvedValueOnce({data:null,error:{code:"503",message:"unknown"}});
    await act(async()=>{await expect(hook.result.current.save({})).rejects.toThrow("resultado");});
    rpc.mockResolvedValueOnce({data:{status:"CLOSED"},error:null});
    await act(async()=>{await expect(hook.result.current.recover()).resolves.toEqual({status:"CLOSED",documentId:null});});
    expect(rpc.mock.calls.map(call=>call[0])).toEqual(["save_document_attempt_v1","recover_document_save_attempt_v1"]);
  });
  it("never discards a receipt whose target is unavailable or no longer visible", async () => {
    const hook=renderHook(()=>useDocumentSaveAttempt("company-a","actor-a","commercial"));
    rpc.mockRejectedValueOnce(Error("transport"));
    await act(async()=>{await expect(hook.result.current.save({})).rejects.toThrow();});
    const original=localStorage.getItem("stock-sur:document-save:v1:company-a:actor-a:commercial");
    rpc.mockResolvedValueOnce({data:null,error:{code:"P0002",message:"El documento registrado no está disponible."}});
    await act(async()=>{await expect(hook.result.current.recover()).rejects.toMatchObject({code:"P0002"});});
    expect(localStorage.getItem("stock-sur:document-save:v1:company-a:actor-a:commercial")).toBe(original);
    await act(async()=>{await expect(hook.result.current.save({})).rejects.toThrow("resultado del guardado");});
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
