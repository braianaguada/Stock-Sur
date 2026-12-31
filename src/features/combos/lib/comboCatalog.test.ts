import { describe, expect, it } from "vitest";
import { parseComboCatalog } from "./comboCatalog";
const header = { id: "kit", company_id: "a", name: "Kit", description: "Histórica", is_active: true, created_at: "", updated_at: "2026-12-30", created_by: null };
const line = (id: number) => ({ id: "line-"+id, combo_id: "kit", item_id: "item-"+id, quantity: 1, line_order: id, notes: null, created_at: "" });
describe("parseComboCatalog", () => {
  it("accepts a complete snapshot beyond the PostgREST cap", () => {
    const lines = Array.from({ length: 1001 }, (_, i) => line(i));
    expect(parseComboCatalog({ combos:[header], lines, comboCount:1, lineCount:1001 }, "a").lines).toHaveLength(1001);
  });
  it("rejects incomplete or duplicate lines and wrong tenants", () => {
    expect(() => parseComboCatalog({ combos:[header], lines:[line(1)], comboCount:1, lineCount:2 }, "a")).toThrow();
    expect(() => parseComboCatalog({ combos:[header], lines:[line(1),line(1)], comboCount:1, lineCount:2 }, "a")).toThrow();
    expect(() => parseComboCatalog({ combos:[header], lines:[line(1)], comboCount:1, lineCount:1 }, "b")).toThrow();
    expect(() => parseComboCatalog({ combos:[header], lines:[{...line(1),combo_id:"other"}], comboCount:1,lineCount:1 }, "a")).toThrow();
  });
});
