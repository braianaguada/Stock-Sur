import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildLiveOpenClosure, loadCashClosureForDate, openCashClosureForDate } from "./useCashData";
import type { CashAdjustmentRow, CashClosureRow, CashExpenseRow, CashSaleRow } from "../types";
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
describe("Cash closure reads and explicit opening",()=>{
  beforeEach(()=>{mocks.row=null; mocks.rpc.mockReset(); mocks.eq.mockClear();});
  it("reads absence, active and closed snapshots without any RPC, repeatedly",async()=>{
    expect(await loadCashClosureForDate("company-a","2026-05-15")).toBeNull();
    mocks.row={id:"closed-1",status:"CERRADO"};
    expect(await loadCashClosureForDate("company-a","2026-05-15")).toEqual(mocks.row);
    mocks.row={id:"open-1",status:"ABIERTO"};
    expect(await loadCashClosureForDate("company-a","2026-05-15")).toEqual(mocks.row);
    expect(await loadCashClosureForDate("company-a","2026-05-15")).toEqual(mocks.row);
    expect(mocks.eq).toHaveBeenCalledWith("company_id","company-a");
    expect(mocks.eq).toHaveBeenCalledWith("business_date","2026-05-15");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("opens explicitly and validates response scope; a later reload only reads",async()=>{
    const row={id:"open-1",status:"ABIERTO",company_id:"company-a",business_date:"2026-05-15"};
    mocks.rpc.mockResolvedValueOnce({data:row,error:null}).mockResolvedValueOnce({data:{...row,company_id:"wrong"},error:null});
    expect(await openCashClosureForDate("company-a","2026-05-15")).toEqual(row);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("open_cash_closure",{p_business_date:"2026-05-15",p_company_id:"company-a"});
    mocks.row=row;
    await loadCashClosureForDate("company-a","2026-05-15");
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    await expect(openCashClosureForDate("company-a","2026-05-15")).rejects.toThrow(/confirmar la apertura/);
  });
  it("reflects actual open operations and does not recalculate closed history",()=>{
    const original={id:"x",status:"ABIERTO",expected_sales_total:0,counted_cash_total:120,counted_point_total:null,counted_transfer_total:null} as CashClosureRow;
    const sales=[{status:"REGISTRADA",payment_method:"EFECTIVO_REMITO",amount_total:120},{status:"REGISTRADA",payment_method:"POINT",amount_total:40},{status:"ANULADA",payment_method:"EFECTIVO_REMITO",amount_total:100}] as CashSaleRow[];
    const expenses=[{expense_kind:"CAJA",amount_total:20,cancelled_at:null}] as CashExpenseRow[];
    const adjustments=[{payment_method:"SERVICIOS_REMITO",signed_amount:-10,cancelled_at:null}] as CashAdjustmentRow[];
    expect(buildLiveOpenClosure(original,sales,expenses,adjustments)).toMatchObject({id:"x",expected_sales_total:150,expected_cash_to_render:100,cash_difference:20,expected_point_sales_total:40,expected_services_remito_total:-10});
    expect(original.expected_sales_total).toBe(0);
    const closed={...original,status:"CERRADO" as const,expected_sales_total:75};
    expect(buildLiveOpenClosure(closed,sales,expenses,adjustments)).toBe(closed);
    expect(buildLiveOpenClosure(null,sales,expenses,adjustments)).toBeNull();
  });
});
