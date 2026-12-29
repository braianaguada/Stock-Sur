import { describe, expect, it, beforeEach } from "vitest";
import { cartSessionKey, clearOtherCartSessions, EMPTY_CART, readCartSession, writeCartSession } from "./cart-session";
import type { CartEntry } from "./cart";
const entry:CartEntry={id:"a",versionId:"v",supplierId:"s",supplierName:"Demo",listName:"Lista",description:"Caño",normalizedDescription:null,supplierCode:null,matchedItemId:null,cost:121,currency:"ARS",taxTreatment:"INCLUDED",quantity:2};
describe("Carrito de sesión (identidad y empresa)",()=>{
 beforeEach(()=>sessionStorage.clear());
 it("recupera datos y protección contra duplicación después de F5",()=>{
  const key=cartSessionKey("actor:user","a");
  expect(writeCartSession(sessionStorage,key,{entries:[entry],blockedSupplierIds:["s"]})).toBe(true);
  expect(readCartSession(sessionStorage,key)).toEqual({entries:[entry],blockedSupplierIds:["s"]});
 });
 it("descarta otro tenant/identidad y limpia al cerrar sesión",()=>{
  const a=cartSessionKey("actor:user","a"),b=cartSessionKey("actor:user","b");
  writeCartSession(sessionStorage,a,{entries:[entry],blockedSupplierIds:["s"]});
  expect(readCartSession(sessionStorage,b)).toEqual(EMPTY_CART);
  clearOtherCartSessions(sessionStorage,b);
  expect(sessionStorage.getItem(a)).toBeNull();
  writeCartSession(sessionStorage,b,{entries:[entry],blockedSupplierIds:[]});clearOtherCartSessions(sessionStorage);
  expect(sessionStorage.getItem(b)).toBeNull();
 });
 it("rechaza datos inválidos y conserva bloqueos válidos en un snapshot",()=>{
  const key=cartSessionKey("a","b");
  sessionStorage.setItem(key,JSON.stringify({scope:key,version:1,entries:[{...entry,quantity:0},entry,entry],blockedSupplierIds:[null,"s"]}));
  expect(readCartSession(sessionStorage,key)).toEqual({entries:[entry],blockedSupplierIds:["s"]});
 });
});
