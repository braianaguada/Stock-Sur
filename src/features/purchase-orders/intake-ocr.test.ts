import { describe,expect,it } from "vitest";
import { parseReceiptArithmetic,purchaseEvidenceMime } from "./intake-ocr";
describe("receipt OCR proposals",()=>{
 it("accepts a coherent visible row but not totals or ambiguous amounts",()=>{
  expect(parseReceiptArithmetic("M001 Manguera cristal  5  1.200,00  6.000,00")).toMatchObject({quantity:5,unitCost:1200,total:6000,supplierCode:"M001"});
  expect(parseReceiptArithmetic("TOTAL GENERAL 5 1.200,00 6.000,00")).toBeNull();
  expect(parseReceiptArithmetic("M001 Manguera 5 1200 1234")).toBeNull();
  expect(parseReceiptArithmetic("Remito 0001 00123")).toBeNull();
 });
 it("rejects unsupported files",()=>expect(()=>purchaseEvidenceMime(new File(["x"],"script.exe",{type:"application/octet-stream"}))).toThrow());
});
