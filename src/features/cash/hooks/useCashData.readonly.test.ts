import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCashClosureForDate } from "./useCashData";
const mocks = vi.hoisted(() => ({ row: null as null | {status:string; id:string}, rpc: vi.fn(), eq: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const query = { select: () => query, eq: (key:string, value:string) => { mocks.eq(key,value); return query; },
        maybeSingle: async () => ({data:mocks.row,error:null}) };
      return query;
    },
    rpc: mocks.rpc,
  }
}));
describe("Cash consultation closure loading",()=>{
  beforeEach(()=>{mocks.row=null; mocks.rpc.mockReset(); mocks.eq.mockClear();});
  it("reads existing closure or null without creating anything in consultation",async()=>{
    expect(await loadCashClosureForDate("company-a","2026-05-15",true)).toBeNull();
    mocks.row={id:"closed-1",status:"CERRADO"};
    expect(await loadCashClosureForDate("company-a","2026-05-15",true)).toEqual(mocks.row);
    mocks.row={id:"open-1",status:"ABIERTO"};
    expect(await loadCashClosureForDate("company-a","2026-05-15",true)).toEqual(mocks.row);
    expect(mocks.eq).toHaveBeenCalledWith("company_id","company-a");
    expect(mocks.eq).toHaveBeenCalledWith("business_date","2026-05-15");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("preserves the ordinary operational refresh behavior",async()=>{
    mocks.rpc.mockResolvedValue({data:{id:"open-1",status:"ABIERTO"},error:null});
    await loadCashClosureForDate("company-a","2026-05-15",false);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("get_or_create_cash_closure",{p_business_date:"2026-05-15",p_company_id:"company-a"});
  });
});
