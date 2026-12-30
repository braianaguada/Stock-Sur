import { describe, expect, it, vi } from "vitest";
import { buildOccasionalOperations, calculateOccasionalTotals } from "./operations";
import { loadOccasionalCustomerOperations, type OccasionalQueryClient } from "./useOccasionalCustomerOperations";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

type FixtureRow = { id: string; company_id: string; [key: string]: unknown };
const fixtureCompany = "co-qa";
const day = "2026-12-30";
const access = { documents: true, cash: true, fiscal: true };
const doc = (id: string, overrides: Partial<FixtureRow> = {}): FixtureRow => ({
  id, company_id: fixtureCompany, doc_type: "REMITO", customer_id: null, customer_kind: "GENERAL",
  internal_remito_type: null, customer_name: "QA", point_of_sale: 1, document_number: 1, issue_date: day,
  created_at: day, status: "EMITIDO", total: 1000, origin_document_id: null,
  source_document_number_snapshot: null, technician_id: null, external_invoice_number: null,
  external_invoice_status: null, ...overrides,
});
const sale = (id: string, documentId: string) => ({
  id, company_id: fixtureCompany, document_id: documentId, customer_id: null, status: "COMPROBANTADA",
  payment_method: "POINT", receipt_kind: "REMITO", business_date: "2026-12-29", sold_at: "2026-12-29T12:00:00Z",
  amount_total: 1000, closure_id: null, receipt_reference: null, customer_name_snapshot: null, notes: null,
});

function fixtureDb(tables: Record<string, FixtureRow[]>, options: { failTable?: string; incomplete?: boolean; lowerCap?: number; changingCount?: boolean } = {}) {
  const requests: Array<{ table: string; from: number; to: number; predicates: string[] }> = [];
  const database = {
    from(table: string) {
      const filters: ((row: FixtureRow) => boolean)[] = [];
      const descriptions: string[] = [];
      const builder = {
        select: (_columns: string, options: { count: "exact" }) => { expect(options.count).toBe("exact"); return builder; },
        eq: (column: string, value: unknown) => { filters.push(row=>row[column]===value);descriptions.push(column);return builder; },
        is: (column: string, value: unknown) => { filters.push(row=>row[column]===value);descriptions.push(column);return builder; },
        in: (column: string, values: unknown[]) => { filters.push(row=>values.includes(row[column]));descriptions.push(column);return builder; },
        gte: (column: string, value: string) => { filters.push(row=>String(row[column])>=value);descriptions.push(column);return builder; },
        lte: (column: string, value: string) => { filters.push(row=>String(row[column])<=value);descriptions.push(column);return builder; },
        order: (column: string) => { expect(column).toBe("id"); return builder; },
        range: async (from:number, to:number) => {
          requests.push({ table, from, to, predicates:[...descriptions] });
          expect(descriptions).toContain("company_id");
          if (options.failTable===table) return {data:null,error:{message:"HTTP 403"},count:null};
          const rows=(tables[table]??[]).filter(row=>filters.every(filter=>filter(row))).sort((a,b)=>a.id.localeCompare(b.id));
          if (table==="documents" && options.incomplete) return { data:[], error:null, count:rows.length };
          return { data:rows.slice(from,Math.min(to+1,from+(options.lowerCap??500))),
            count:rows.length+(table==="documents" && options.changingCount && from>0 ? 1 : 0), error:null };
        },
      };
      return builder;
    },
  };
  return { db: database as OccasionalQueryClient, requests };
}

