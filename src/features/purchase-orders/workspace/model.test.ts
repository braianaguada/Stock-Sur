import { describe, expect, it } from "vitest";
import { countOrderStates, dateLabel, emptyOrderFilters, filterOrders, orderMessage, orderedAmounts, receiptProgress } from "./model";
import type { SupplierPurchaseOrder, SupplierPurchaseOrderLine } from "../types";
const order = (value: Partial<SupplierPurchaseOrder> = {}): SupplierPurchaseOrder => ({
  id:"o",company_id:"c",supplier_id:"s",source_catalog_version_id:null,order_number:41,status:"SENT",receipt_status:"NONE",
  supplier_name_snapshot:"Refrigeración Ejemplo",notes:null,totals_by_currency:{ARS:100},created_by:null,created_at:"2026-12-29T02:10:00Z",updated_at:"2026-12-29T02:10:00Z",...value,
});
const line = (value:Partial<SupplierPurchaseOrderLine>={}):SupplierPurchaseOrderLine => ({
  id:"l",company_id:"c",purchase_order_id:"o",source_catalog_line_id:null,line_order:1,supplier_code_snapshot:"M10",
  product_name_snapshot:"Manguera",raw_description_snapshot:"Manguera 10 m",additional_description_snapshot:null,presentation_raw_snapshot:"Rollo 10 m",
  package_quantity_snapshot:1,content_value_snapshot:10,content_unit_snapshot:"m",quantity:2,received_quantity:0,currency:"ARS",unit_cost:100,line_total:200,
  reference_unit_price_snapshot:null,reference_price_basis_snapshot:null,created_at:"2026-12-29T02:10:00Z",...value,
});
describe("Workspace de órdenes",()=>{
  it("busca sin acentos y por número OC",()=>{
    expect(filterOrders([order()],{...emptyOrderFilters,search:"refrigeracion"})).toHaveLength(1);
    expect(filterOrders([order()],{...emptyOrderFilters,search:"OC #41"})).toHaveLength(1);
    expect(filterOrders([order()],{...emptyOrderFilters,search:"#42"})).toHaveLength(0);
  });
  it("filtra fecha local de Argentina y rechaza fechas invertidas",()=>{
    expect(dateLabel(order().created_at)).toBe("28/12/2026");
    expect(filterOrders([order()],{...emptyOrderFilters,from:"2026-12-28",to:"2026-12-28"})).toHaveLength(1);
    expect(filterOrders([order()],{...emptyOrderFilters,from:"2026-12-29",to:"2026-12-28"})).toHaveLength(0);
  });
  it("filtra estado recibido, proveedor y moneda sin convertir",()=>{
    const records=[order(),order({id:"2",receipt_status:"PARTIAL",supplier_id:"s2",totals_by_currency:{USD:25}})];
    expect(filterOrders(records,{...emptyOrderFilters,status:"PARTIAL",supplier:"s2",currency:"USD"}).map(o=>o.id)).toEqual(["2"]);
    expect(countOrderStates(records)).toMatchObject({SENT:1,PARTIAL:1,DRAFT:0});
  });
  it("no mezcla monedas ni incluye canceladas en importes",()=>{
    expect(orderedAmounts([order({vat_rate_snapshot:21,freight_rate_snapshot:10}),order({totals_by_currency:{USD:20}}),order({status:"CANCELLED",totals_by_currency:{ARS:1000}})])).toEqual({ARS:131,USD:20});
  });
  it("reporta progreso por renglón y no infiere dato ausente",()=>{
    expect(receiptProgress([line({quantity:400,received_quantity:400}),line({quantity:2,received_quantity:1}),line()])).toEqual({complete:1,partial:1,pending:1,total:3});
    expect(receiptProgress([line({received_quantity:undefined})])).toBeNull();
    expect(receiptProgress([line({received_quantity:3})])).toBeNull();
  });
  it("redacta cantidades de compra y presentación, no costos ni saldos",()=>{
    const draft=orderMessage(order({notes:"Entregar en depósito"}),[line()]);
    expect(draft).toContain("2 × Manguera (cód. M10) – Rollo 10 m");
    expect(draft).toContain("Entregar en depósito");
    expect(draft).not.toContain("ARS");
  });
});
