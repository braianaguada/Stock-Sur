import {describe,it,expect} from "vitest";
import {comparisonSessionScope,clearOtherComparisonSessions} from "./comparison-session";
describe("comparison draft scope",()=>{it("clears old identities and companies without clearing unrelated cart data",()=>{
  sessionStorage.clear();
  const a=comparisonSessionScope("actor-a","co1"),b=comparisonSessionScope("actor-b","co1"),c=comparisonSessionScope("actor-a","co2");
  for(const key of [a,b,c])sessionStorage.setItem(key+":versions","[]");
  sessionStorage.setItem("stock-sur-supplier-cart:demo","cart");
  clearOtherComparisonSessions(sessionStorage,a);
  expect(sessionStorage.getItem(a+":versions")).toBe("[]");expect(sessionStorage.getItem(b+":versions")).toBeNull();expect(sessionStorage.getItem(c+":versions")).toBeNull();expect(sessionStorage.getItem("stock-sur-supplier-cart:demo")).toBe("cart");
  clearOtherComparisonSessions(sessionStorage);
  expect(sessionStorage.getItem(a+":versions")).toBeNull();
});});