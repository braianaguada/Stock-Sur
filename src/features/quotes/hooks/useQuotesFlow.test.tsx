import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useQuotesFlow } from "./useQuotesFlow";

const fixture = vi.hoisted(() => {
  const quotes = Array.from({length:1001}, (_, index) => ({id:`q${index}`, quote_number:index+1, customer_name:index===1000?"Ángel del Sur":"Otro cliente", company_id:"a", status:"DRAFT", total:10, notes:null, created_at:"2026-12-28T00:00:00Z"}));
  const range = vi.fn(async (table: string, from: number, to: number) => ({data:table==="quotes"?quotes.slice(from,to+1):[],error:null}));
  const from = vi.fn((table: string) => {const q = {select:vi.fn(),eq:vi.fn(),order:vi.fn(),range:(first:number,last:number)=>range(table,first,last)};q.select.mockReturnValue(q);q.eq.mockReturnValue(q);q.order.mockReturnValue(q);return q});
  return {from,range,remove:vi.fn(async () => ({ mode:"hard" })),quotes};
});
vi.mock("@/integrations/supabase/client", () => ({supabase:{from:fixture.from}}));
vi.mock("@/lib/deleteStrategy", () => ({deleteByStrategy:fixture.remove}));

describe("legacy quote flow", () => {
  it("finds a record beyond the original cap without a network query for each search and exposes no historical mutations", async () => {
    const client = new QueryClient({ defaultOptions:{queries:{retry:false}} });
    const toast = vi.fn();
    const {result} = renderHook(() => useQuotesFlow({appName:"Stock Sur",currentCompanyId:"a",toast}),{wrapper:({children}:{children:ReactNode}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>});
    await waitFor(() => expect(result.current.quotes).toHaveLength(1001));
    act(() => result.current.setSearch("angel"));
    await waitFor(() => expect(result.current.quotes.map(x => x.id)).toEqual(["q1000"]));
    expect(fixture.range.mock.calls.filter(call => call[0] === "quotes")).toHaveLength(2);
    expect(result.current).not.toHaveProperty("saveMutation");
    expect(result.current).not.toHaveProperty("deleteMutation");
    expect(fixture.remove).not.toHaveBeenCalled();
    expect(fixture.from).not.toHaveBeenCalledWith("quote_lines");
  });
});