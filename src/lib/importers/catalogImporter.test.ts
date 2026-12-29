import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  detectColumnsHeuristic,
  detectOfferCurrency,
  detectPdfColumnsHeuristic,
  extractPdfCatalogCandidates,
  inferTaxTreatment,
  normalizePdfRowsToLines,
  normalizeRowsToLines,
  parseFlexibleNumber,
  parseXlsxToRows,
  listSupplierExcelSheets,
  shouldRetryPdfWithOcr,
} from "@/lib/importers/catalogImporter";

describe("supplier importer heuristics", () => {
  it("finds the real header after a preamble and preserves package and reference price data", async () => {
    const worksheet = XLSX.utils.aoa_to_sheet([
      ["SILVANA FRIGERAR"],
      ["Teléfono 11 5555 5555"],
      ["Precios más IVA"],
      [],
      ["", "PRESENTACION"],
      ["PRODUCTO", "Envase", "Kgs", "$ x Kg", "$ x Envase"],
      ["FREON R134A", "Gfa", 3, 12000, 36000],
      ["FREON R404A", "Tambor", 10.9, 15000, 163500],
      ["PRODUCTO SIN PRECIO", "Gfa", 1, "", ""],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Hoja1");
    const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    const file = {
      name: "frigerar.xlsx",
      arrayBuffer: async () => bytes,
    } as File;

    const parsed = await parseXlsxToRows(file);
    expect(parsed.headers).toEqual(["PRODUCTO", "Envase", "Kgs", "$ x Kg", "$ x Envase"]);

    const detected = detectColumnsHeuristic(parsed.headers, parsed.rows);
    expect(detected).toMatchObject({
      descriptionColumn: "PRODUCTO",
      priceColumn: "$ x Envase",
      presentationColumn: "Envase",
      contentValueColumn: "Kgs",
      referencePriceColumn: "$ x Kg",
    });

    const { lines, diagnostics } = normalizeRowsToLines({
      headers: parsed.headers,
      rows: parsed.rows,
      mapping: detected,
    });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      product_name: "FREON R134A",
      presentation_raw: "Gfa · 3 kg",
      content_value: 3,
      content_unit: "KG",
      cost: 36000,
      reference_unit_price: 12000,
      reference_price_basis: "$ x Kg",
    });
    expect(diagnostics.dropped_invalidPrice).toBe(1);
  });

  it("reads only the chosen visible sheet and excludes hidden rows", async () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([["Producto","Precio USD"],["Válvula",100],["Oculto",1],["Caño",200]]);
    sheet["!rows"] = [{},{},{hidden:true},{}];
    XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([["Producto","Precio"],["Otra",99]]),"Primera");
    XLSX.utils.book_append_sheet(workbook,sheet,"Lista actual");
    const bytes=XLSX.write(workbook,{type:"array",bookType:"xlsx"});
    const file={name:"lista.xlsx",arrayBuffer:async()=>bytes} as File;
    expect(await listSupplierExcelSheets(file)).toEqual(["Primera","Lista actual"]);
    const parsed=await parseXlsxToRows(file,"Lista actual");
    expect(parsed.hiddenRowsSkipped).toBe(1);
    expect(parsed.rows.map(row=>row[0])).toEqual(["Válvula","Caño"]);
    expect(parsed.rowNumbers).toEqual([2,4]);
    const checked=normalizeRowsToLines({headers:parsed.headers,rows:parsed.rows,rowNumbers:parsed.rowNumbers,mapping:detectColumnsHeuristic(parsed.headers,parsed.rows)});
    expect(checked.lines.map(row=>row.row_index)).toEqual([2,4]);
  });

  it("detects description and price columns on common headers", () => {
    const headers = ["Codigo", "Descripcion", "Precio Lista"];
    const rows = [
      ["A1", "Cable HDMI 2m", "1.234,56"],
      ["A2", "Adaptador USB-C", "2450.90"],
      ["A3", "Mouse Inalambrico", "8500"],
    ];

    const detected = detectColumnsHeuristic(headers, rows);
    expect(detected.descriptionColumn).toBe("Descripcion");
    expect(detected.priceColumn).toBe("Precio Lista");
    expect(detected.confidence).toBeGreaterThan(0);
  });

  it("normalizes mixed numeric formats and filters invalid rows", () => {
    const { lines, diagnostics } = normalizeRowsToLines({
      headers: ["col_1", "col_2", "col_3"],
      rows: [
        ["SKU-01", "Producto Uno", "1.234,56"],
        ["SKU-02", "Producto Dos", "1,234.56"],
        ["", "", ""],
        ["SKU-03", "", "1500"],
        ["SKU-06", "Producto Seis", "abc"],
        ["SKU-04", "Producto Cuatro", "0"],
      ],
      mapping: {
        descriptionColumn: "col_2",
        priceColumn: "col_3",
        supplierCodeColumn: "col_1",
        currencyColumn: null,
      },
    });

    expect(lines).toHaveLength(2);
    expect(lines[0].cost).toBeCloseTo(1234.56, 2);
    expect(lines[1].cost).toBeCloseTo(1234.56, 2);
    expect(diagnostics.totalRows).toBe(6);
    expect(diagnostics.keptRows).toBe(2);
    expect(diagnostics.dropped_emptyRow).toBe(1);
    expect(diagnostics.dropped_missingDesc).toBe(1);
    expect(diagnostics.dropped_invalidPrice).toBe(1);
    expect(diagnostics.dropped_priceLE0).toBe(1);
    expect(diagnostics.sampleDropped.length).toBeGreaterThan(0);
  });

  it("extracts product, additional description and presentation from explicit columns", () => {
    const { lines } = normalizeRowsToLines({
      headers: ["SKU", "Producto", "Descripción", "Presentación", "Precio"],
      rows: [["A-1", "Aceite de oliva", "Extra virgen", "Caja 6 x 2 L", "12500"]],
      mapping: {
        descriptionColumn: "Producto",
        priceColumn: "Precio",
        supplierCodeColumn: "SKU",
        currencyColumn: null,
      },
    });

    expect(lines[0]).toMatchObject({
      product_name: "Aceite de oliva",
      additional_description: "Extra virgen",
      presentation_raw: "Caja 6 x 2 L",
      package_quantity: 6,
      content_value: 2,
      content_unit: "L",
      semantic_detection: { source: "EXPLICIT_COLUMN", confidence: 1 },
    });
  });

  it("extracts weight or volume from product text without confusing model numbers", () => {
    const { lines } = normalizeRowsToLines({
      headers: ["Producto", "Precio"],
      rows: [
        ["Leche entera pack 12 x 750 ml", "1500"],
        ["Taladro modelo X12", "25000"],
      ],
      mapping: {
        descriptionColumn: "Producto",
        priceColumn: "Precio",
        supplierCodeColumn: null,
        currencyColumn: null,
      },
    });

    expect(lines[0]).toMatchObject({ package_quantity: 12, content_value: 750, content_unit: "ML" });
    expect(lines[0].semantic_detection?.source).toBe("PRODUCT_TEXT");
    expect(lines[1]).toMatchObject({ package_quantity: null, content_value: null, content_unit: null });
    expect(lines[1].semantic_detection?.source).toBe("NOT_DETECTED");
  });

  it("uses separate quantity, content and unit columns with deterministic precedence", () => {
    const { lines } = normalizeRowsToLines({
      headers: ["Artículo", "Unidades por caja", "Contenido", "Unidad de medida", "Precio"],
      rows: [["Limpiador concentrado 750 ml", "8", "1,5", "litros", "9000"]],
      mapping: {
        descriptionColumn: "Artículo",
        priceColumn: "Precio",
        supplierCodeColumn: null,
        currencyColumn: null,
      },
    });

    expect(lines[0]).toMatchObject({ package_quantity: 8, content_value: 1.5, content_unit: "L" });
    expect(lines[0].semantic_detection?.source).toBe("EXPLICIT_COLUMN");
  });

  it("can use an inequívocal presentation encoded in an active column header", () => {
    const { lines } = normalizeRowsToLines({
      headers: ["Producto", "Botella 500 ml", "Precio"],
      rows: [["Agua mineral", "Sí", "800"]],
      mapping: {
        descriptionColumn: "Producto",
        priceColumn: "Precio",
        supplierCodeColumn: null,
        currencyColumn: null,
      },
    });

    expect(lines[0]).toMatchObject({ content_value: 500, content_unit: "ML" });
    expect(lines[0].semantic_detection?.source).toBe("HEADER_CONTEXT");
  });

  it("combines a numeric cell with its unit-bearing header", () => {
    const { lines } = normalizeRowsToLines({
      headers: ["Producto", "Peso kg", "Precio"],
      rows: [["Harina industrial", "25", "18000"]],
      mapping: {
        descriptionColumn: "Producto",
        priceColumn: "Precio",
        supplierCodeColumn: null,
        currencyColumn: null,
      },
    });

    expect(lines[0]).toMatchObject({ content_value: 25, content_unit: "KG" });
    expect(lines[0].semantic_detection?.source).toBe("HEADER_CONTEXT");
  });

  it("parses flexible numbers", () => {
    expect(parseFlexibleNumber("$ 2.345,50")).toBeCloseTo(2345.5, 2);
    expect(parseFlexibleNumber("USD 1,200.75")).toBeCloseTo(1200.75, 2);
    expect(parseFlexibleNumber("")).toBeNull();
  });

  it("detects PDF columns and rebuilds rows with shifted prices", () => {
    const headers = ["col_1", "col_2", "col_3", "col_4", "col_5"];
    const rows = [
      ["750-9-220", "AC3 9A 1Na 220 Vca", "", "", "$ 13,077.02"],
      ["750-12-220", "AC3 12A 1Na 220 Vca", "", "", "$ 13,850.42"],
      ["MM1D5-45", "Multimedidor monofasico", "", "U$S 30.83", ""],
      ["", "PABLO MOLISE", "", "", "TEL 4504-9474"],
    ];

    const detected = detectPdfColumnsHeuristic(headers, rows);
    expect(detected.descriptionColumn).toBe("col_2");
    expect(detected.codeColumn).toBe("col_1");

    const lines = normalizePdfRowsToLines({
      headers,
      rows,
      mapping: {
        descriptionColumn: detected.descriptionColumn,
        priceColumn: detected.priceColumn,
        codeColumn: detected.codeColumn,
        taxColumn: null,
        preferPriceAtEnd: true,
        filterRowsWithoutPrice: true,
      },
      defaultCurrency: "ARS",
    });

    expect(lines).toHaveLength(3);
    expect(lines[0].supplier_code).toBe("750-9-220");
    expect(lines[0].cost).toBeCloseTo(13077.02, 2);
    expect(lines[2].currency).toBe("USD");
    expect(lines[2].cost).toBeCloseTo(30.83, 2);
  });

  it("filters technical rows and ignores non-product PDF noise", () => {
    const headers = ["col_1", "col_2", "col_3", "col_4"];
    const rows = [
      ["CODIGO", "PULG.", "A cm", "B cm"],
      ["DCR-6", "6", "15", "12"],
      ["SL12WF", "Aplique cerrado blanco 12w Luz blanca fría", "", "U$S 3.60"],
      ["NETO", "", "", ""],
    ];

    const lines = normalizePdfRowsToLines({
      headers,
      rows,
      mapping: {
        descriptionColumn: "col_2",
        priceColumn: "col_4",
        codeColumn: "col_1",
        taxColumn: null,
        preferPriceAtEnd: true,
        filterRowsWithoutPrice: true,
      },
      defaultCurrency: "ARS",
    });

    expect(lines).toHaveLength(1);
    expect(lines[0].supplier_code).toBe("SL12WF");
    expect(lines[0].raw_description).toContain("Aplique cerrado blanco 12w");
  });

  it("detects included, excluded and ambiguous IVA without guessing", () => {
    expect(inferTaxTreatment("Precio final con IVA incluido")).toBe("INCLUDED");
    expect(inferTaxTreatment("Precio neto + más IVA")).toBe("EXCLUDED");
    expect(inferTaxTreatment("Consultar condiciones comerciales")).toBe("UNKNOWN");
    expect(inferTaxTreatment("IVA incluido", "sin IVA")).toBe("UNKNOWN");
  });

  it("applies explicit row IVA before a global PDF legend", () => {
    const lines = normalizePdfRowsToLines({
      headers: ["Producto", "Precio", "IVA"],
      rows: [
        ["Precios con IVA incluido", "", ""],
        ["Cable HDMI", "$ 1.000", ""],
        ["Adaptador", "$ 2.000", "sin IVA"],
      ],
      mapping: {
        descriptionColumn: "Producto",
        priceColumn: "Precio",
        codeColumn: null,
        taxColumn: "IVA",
        preferPriceAtEnd: true,
        filterRowsWithoutPrice: true,
      },
      defaultCurrency: "ARS",
    });

    expect(lines.map((line) => line.tax_treatment)).toEqual(["INCLUDED", "EXCLUDED"]);
  });

  it("retries OCR when text extraction quality is poor even if the PDF has enough text", () => {
    expect(
      shouldRetryPdfWithOcr(
        {
          chars: 2200,
          lines: [
            {
              supplier_code: "A1",
              raw_description: "Cable",
              normalized_description: "cable",
              cost: 1000,
              currency: "ARS",
              row_index: 1,
            },
            {
              supplier_code: "A2",
              raw_description: "Mouse",
              normalized_description: "mouse",
              cost: 2000,
              currency: "ARS",
              row_index: 2,
            },
          ],
          tableRows: [
            ["promo vigente"],
            ["sku"],
            ["precio"],
            ["telefono"],
            ["direccion"],
          ],
        },
        {
          preferPrice: "last",
          defaultCurrency: "ARS",
          maxPages: 30,
          textThresholdChars: 500,
          maxOcrMs: 120000,
        },
      ),
    ).toBe(true);
  });

  it("keeps text mode when extracted rows already look healthy", () => {
    expect(
      shouldRetryPdfWithOcr(
        {
          chars: 3200,
          lines: [
            {
              supplier_code: "A1",
              raw_description: "Cable HDMI 2 metros mallado",
              normalized_description: "cable hdmi 2 metros mallado",
              cost: 1000,
              currency: "ARS",
              row_index: 1,
            },
            {
              supplier_code: "A2",
              raw_description: "Mouse inalambrico recargable",
              normalized_description: "mouse inalambrico recargable",
              cost: 2000,
              currency: "ARS",
              row_index: 2,
            },
            {
              supplier_code: "A3",
              raw_description: "Teclado mecanico compacto",
              normalized_description: "teclado mecanico compacto",
              cost: 3000,
              currency: "ARS",
              row_index: 3,
            },
            {
              supplier_code: "A4",
              raw_description: "Auriculares bluetooth plegables",
              normalized_description: "auriculares bluetooth plegables",
              cost: 4000,
              currency: "ARS",
              row_index: 4,
            },
            {
              supplier_code: "A5",
              raw_description: "Monitor led 24 pulgadas",
              normalized_description: "monitor led 24 pulgadas",
              cost: 5000,
              currency: "ARS",
              row_index: 5,
            },
            {
              supplier_code: "A6",
              raw_description: "Webcam full hd con microfono",
              normalized_description: "webcam full hd con microfono",
              cost: 6000,
              currency: "ARS",
              row_index: 6,
            },
            {
              supplier_code: "A7",
              raw_description: "Parlante portatil resistente al agua",
              normalized_description: "parlante portatil resistente al agua",
              cost: 7000,
              currency: "ARS",
              row_index: 7,
            },
            {
              supplier_code: "A8",
              raw_description: "Disco solido externo 1tb",
              normalized_description: "disco solido externo 1tb",
              cost: 8000,
              currency: "ARS",
              row_index: 8,
            },
            {
              supplier_code: "A9",
              raw_description: "Adaptador usb c multipuerto",
              normalized_description: "adaptador usb c multipuerto",
              cost: 9000,
              currency: "ARS",
              row_index: 9,
            },
            {
              supplier_code: "A10",
              raw_description: "Base notebook aluminio regulable",
              normalized_description: "base notebook aluminio regulable",
              cost: 10000,
              currency: "ARS",
              row_index: 10,
            },
          ],
          tableRows: [
            ["A1", "Cable HDMI 2 metros mallado", "$ 1.000,00"],
            ["A2", "Mouse inalambrico recargable", "$ 2.000,00"],
            ["A3", "Teclado mecanico compacto", "$ 3.000,00"],
            ["A4", "Auriculares bluetooth plegables", "$ 4.000,00"],
            ["A5", "Monitor led 24 pulgadas", "$ 5.000,00"],
          ],
        },
        {
          preferPrice: "last",
          defaultCurrency: "ARS",
          maxPages: 30,
          textThresholdChars: 500,
          maxOcrMs: 120000,
        },
      ),
    ).toBe(false);
  });

  it("rebuilds product blocks that split price, code, and description across lines", () => {
    const lines = extractPdfCatalogCandidates(
      [
        "TIMER PROGRAMABLE WI-FI U$S 13.53",
        "TIMWIFI INTERRUPTOR Y TIMER PROGRAMABLE",
        "Caracteristicas: Programable dia y hora.",
        "50160 U$S 18.00",
        "Caja de proteccion / seguridad porta termostato con llave 18 X 10 X 9",
        "HY03BW Termostato de Ambiente con pantalla tactil ASUA U$S 36.32",
      ],
      "last",
      "ARS",
      {
        pageNumber: 3,
        pageHasCatalogSignals: true,
        pageHasTechnicalTable: false,
      },
    );

    expect(lines).toHaveLength(3);
    expect(lines[0].supplier_code).toBe("TIMWIFI");
    expect(lines[0].raw_description).toContain("TIMER PROGRAMABLE WI-FI");
    expect(lines[0].cost).toBeCloseTo(13.53, 2);
    expect(lines[1].supplier_code).toBe("50160");
    expect(lines[1].raw_description).toContain("Caja de proteccion");
    expect(lines[1].cost).toBeCloseTo(18, 2);
    expect(lines[2].supplier_code).toBe("HY03BW");
    expect(lines[2].currency).toBe("USD");
  });
});

