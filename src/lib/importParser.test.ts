import { describe, expect, it } from "vitest";
import { parseImportFile } from "@/lib/importParser";
import { isRowEmpty, normalizeNumberString, parsePrice } from "@/lib/importParserCore";

describe("normalizeNumberString", () => {
  it("normaliza formatos con moneda, espacios y comas", () => {
    expect(normalizeNumberString(" $ 1.234,56 ")).toBe("1234.56");
    expect(normalizeNumberString("ARS\u00A01.234,56")).toBe("1234.56");
    expect(normalizeNumberString("1,234.56")).toBe("1234.56");
    expect(normalizeNumberString("12 345,00")).toBe("12345.00");
  });
});

describe("parsePrice", () => {
  it("parsea precios válidos y devuelve 0 para inválidos", () => {
    expect(parsePrice("$ 2.345,70")).toBeCloseTo(2345.7);
    expect(parsePrice("1,999.90")).toBeCloseTo(1999.9);
    expect(parsePrice("texto")).toBe(0);
    expect(parsePrice(" ")).toBe(0);
  });
});

describe("filas vacías", () => {
  it("detecta filas vacías", () => {
    expect(isRowEmpty({ a: "", b: "   " })).toBe(true);
    expect(isRowEmpty({ a: "SKU-1", b: "" })).toBe(false);
  });

  it("ignora filas vacías en parseo CSV", async () => {
    const file = new File(
      ["sku,description,price\nA1,Producto 1,10\n,,\n  ,  ,   \nA2,Producto 2,20"],
      "lista.csv",
      { type: "text/csv" },
    );

    const parsed = await parseImportFile(file);

    expect(parsed.headers).toEqual(["sku", "description", "price"]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].sku).toBe("A1");
    expect(parsed.rows[1].sku).toBe("A2");
  });
});

describe("review coordinates and visible sheets",()=>{
  it("preserves quoted separators, BOM, blank row coordinate and initial zeros",async()=>{
    const file=new File(['\uFEFFCódigo;Producto;Precio\n001;"Filtro; grande";"1.250,50"\n;;\n002;"Caño, recto";100'], "demo.csv");
    const result=await parseImportFile(file);
    expect(result.rowNumbers).toEqual([2,4]);expect(result.emptyRows).toBe(1);
    expect(result.rows[0]).toEqual({Código:"001",Producto:"Filtro; grande",Precio:"1.250,50"});
  });
  it("supports choosing a visible second sheet; hidden rows and sheets are omitted",async()=>{
    const xlsx=await import("xlsx");const wb=xlsx.utils.book_new();
    const first=xlsx.utils.aoa_to_sheet([["Código","Producto","Precio"],["001","Uno",10]]);
    const second=xlsx.utils.aoa_to_sheet([["Código","Producto","Precio"],["002","Oculta",20],["003","Visible",30]]);
    second["!rows"]=[{}, {hidden:true},{}];
    xlsx.utils.book_append_sheet(wb,first,"Primera");xlsx.utils.book_append_sheet(wb,second,"Elegida");xlsx.utils.book_append_sheet(wb,first,"Oculta");
    wb.Workbook={Sheets:[{name:"Primera",Hidden:0},{name:"Elegida",Hidden:0},{name:"Oculta",Hidden:1}]};
    const result=await parseImportFile(new File([xlsx.write(wb,{type:"array",bookType:"xlsx",cellStyles:true})],"demo.xlsx"),"Elegida");
    expect(result.visibleSheets).toEqual(["Primera","Elegida"]);expect(result.hiddenSheets).toBe(1);expect(result.hiddenRows).toBe(1);
    expect(result.rowNumbers).toEqual([3]);expect(result.rows[0].Código).toBe("003");
  });
});
