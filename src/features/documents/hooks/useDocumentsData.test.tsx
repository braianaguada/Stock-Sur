import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDocumentsData } from "./useDocumentsData";
import { useDocumentDraftLoader } from "./useDocumentDraftLoader";
import { queryKeys } from "@/lib/query-keys";

type Query = { queryKey: readonly unknown[]; enabled: boolean; queryFn: () => Promise<unknown> };
const state = vi.hoisted(() => ({
  queries: [] as Query[],
  results: new Map<string, { data?: unknown; error?: unknown; isPending?: boolean; refetch?: ReturnType<typeof vi.fn> }>(),
  rpc: vi.fn(),
  filters: [] as [string, unknown][],
  orders: [] as [string, string][],
  ranges: [] as [string, number, number][],
  basePages: new Map<number, unknown[]>(),
  pages: new Map<number, unknown[]>(),
  pageError: null as unknown,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: Query) => {
    state.queries.push(options);
    return state.results.get(JSON.stringify(options.queryKey)) ?? {};
  },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: state.rpc,
    from: (table: string) => {
      const builder = {
        select: () => builder,
        eq: (field: string, value: unknown) => { state.filters.push([field, value]); return builder; },
        order: (column: string) => { state.orders.push([table,column]); return builder; },
        range: async (from: number, to: number) => {
          state.ranges.push([table,from,to]);
          if (table === "price_list_items" && state.orders.some(([t,column])=>t===table && column==="id")) return {data:null,error:new Error("42703: column price_list_items.id does not exist")};
          return {data:(table==="item_pricing_base"?state.basePages:state.pages).get(from)??[],error:state.pageError};
        },
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return builder;
    },
  },
}));
const defaults = {
  currentCompanyId: "company-a", search: "", typeFilter: "ALL", statusFilter: "ALL",
  customerFilter: "ALL", technicianFilter: "ALL", dateFrom: "", dateTo: "",
  selectedDocId: null, selectedPriceListId: "", page: 1, pageSize: 10,
} satisfies Parameters<typeof useDocumentsData>[0];
function renderData(overrides: Partial<Parameters<typeof useDocumentsData>[0]> = {}) {
  return renderHook(() => useDocumentsData({ ...defaults, ...overrides }));
}
function listKey(company = "company-a", page = 1) {
  return queryKeys.documents.list(company, "", "ALL", "ALL", "ALL", "ALL", "", "", page, 10);
}
function query(prefix: string, id?: string) {
  return state.queries.find(q => q.queryKey[0] === prefix && (!id || q.queryKey.includes(id)))!;
}
beforeEach(() => {
  state.queries = []; state.results.clear(); state.filters = []; state.orders = []; state.ranges = []; state.pages.clear(); state.basePages.clear(); state.pageError = null;
  state.rpc.mockReset().mockResolvedValue({ data: { rows: [], total: 0, page: 1 }, error: null });
});
describe("server document pagination", () => {
  it("scopes draft loading outside the current page to the active company", async () => {
    const { result } = renderHook(() => useDocumentDraftLoader({ documentsById: new Map(), currentCompanyId: "company-a" }));
    await expect(result.current("old-draft")).rejects.toThrow("ya no esta disponible");
    expect(state.filters).toEqual([["company_id", "company-a"], ["id", "old-draft"]]);
  });
  it("rejects draft loading without an active company before querying", async () => {
    const { result } = renderHook(() => useDocumentDraftLoader({ documentsById: new Map(), currentCompanyId: null }));
    await expect(result.current("old-draft")).rejects.toThrow("Selecciona una empresa");
    expect(state.filters).toEqual([]);
  });
  it("requests one bounded page with all filters instead of fetching the history", async () => {
    renderData({ search: "  histórico  ", typeFilter: "REMITO", statusFilter: "EMITIDO",
      customerFilter: "customer-a", technicianFilter: "tech-a", dateFrom: "2026-09-01", dateTo: "2026-09-30", page: 4, pageSize: 25 });
    await query("documents", "histórico").queryFn();
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith("list_documents_page", {
      p_company_id: "company-a", p_search: "histórico", p_type: "REMITO", p_status: "EMITIDO",
      p_customer_id: "customer-a", p_technician_id: "tech-a", p_date_from: "2026-09-01", p_date_to: "2026-09-30",
      p_page: 4, p_page_size: 25,
    });
  });
  it("uses the full server count and last-page clamp without slicing the page again", () => {
    state.results.set(JSON.stringify(listKey("company-a", 999)), { data: { rows: [{ id: "historical" }], total: 1201, page: 121 } });
    const { result } = renderData({ page: 999 });
    expect(result.current.documents).toEqual([{ id: "historical" }]);
    expect(result.current.documentsPagination).toEqual({ page: 121, totalPages: 121, totalItems: 1201, rangeStart: 1201, rangeEnd: 1201 });
  });
  it("isolates pages and companies and never retains another company's history", () => {
    state.results.set(JSON.stringify(listKey()), { data: { rows: [{ id: "private" }], total: 1, page: 1 } });
    expect(renderData().result.current.documents).toHaveLength(1);
    expect(renderData({ currentCompanyId: "company-b" }).result.current.documents).toEqual([]);
    expect(renderData({ page: 2 }).result.current.documents).toEqual([]);
    state.queries = []; renderData({ currentCompanyId: null });
    expect(state.queries.every(q => !q.enabled)).toBe(true);
  });
  it("propagates line loading and failures independently from history", () => {
    const linesError = new Error("503 lines"); const refetchLines = vi.fn(); const refetchHeader = vi.fn();
    state.results.set(JSON.stringify(queryKeys.documents.detail("company-a", "selected")), { data: { id: "selected" }, refetch: refetchHeader });
    state.results.set(JSON.stringify(queryKeys.documents.lines("company-a", "selected")), { isPending: true, refetch: refetchLines });
    expect(renderData({ selectedDocId: "selected" }).result.current.detailLoading).toBe(true);
    state.results.set(JSON.stringify(queryKeys.documents.lines("company-a", "selected")), { error: linesError, refetch: refetchLines });
    const { result } = renderData({ selectedDocId: "selected" });
    expect(result.current.detailError).toBe(linesError);
    expect(result.current.historyError).toBeUndefined();
    void result.current.refetchDetail();
    expect(refetchLines).toHaveBeenCalledOnce(); expect(refetchHeader).toHaveBeenCalledOnce();
  });
  it("propagates request failures instead of showing a partial history", async () => {
    const error = new Error("Connection interrupted");
    state.rpc.mockResolvedValue({ data: null, error });
    state.results.set(JSON.stringify(listKey()), { error });
    const { result } = renderData();
    await expect(query("documents", "ALL").queryFn()).rejects.toBe(error);
    expect(result.current.documentsError).toBe(error);
  });
  it("loads stock, items and pricing only when the document editor opens", () => {
    renderData();
    for (const prefix of ["documents-items", "documents-item-aliases", "documents-item-stock", "documents-price-lists", "product-combos"]) {
      expect(query(prefix).enabled).toBe(false);
    }
    state.queries = []; renderData({ editorOpen: true });
    for (const prefix of ["documents-items", "documents-item-aliases", "documents-item-stock", "documents-price-lists", "product-combos"]) {
      expect(query(prefix).enabled).toBe(true);
    }
  });
  it("fetches complete server stock aggregates instead of raw history", async () => {
    state.rpc.mockResolvedValueOnce({ data: [{ item_id: "i", total: -2.5 }, { item_id: "j", total: 0 }], error: null });
    renderData({ editorOpen: true });
    expect(await query("documents-item-stock").queryFn()).toEqual(new Map([["i", -2.5], ["j", 0]]));
    expect(state.rpc).toHaveBeenCalledWith("get_stock_overview", { p_company_id: "company-a" });
  });
  it("checks cash only for visible and independently selected documents, deduplicated", async () => {
    state.results.set(JSON.stringify(listKey()), { data: { rows: [{ id: "b" }, { id: "a" }], total: 3000, page: 1 } });
    renderData({ selectedDocId: "a" });
    await state.queries.find(q => q.queryKey.includes("cash-usage"))!.queryFn();
    expect(state.rpc).toHaveBeenCalledWith("documents_page_cash_usage", { p_company_id: "company-a", p_document_ids: ["a", "b"] });
    state.queries = []; renderData({ selectedDocId: "outside-page" });
    await state.queries.find(q => q.queryKey.includes("cash-usage"))!.queryFn();
    expect(state.rpc).toHaveBeenLastCalledWith("documents_page_cash_usage", { p_company_id: "company-a", p_document_ids: ["a", "b", "outside-page"] });
  });
  it("fetches an old source document independently with a company filter", async () => {
    state.results.set(JSON.stringify(queryKeys.documents.detail("company-a", "selected")), {
      data: { id: "selected", source_document_id: "old-source" },
    });
    renderData({ selectedDocId: "selected" });
    const source = state.queries.find(q => q.queryKey.includes("old-source"))!;
    expect(source.enabled).toBe(true);
    await source.queryFn();
    expect(state.filters).toEqual([["company_id", "company-a"], ["id", "old-source"]]);
  });
  it("reads all list articles using the real composite key, and propagates database failures", async () => {
    const company="company-a",list="list-1";
    const first=Array.from({length:1000},(_,index)=>({item_id:String(index),calculated_price:121,base_cost:100}));
    const tail=[{item_id:"1000",calculated_price:242,base_cost:200}];
    state.pages.set(0,first);state.pages.set(1000,tail);
    state.basePages.set(0,first.map(row=>({item_id:row.item_id,base_cost:100,cost_known:true})));state.basePages.set(1000,[{item_id:"1000",base_cost:200,cost_known:false}]);
    renderData({editorOpen:true,selectedPriceListId:list});
    const dataQuery=state.queries.find(q=>JSON.stringify(q.queryKey)===JSON.stringify(queryKeys.documents.priceListItems(company,list)))!;
    const rows=await dataQuery.queryFn() as Array<{item_id:string;base_cost:number|null;needs_recalculation:boolean}>;
    expect(rows).toHaveLength(1001);
    expect(rows[0]).toMatchObject({...first[0],needs_recalculation:false});
    expect(rows[1000]).toMatchObject({...tail[0],base_cost:null,needs_recalculation:false});
    expect(state.orders.filter(([t])=>t==="price_list_items")).toEqual([["price_list_items","item_id"],["price_list_items","item_id"]]);
    expect(state.orders.filter(([t])=>t==="item_pricing_base")).toEqual([["item_pricing_base","item_id"],["item_pricing_base","item_id"]]);
    expect(state.ranges).toEqual(expect.arrayContaining([["price_list_items",0,999],["price_list_items",1000,1999],["item_pricing_base",0,999],["item_pricing_base",1000,1999]]));
    expect(state.filters.filter(([field])=>field==="company_id")).toEqual(Array(4).fill(["company_id",company]));
    expect(state.filters.filter(([field])=>field==="price_list_id")).toEqual(Array(2).fill(["price_list_id",list]));
    const error=new Error("503 real list failure");state.pageError=error;
    await expect(dataQuery.queryFn()).rejects.toBe(error);
  });
  it("exposes final rounded or particular price and leaves missing/pending/unknown values distinct",()=>{
    const company="company-a",list="list-1";
    state.results.set(JSON.stringify(queryKeys.documents.items(company)),{data:[
      {id:"formula",sku:"1",name:"Manguera",unit:"m",characteristics_v2:null},
      {id:"pending",sku:"2",name:"Pendiente",unit:"un",characteristics_v2:null},
      {id:"override",sku:"3",name:"Particular",unit:"un",characteristics_v2:null},
      {id:"absent",sku:"4",name:"Sin lista",unit:"m",characteristics_v2:null}
    ]});
    state.results.set(JSON.stringify(queryKeys.documents.priceLists(company)),{data:[{id:list,name:"Consumidor final"}]});
    state.results.set(JSON.stringify(queryKeys.documents.priceListItems(company,list)),{data:[
      {item_id:"formula",calculated_price:2475.66,base_cost:1200,manual_price_enabled:false,needs_recalculation:false},
      {item_id:"pending",calculated_price:1000,base_cost:100,manual_price_enabled:false,needs_recalculation:true},
      {item_id:"override",calculated_price:2475.66,base_cost:1200,final_price_override:2499,manual_price_enabled:true,needs_recalculation:true}
    ]});
    state.results.set(JSON.stringify(queryKeys.documents.itemStock(company)),{data:new Map([["formula",4.5],["pending",0]])});
    const {result}=renderData({currentCompanyId:company,editorOpen:true,selectedPriceListId:list,rounding:{enabled:true,increment:100}});
    expect(result.current.availableItems).toEqual(expect.arrayContaining([
      expect.objectContaining({id:"formula",effective_price:2500,price_state:"ready",price_source:"Fórmula",available_stock:4.5}),
      expect.objectContaining({id:"pending",effective_price:null,price_state:"pending",available_stock:0}),
      expect.objectContaining({id:"override",effective_price:2499,price_state:"ready",price_source:"Particular",available_stock:undefined}),
      expect.objectContaining({id:"absent",effective_price:null,price_state:"missing",available_stock:undefined})
    ]));
    state.results.set(JSON.stringify(queryKeys.documents.priceListItems(company,list)),{error:new Error("Sin lista")});
    expect(renderData({currentCompanyId:company,editorOpen:true,selectedPriceListId:list}).result.current.availableItems.every(item=>item.price_state==="unknown" && item.effective_price===null)).toBe(true);
  });

});
