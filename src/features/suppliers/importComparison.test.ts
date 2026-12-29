import { compareSupplierRows } from "./importComparison";
import type { ExtractionReviewLine } from "./types";
const line:ExtractionReviewLine={id:"1",raw_description:"Caño",supplier_code:"001",cost:150,currency:"ARS",tax_treatment:"EXCLUDED",row_index:2};
it("compares only equivalent source identities in the same currency and tax basis",()=>{
 expect(compareSupplierRows([line],[{...line,cost:100}]).get("1")).toEqual({kind:"UPDATED",previous:100,variation:50});
 expect(compareSupplierRows([line],[{...line,currency:"USD"}]).get("1")?.kind).toBe("NOT_COMPARABLE");
 expect(compareSupplierRows([line],[{...line,tax_treatment:"UNKNOWN"}]).get("1")?.kind).toBe("NOT_COMPARABLE");
 expect(compareSupplierRows([line],[{...line,presentation_raw:"Caja x12"}]).get("1")?.kind).toBe("NOT_COMPARABLE");
 expect(compareSupplierRows([line,{...line,id:"2"}],null).get("1")?.kind).toBe("CONFLICT");
 expect(compareSupplierRows([line,{...line,id:"2",presentation_raw:"Caja x12"}],null).get("1")?.kind).toBe("NO_HISTORY");
});
