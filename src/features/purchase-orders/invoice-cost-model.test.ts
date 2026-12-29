import {describe,it,expect} from "vitest";
import {allocateMoney,positiveMoney,roundArs} from "./invoice-cost-model";
describe("allocation of documented purchase charges",()=>{
 it("uses exact cents with stable largest remainder",()=>{expect(allocateMoney(10,[1,1,1])).toEqual([3.34,3.33,3.33]);expect(allocateMoney(10000,[500000,480000])).toEqual([5102.04,4897.96]);});
 it("does not invent weights or negative amounts",()=>{expect(()=>allocateMoney(10,[0,0])).toThrow();expect(allocateMoney(0,[0,0])).toEqual([0,0]);expect(positiveMoney("")).toBe(false);expect(positiveMoney("0")).toBe(true);expect(positiveMoney("1.001")).toBe(false);});
 it("rounds currency conversion once",()=>{expect(roundArs(10.33,1050.51)).toBe(10851.77);});
});
