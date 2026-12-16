import { describe, expect, it } from "vitest";
import { buildPrintVat } from "./print-vat";

describe("IVA de impresión", () => {
  it("desglosa importes finales sin volver a agregar IVA", () => {
    const vat = buildPrintVat([84700, 36300], { subtotal: 100000, tax_total: 21000, total: 121000 }, 21, "gross");
    expect(vat?.rows).toEqual([{ net: 70000, vat: 14700, gross: 84700 }, { net: 30000, vat: 6300, gross: 36300 }]);
  });
  it("concilia diferencias de centavos sin modificar los totales por línea ni el final", () => {
    const vat = buildPrintVat([0.03, 0.03], { subtotal: 0.05, tax_total: 0.01, total: 0.06 }, 21, "gross");
    expect(vat?.adjustment).toEqual({ net: 0.01, vat: -0.01, gross: 0 });
    expect(vat?.rows.map((row) => row.gross)).toEqual([0.03, 0.03]);
  });
  it("usa la alícuota guardada para servicios y explicita el redondeo global", () => {
    const vat = buildPrintVat([0.04, 0.04], { subtotal: 0.08, tax_total: 0.01, total: 0.09 }, 10.5, "net");
    expect(vat?.adjustment).toEqual({ net: 0, vat: 0.01, gross: 0.01 });
  });
  it("no inventa desgloses con importes faltantes, desfasados o históricos incompatibles", () => {
    expect(buildPrintVat([121], { subtotal: null, tax_total: 21, total: 121 }, 21, "gross")).toBeNull();
    expect(buildPrintVat([100], { subtotal: 100, tax_total: 21, total: 121 }, 21, "gross")).toBeNull();
    expect(buildPrintVat([121], { subtotal: 101, tax_total: 20, total: 121 }, 21, "gross")).toBeNull();
  });
});