describe("loadOccasionalCustomerOperations", () => {
  it("verifica todos los registros aunque excedan 1000 y el servidor tenga un límite inferior", async () => {
    const documents=Array.from({length:1301},(_,i)=>doc(`d-${i.toString().padStart(5,"0")}`,{total:1}));
    const {db,requests}=fixtureDb({documents:[...documents,doc("foreign",{company_id:"other"}),doc("draft",{status:"BORRADOR"}),doc("internal",{customer_kind:"INTERNO"})]}, {lowerCap:113});
    const data=await loadOccasionalCustomerOperations(db,fixtureCompany,day,day,access);
    expect(data.remitos).toHaveLength(1301);
    expect(calculateOccasionalTotals(buildOccasionalOperations(data))).toMatchObject({operationsCount:1301,totalAmount:1301});
    expect(requests.filter(r=>r.table==="documents").length).toBeGreaterThan(2);
    expect(requests.filter(r=>r.table==="billing_documents").every(r=>r.predicates.includes("source_remito_id"))).toBe(true);
  });

  it("busca original y ventas por vínculo exacto aunque sean anteriores al rango y separa ajuste activo",async()=>{
    const returnDoc=doc("return",{doc_type:"REMITO_DEVOLUCION",origin_document_id:"original",total:300});
    const {db}=fixtureDb({
      documents:[returnDoc,doc("original",{issue_date:"2026-12-01"}),doc("draft",{status:"BORRADOR"})],
      cash_sales:[sale("sale","original"),sale("unrelated","x")],
      cash_adjustments:[{id:"refund",company_id:fixtureCompany,document_id:"return",customer_id:null,refund_origin_cash_sale_id:"sale",business_date:"2027-01-01",closure_id:"closed",amount_total:250,signed_amount:-250,cancelled_at:null,adjustment_kind:"REMITO_DEVOLUCION"}],
      cash_closures:[{id:"closed",company_id:fixtureCompany,status:"CERRADO"}],
    });
    const data=await loadOccasionalCustomerOperations(db,fixtureCompany,day,day,access);
    expect(data.remitos.map(row=>row.id)).toEqual(["return"]);
    expect(data.origins.map(row=>row.id)).toEqual(["original"]);
    expect(data.sales.map(row=>row.id)).toEqual(["sale"]);
    expect(calculateOccasionalTotals(buildOccasionalOperations(data))).toMatchObject({totalAmount:-300,cashSalesTotal:0,commercialAdjustmentTotal:-250});
  });


  it("vincula por referencia de factura externa sólo cuando hay un remito activo único",async()=>{
    const external=doc("external",{external_invoice_number:"0009-00000123",external_invoice_status:"ACTIVE"});
    const externalSale={...sale("sale-ref",""),document_id:null,receipt_kind:"FACTURA",receipt_reference:"0009-00000123"};
    const unique=fixtureDb({documents:[external],cash_sales:[externalSale]});
    const data=await loadOccasionalCustomerOperations(unique.db,fixtureCompany,day,day,access);
    expect(buildOccasionalOperations(data)[0]).toMatchObject({sale:{id:"sale-ref"}, fiscalStatus:"UNKNOWN", amount:1000});
    const ambiguous=fixtureDb({documents:[external,doc("other-remito",{issue_date:"2026-12-01",customer_id:"registered-customer",external_invoice_number:"0009-00000123",external_invoice_status:"ACTIVE"})],cash_sales:[externalSale]});
    const conflicting=await loadOccasionalCustomerOperations(ambiguous.db,fixtureCompany,day,day,access);
    expect(buildOccasionalOperations(conflicting)[0]).toMatchObject({sale:null,closureStatus:"UNVERIFIED"});
    expect(calculateOccasionalTotals(buildOccasionalOperations(conflicting)).cashSalesTotal).toBe(0);
  });

  it("rechaza una lectura fiscal 403 en vez de entregar totales vacíos",async()=>{
    const {db}=fixtureDb({documents:[doc("sale-doc")],cash_sales:[sale("sale","sale-doc")]},{failTable:"billing_documents"});
    await expect(loadOccasionalCustomerOperations(db,fixtureCompany,day,day,access)).rejects.toThrow("HTTP 403");
  });

  it("rechaza un conteo incompleto o que cambia entre páginas",async()=>{
    const documents=[doc("1"),doc("2")];
    const incomplete=fixtureDb({documents},{incomplete:true});
    await expect(loadOccasionalCustomerOperations(incomplete.db,fixtureCompany,day,day,access)).rejects.toThrow("quedó incompleta");
    const changed=fixtureDb({documents},{lowerCap:1,changingCount:true});
    await expect(loadOccasionalCustomerOperations(changed.db,fixtureCompany,day,day,access)).rejects.toThrow("cambiaron durante la consulta");
  });

  it("no consulta tablas no autorizadas ni opera un rango inválido",async()=>{
    const {db,requests}=fixtureDb({documents:[doc("a")]});
    await expect(loadOccasionalCustomerOperations(db,fixtureCompany,day,day,{documents:false,cash:false,fiscal:false})).rejects.toThrow("permiso");
    await expect(loadOccasionalCustomerOperations(db,fixtureCompany,"2027-01-01",day,access)).rejects.toThrow("período válido");
    expect(requests).toHaveLength(0);
    await loadOccasionalCustomerOperations(db,fixtureCompany,day,day,{documents:true,cash:false,fiscal:true});
    expect(requests.map(r=>r.table)).toEqual(["documents"]);
  });
});