describe("supplier offer currency detection", () => {
  it.each([
    ["$ 125.000", "ARS"],
    ["USD 125", "USD"],
    ["U$S 125,50", "USD"],
    ["US$ 55", "USD"],
    ["DÓLAR 80", "USD"],
    ["125000", "ARS"],
  ] as const)("detects %s as %s", (priceCell, currency) => {
    expect(detectOfferCurrency({ priceCell }).currency).toBe(currency);
  });

  it("uses the mapped row currency before the price header", () => {
    expect(detectOfferCurrency({ priceCell: "100", currencyCell: "USD", priceHeader: "PRECIO $" })).toMatchObject({
      currency: "USD",
      source: "CURRENCY_COLUMN",
      status: "AMBIGUOUS",
    });
  });

  it("uses an unequivocal price header and defaults ambiguous PRICE to ARS", () => {
    expect(detectOfferCurrency({ priceCell: "100", priceHeader: "PRECIO USD" })).toMatchObject({ currency: "USD", source: "PRICE_HEADER" });
    expect(detectOfferCurrency({ priceCell: "100", priceHeader: "PRICE" })).toMatchObject({ currency: "ARS", status: "DEFAULTED" });
  });

  it("flags conflicts and unsupported currencies for manual review", () => {
    expect(detectOfferCurrency({ priceCell: "USD 100", currencyCell: "ARS" }).status).toBe("AMBIGUOUS");
    expect(detectOfferCurrency({ priceCell: "EUR 100" }).status).toBe("UNSUPPORTED");
  });
});
