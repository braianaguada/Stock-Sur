import { describe, expect, it } from "vitest";
import { buildImportPreviewRows, validateImportMapping, validateImportRows } from "./utils";
const mapping = { description: "nombre", price: "precio", supplier_code: "codigo" };
describe("import review", () => {
  it("separates malformed, missing and negative prices from valid numeric rows", () => {
    const result = validateImportRows([
      { nombre: "Filtro", precio: "$ 1.250,50", codigo: "A" },
      { nombre: "Sin cargo", precio: "0", codigo: "B" },
      { nombre: "", precio: "400" },
      { nombre: "Incorrecto", precio: "ABC" },
      { nombre: "Vacío", precio: "" },
      { nombre: "Negativo", precio: "-10" },
      { nombre: "Texto", precio: "20abc" },
      { nombre: "", precio: "" }
    ], mapping);
    expect(result.valid.map(row => row.price)).toEqual([1250.5, 0]);
    expect(result.issues.map(row => row.row)).toEqual([4, 5, 6, 7, 8]);
    expect(result.empty).toBe(1);
  });
  it("preview and submit use the same row validation", () => {
    const rows = [{ nombre: "", precio: "12" }, { nombre: "Caño", precio: "12" }];
    expect(buildImportPreviewRows(rows, mapping)).toEqual(validateImportRows(rows, mapping).valid);
  });
  it("rejects missing mappings and repeated columns", () => {
    expect(validateImportMapping(["nombre", "precio", "codigo"], mapping)).toBe(true);
    expect(validateImportMapping(["nombre", "precio"], { ...mapping, supplier_code: "__none__" })).toBe(true);
    expect(validateImportMapping(["nombre", "precio"], { ...mapping, supplier_code: "precio" })).toBe(false);
    expect(validateImportMapping(["nombre", "precio"], mapping)).toBe(false);
  });
});
