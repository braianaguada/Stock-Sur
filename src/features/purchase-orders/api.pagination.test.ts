import { describe, expect, it, vi } from "vitest";
import { fetchSupplierPurchaseOrders } from "./api";
const mocks = vi.hoisted(() => {
  const rows = Array.from({length:1001}, (_, i) => ({id:String(i)}));
  const range = vi.fn(async (from: number, to: number) => ({data: rows.slice(from,to+1), error:null}));
  const q = { eq:vi.fn(),select:vi.fn(),order:vi.fn(),range };
  q.eq.mockReturnValue(q); q.select.mockReturnValue(q); q.order.mockReturnValue(q);
  return {q,range};
});
vi.mock("@/integrations/supabase/client", () => ({supabase:{from:()=>mocks.q}}));
describe("purchase order list pagination",()=>{
  it("reads beyond the implicit 1000-row cap, with stable company and supplier scope on every request", async()=>{
    expect(await fetchSupplierPurchaseOrders("company-fixture","supplier-fixture")).toHaveLength(1001);
    expect(mocks.range.mock.calls).toEqual([[0,999],[1000,1999]]);
    expect(mocks.q.eq.mock.calls).toEqual([["company_id","company-fixture"],["supplier_id","supplier-fixture"],["company_id","company-fixture"],["supplier_id","supplier-fixture"]]);
    expect(mocks.q.order.mock.calls).toEqual([["created_at",{ascending:false}],["id",{ascending:false}],["created_at",{ascending:false}],["id",{ascending:false}]]);
  });
});
