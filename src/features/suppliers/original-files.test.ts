
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { digestSupplierOriginal, matchesReviewedOriginal, SUPPLIER_ORIGINAL_MAX_BYTES, uploadReviewedSupplierOriginal, validateOriginalFile } from "./original-files";
const state=vi.hoisted(()=>({rpc:vi.fn(),upload:vi.fn(),download:vi.fn()}));
vi.mock("@/features/imports/reviewedImportApi",()=>({reviewedImportRpc:state.rpc}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{storage:{from:()=>({upload:state.upload,download:state.download})}}}));
const company="20000000-0000-4000-8000-000000000001",supplier="30000000-0000-4000-8000-000000000001",original="40000000-0000-4000-8000-000000000001";
const fakeFile=(name:string,content:string)=>{
  const bytes=new TextEncoder().encode(content);
  return {name,size:bytes.byteLength,arrayBuffer:async()=>bytes.buffer} as File;
};
vi.stubGlobal("crypto",webcrypto);
afterAll(()=>vi.unstubAllGlobals());
beforeEach(()=>{state.rpc.mockReset();state.upload.mockReset();state.download.mockReset();});
describe("supplier catalog private originals",()=>{
  it("hashes actual bytes and validates extension, name and file size",async()=>{
    const first=await digestSupplierOriginal(fakeFile("lista.csv","hello"));
    expect(first.sha256).toBe("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
    expect(matchesReviewedOriginal(first,await digestSupplierOriginal(fakeFile("lista.csv","hello")))).toBe(true);
    expect(matchesReviewedOriginal(first,await digestSupplierOriginal(fakeFile("lista.csv","other")))).toBe(false);
    expect(()=>validateOriginalFile({name:"lista.exe",size:1})).toThrow();
    expect(()=>validateOriginalFile({name:"lista.xlsx",size:SUPPLIER_ORIGINAL_MAX_BYTES+1})).toThrow();
  });
  it("does not reserve or upload a different file with the same name",async()=>{
    const digest=await digestSupplierOriginal(fakeFile("lista.csv","hello"));
    await expect(uploadReviewedSupplierOriginal(company,supplier,fakeFile("lista.csv","other"),digest)).rejects.toThrow("cambió");
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.upload).not.toHaveBeenCalled();
  });
  it("uploads once without overwrite and consults the exact reservation",async()=>{
    const file=fakeFile("lista.csv","hello"),digest=await digestSupplierOriginal(file);
    const object_path=`${company}/${supplier}/${digest.sha256}`;
    state.rpc.mockResolvedValueOnce({original_id:original,object_path,uploaded:false}).mockResolvedValueOnce({original_id:original,object_path,uploaded:true});
    state.upload.mockResolvedValue({error:null});
    expect(await uploadReviewedSupplierOriginal(company,supplier,file,digest)).toBe(original);
    expect(state.upload).toHaveBeenCalledOnce();
    expect(state.upload).toHaveBeenCalledWith(object_path,file,{contentType:"text/csv",upsert:false});
    expect(state.download).not.toHaveBeenCalled();
  });
  it("recovers a lost upload response only with a verified original, never upserts",async()=>{
    const file=fakeFile("lista.csv","hello"),digest=await digestSupplierOriginal(file);
    const object_path=`${company}/${supplier}/${digest.sha256}`;
    state.rpc.mockResolvedValueOnce({original_id:original,object_path,uploaded:false}).mockResolvedValueOnce({original_id:original,object_path,uploaded:true});
    state.upload.mockRejectedValue(new Error("transport failed"));
    state.download.mockResolvedValue({data:file,error:null});
    expect(await uploadReviewedSupplierOriginal(company,supplier,file,digest)).toBe(original);
    expect(state.upload).toHaveBeenCalledOnce();expect(state.download).toHaveBeenCalledOnce();
  });
  it("rejects an existing object that does not match the reviewed bytes",async()=>{
    const file=fakeFile("lista.csv","hello"),digest=await digestSupplierOriginal(file);
    const object_path=`${company}/${supplier}/${digest.sha256}`;
    state.rpc.mockResolvedValue({original_id:original,object_path,uploaded:true});
    state.download.mockResolvedValue({data:fakeFile("lista.csv","other"),error:null});
    await expect(uploadReviewedSupplierOriginal(company,supplier,file,digest)).rejects.toThrow("no coincide");
    expect(state.upload).not.toHaveBeenCalled();
  });
});
