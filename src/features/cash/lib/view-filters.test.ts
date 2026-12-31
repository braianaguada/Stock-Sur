import { describe, it, expect } from "vitest";
import type { CashMovementRow, CashExpenseRow, CashClosureHistoryRow } from "../types";
import { EMPTY_MOVEMENT_FILTERS,EMPTY_EXPENSE_FILTERS,EMPTY_HISTORY_FILTERS,filterCashMovements,filterCashExpenses,filterCashHistory,summarizeVisibleMovements,summarizeVisibleExpenses } from "./view-filters";
const sale = {id:"sale",sold_at:"2026-12-28T12:00:00Z",business_date:"2026-12-28",display_amount:100,amount_total:100,movement_kind:"SALE",payment_method:"EFECTIVO_REMITO",status:"REGISTRADA",receipt_kind:"REMITO",receipt_reference:"0007-001",customer_name_snapshot:"Comercial Águila",closure_id:null,document_id:null,notes:null} as CashMovementRow;
describe("Cash view filters",()=>{
  it("matches full source dataset by text/medio/status/type and never counts an annulled row as net",()=>{
    const rows = [...Array.from({length:15},(_,i)=>({...sale,id:String(i),customer_name_snapshot:"Cliente "+i})),{...sale,id:"match",display_amount:2500.25} as CashMovementRow,{...sale,id:"cancelled",status:"ANULADA",display_amount:9999} as CashMovementRow];
    const filtered=filterCashMovements(rows,{...EMPTY_MOVEMENT_FILTERS,search:"aguila"});
    expect(filtered.map(x=>x.id)).toEqual(["match","cancelled"]);
    expect(summarizeVisibleMovements(filtered)).toEqual({count:2,net:2500.25,active:1});
    expect(filterCashMovements(rows,{...EMPTY_MOVEMENT_FILTERS,search:"2.500,25",status:"REGISTRADA",payment:"EFECTIVO_REMITO"}).map(x=>x.id)).toEqual(["match"]);
  });
  it("keeps signed returns and filters the movement kind separately from its status",()=>{
    const row={...sale,id:"return",movement_kind:"ADJUSTMENT",payment_method:"SERVICIOS_REMITO",display_amount:-30} as CashMovementRow;
    expect(summarizeVisibleMovements(filterCashMovements([sale,row],{...EMPTY_MOVEMENT_FILTERS,kind:"ADJUSTMENT"})).net).toBe(-30);
    expect(filterCashMovements([sale,row],{...EMPTY_MOVEMENT_FILTERS,payment:"SERVICIOS_REMITO"})).toEqual([]);
    expect(filterCashMovements([sale,row],{...EMPTY_MOVEMENT_FILTERS,payment:"UNATTRIBUTED"})).toEqual([row]);
  });
  it("separates expense media and excludes canceled items from displayed sums",()=>{
    const expenses=[{id:"a",description:"Flete Córdoba",category:"ENVIO",expense_kind:"CAJA",amount_total:25,cancelled_at:null},{id:"b",description:"Flete Córdoba",category:"ENVIO",expense_kind:"CUENTA_CORRIENTE",amount_total:50,cancelled_at:"2026-12-28"}] as CashExpenseRow[];
    expect(summarizeVisibleExpenses(filterCashExpenses(expenses,{...EMPTY_EXPENSE_FILTERS,search:"cordoba"})).total).toBe(25);
    expect(filterCashExpenses(expenses,{...EMPTY_EXPENSE_FILTERS,medium:"CUENTA_CORRIENTE",status:"CANCELLED"}).map(x=>x.id)).toEqual(["b"]);
  });
  it("treats explicit zero count as counted and filters by operative date",()=>{
    const closures=[{id:"a",business_date:"2026-12-28",status:"CERRADO",counted_cash_total:0},{id:"b",business_date:"2026-12-27",status:"CERRADO",counted_cash_total:null}] as CashClosureHistoryRow[];
    expect(filterCashHistory(closures,{...EMPTY_HISTORY_FILTERS,counted:"COUNTED",from:"2026-12-28"}).map(x=>x.id)).toEqual(["a"]);
  });
});
