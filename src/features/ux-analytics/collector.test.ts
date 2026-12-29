import { afterEach, describe, expect, it, vi } from "vitest";
import { matchesControl, uxNavigationControl, uxRoute, type UxEvent } from "./catalog";
import { beginUxMutation, clickEvent, coarseCell, finishUxMutation, installMutationScope, viewportClass } from "./collector";
import { isUxAnalyticsBuildEnabled } from "./gate";
import { summarizeUxRows } from "./summary";

afterEach(() => { document.body.innerHTML = ""; });
describe("closed privacy catalog", () => {
  it("makes the panel available by default only on the exact staging endpoint", () => {
    expect(isUxAnalyticsBuildEnabled("true", "https://tihjnbfdjnjobxxecuaz.supabase.co")).toBe(true);
    expect(isUxAnalyticsBuildEnabled(undefined, "https://tihjnbfdjnjobxxecuaz.supabase.co")).toBe(true);
    expect(isUxAnalyticsBuildEnabled("", "https://tihjnbfdjnjobxxecuaz.supabase.co")).toBe(true);
    expect(isUxAnalyticsBuildEnabled("invalid", "https://tihjnbfdjnjobxxecuaz.supabase.co")).toBe(false);
    expect(isUxAnalyticsBuildEnabled(undefined, "https://xnikjfmgkhxfzhpgwdyl.supabase.co")).toBe(false);
    expect(isUxAnalyticsBuildEnabled("false", "https://tihjnbfdjnjobxxecuaz.supabase.co")).toBe(false);
    for (const url of ["https://xnikjfmgkhxfzhpgwdyl.supabase.co", "https://tihjnbfdjnjobxxecuaz.supabase.co.evil.invalid", "https://tihjnbfdjnjobxxecuaz.supabase.co/path", "https://tihjnbfdjnjobxxecuaz.supabase.co?query=private"]) {
      expect(isUxAnalyticsBuildEnabled("true", url)).toBe(false);
    }
  });
  it("never forwards URLs or arbitrary controls", () => {
    for (const value of ["/items?client=private", "/public/document/secret", "/documents/id", "constructor", "/auth", "/print/billing/x"]) {
      expect(uxRoute(value)).toBeNull();
      expect(uxNavigationControl(value)).toBeUndefined();
    }
    expect(uxRoute("/items")).toBe("items");
    expect(matchesControl("items", "items.save")).toBe(true);
    expect(matchesControl("cash", "items.save")).toBe(false);
    expect(matchesControl("items", "nav.owner-123")).toBe(false);
  });
  it("records only the normalized zone of a tagged button; never text, ID, form value or coordinates", () => {
    const button = document.createElement("button");
    button.id = "client-private";
    button.textContent = "PII and price";
    button.setAttribute("data-ux-control", "items.save");
    const inner = document.createElement("span");
    button.append(inner);
    document.body.append(button);
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({left: 50,top: 50,width: 100,height: 100} as DOMRect);
    expect(clickEvent(inner, "items", 1200, 600)).toEqual({route:"items",control:"items.save",kind:"click",viewport:"wide",cell:6});
    expect(clickEvent(inner, "cash", 1200, 600)).toBeNull();
    button.disabled = true;
    expect(clickEvent(inner, "items", 1200, 600)).toBeNull();
    const input = document.createElement("input");
    input.value = "secret";
    input.setAttribute("data-ux-control", "items.save");
    document.body.append(input);
    expect(clickEvent(input, "items", 1200, 600)).toBeNull();
    expect(clickEvent(document.body, "items", 1200, 600)).toBeNull();
    expect(coarseCell({left:-200,top:0,width:20,height:20},390,844)).toBeNull();
    expect(viewportClass(390)).toBe("compact");
  });
  it("doesn't report inactive, foreign, unknown or later outcomes after consent/route withdrawal", () => {
    const record = vi.fn<(event: UxEvent) => void>();
    const m1 = {}, m2 = {}, m3 = {};
    beginUxMutation(m1, "items.save");
    expect(record).not.toHaveBeenCalled();
    const release = installMutationScope({route:"items",viewport:"wide",record});
    beginUxMutation(m1, "cash.expense");
    expect(record).not.toHaveBeenCalled();
    beginUxMutation(m1, "items.save");
    finishUxMutation(m1, true);
    beginUxMutation(m2, "items.save");
    finishUxMutation(m2, false);
    beginUxMutation(m3, "items.save");
    release();
    finishUxMutation(m3, true);
    expect(record.mock.calls.map(([event]) => event.kind)).toEqual(["start","success","start","error","start"]);
    expect(record.mock.calls.every(([event]) => event.cell === -1 && event.control === "items.save")).toBe(true);
  });
  it("aggregates the grid and outcomes without treating unresolved attempts as errors", () => {
    const facts = summarizeUxRows([
      {control:"page", kind:"view", cell:-1,count:12},
      {control:"items.save",kind:"click",cell:5,count:3},
      {control:"items.save",kind:"click",cell:5,count:2},
      {control:"items.save",kind:"start",cell:-1,count:5},
      {control:"items.save",kind:"success",cell:-1,count:2},
    ]);
    expect(facts.views).toBe(12);
    expect(facts.cells[5]).toBe(5);
    expect(facts.clicks).toEqual([["items.save",5]]);
    expect(facts.outcomes).toEqual([["items.save",{start:5,success:2,error:0}]]);
  });
});
