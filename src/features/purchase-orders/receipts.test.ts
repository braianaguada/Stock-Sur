import { beforeEach, describe, expect, it, vi } from "vitest";
import { displayStatus, remaining, validateReceiptLine, persistPendingReceipt, readPendingReceipt, receiptStorageKey, type ReceiptInput, type ReceiptLineInput } from "./receipts";
import type { SupplierPurchaseOrder, SupplierPurchaseOrderLine } from "./types";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const id = (n:number) => `00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const line = { id: id(1), quantity: 10, received_quantity: 4, currency: "USD" } as SupplierPurchaseOrderLine;
const receipt: ReceiptLineInput = { order_line_id: id(1), item_id:id(2), sku:"SKU-1", stock_unit:"m", quantity:2, conversion_factor:1.5, currency:"USD", net_cost_per_order_unit:10, exchange_rate:1200 };
const request: ReceiptInput = { companyId:id(3), orderId:id(4), requestId:id(5), reference:"R-1", lines:[receipt] };
describe("purchase receipt domain", () => {
  beforeEach(()=>sessionStorage.clear());
  it("keeps historical orders unchanged and derives receipt state only for sent orders", () => {
    expect(displayStatus({status:"SENT"} as SupplierPurchaseOrder)).toBe("SENT");
    expect(displayStatus({status:"SENT",receipt_status:"PARTIAL"} as SupplierPurchaseOrder)).toBe("PARTIAL");
    expect(displayStatus({status:"CANCELLED",receipt_status:"NONE"} as SupplierPurchaseOrder)).toBe("CANCELLED");
  });
  it("validates remaining purchase units and converts original net cost to stock quantity and ARS", () => {
    expect(remaining(line)).toBe(6);
    expect(validateReceiptLine(receipt,line)).toEqual({stockQuantity:3,unitCostArs:8000,totalArs:24000});
    expect(()=>validateReceiptLine({...receipt,quantity:7},line)).toThrow(/cantidad pendiente/);
    expect(()=>validateReceiptLine({...receipt,quantity:1,stock_unit:"un"},line)).toThrow(/sin decimales/);
    expect(()=>validateReceiptLine({...receipt,exchange_rate:0},line)).toThrow(/tipo de cambio/);
    expect(()=>validateReceiptLine({...receipt,conversion_factor:0.11111},line)).toThrow(/tres decimales/);
    expect(()=>validateReceiptLine({...receipt,net_cost_per_order_unit:Infinity},line)).toThrow(/costo/);
  });
  it("retains the exact payload on F5 and isolates company, actor, user and order", () => {
    const key=receiptStorageKey(id(3),id(6),id(7),id(4));
    persistPendingReceipt(key,request);
    expect(readPendingReceipt(key,id(3),id(4))).toEqual(request);
    expect(readPendingReceipt(receiptStorageKey(id(3),id(8),id(7),id(4)),id(3),id(4))).toBeNull();
    expect(()=>readPendingReceipt(key,id(9),id(4))).toThrow(/no es válida/);
    sessionStorage.setItem(key,JSON.stringify({...request,lines:[{...receipt,quantity:0}]}));
    expect(()=>readPendingReceipt(key,id(3),id(4))).toThrow(/no son válidos/);
  });
});
