import { describe, expect, it } from "vitest";
import { buildItemDisplayMeta, buildItemDisplayName } from "@/lib/item-display";

describe("item display helpers", () => {
  it("includes brand, model and attributes in the name", () => {
    expect(
      buildItemDisplayName({
        name: "Válvula",
        brand: "Ramos",
        model: "X200",
        attributes: "1/2 inox",
      }),
    ).toBe("Válvula - Ramos | X200 | 1/2 inox");
  });

  it("includes sku plus details in metadata", () => {
    expect(
      buildItemDisplayMeta({
        name: "Válvula",
        sku: "VAL-01",
        brand: "Ramos",
        model: "X200",
        attributes: "1/2 inox",
      }),
    ).toBe("VAL-01 | Ramos | X200 | 1/2 inox");
  });
  it("omits placeholder values and exact duplicate commercial details", () => {
    expect(buildItemDisplayName({ name: "Válvula", brand: "VÁLVULA", model: "X200", attributes: "X200 | 2 mm | 2 mm | NaN | null" }))
      .toBe("Válvula - X200 | 2 mm");
  });
  it("uses a safe fallback when the item has no display fields", () => {
    expect(
      buildItemDisplayName({
        name: undefined,
        brand: undefined,
        model: undefined,
        attributes: undefined,
      }),
    ).toBe("Item sin nombre");
    expect(
      buildItemDisplayMeta({
        name: undefined,
        sku: undefined,
        brand: undefined,
        model: undefined,
        attributes: undefined,
      }),
    ).toBe("");
  });
});
