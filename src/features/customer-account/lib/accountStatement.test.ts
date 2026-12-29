import { describe, expect, it } from "vitest";
import { buildAccountStatement, formatDocumentReference, type AccountStatementSource } from "./accountStatement";

const baseEntry: AccountStatementSource = {
  id: "entry-1",
  company_id: "company-1",
  customer_id: "customer-1",
  customer_name: "Cliente Norte",
  customer_is_occasional: false,
  entry_type: "DEBIT",
  origin_type: "DOCUMENT",
  origin_id: "document-1",
  document_id: "document-1",
  cash_sale_id: null,
  amount: 100,
  business_date: "2026-04-01",
  description: "Debito por remito",
  notes: null,
  metadata: { payment_term_days: 30 },
  document: {
    id: "document-1",
    doc_type: "REMITO",
    point_of_sale: 1,
    document_number: 25,
    external_invoice_number: null,
    issue_date: "2026-04-01",
  },
  cashSale: null,
};

function entry(overrides: Partial<AccountStatementSource>): AccountStatementSource {
  return { ...baseEntry, ...overrides };
}

describe("account statement", () => {
  it("settles the oldest debt using later payments and shows only the unpaid remainder", () => {
    const { rows, summary } = buildAccountStatement([
      baseEntry,
      entry({ id: "entry-2", amount: 80, business_date: "2026-04-02" }),
      entry({ id: "payment", entry_type: "CREDIT", origin_type: "MANUAL", amount: 130, business_date: "2026-04-03" }),
    ], {}, "2026-05-10");
    expect(rows.find((row) => row.id === baseEntry.id)).toMatchObject({ status: "paid", outstanding: 0 });
    expect(rows.find((row) => row.id === "entry-2")).toMatchObject({ status: "overdue", outstanding: 50 });
    expect(summary).toMatchObject({ balance: 50, overdueDebt: 50, notDueDebt: 0 });
  });

  it("never applies another customer's or company's credits to a debt", () => {
    const { rows, summary } = buildAccountStatement([
      baseEntry,
      entry({ id: "other-customer", customer_id: "customer-2", entry_type: "CREDIT", origin_type: "MANUAL", amount: 100 }),
      entry({ id: "other-company", company_id: "company-2", entry_type: "CREDIT", origin_type: "MANUAL", amount: 100 }),
    ], {}, "2026-04-05");
    expect(rows.find((row) => row.id === baseEntry.id)).toMatchObject({ status: "pending", outstanding: 100, running_balance: 100 });
    expect(summary.notDueDebt).toBe(100);
  });

  it("does not use payments after the selected closing date", () => {
    const { rows, summary } = buildAccountStatement([
      baseEntry,
      entry({ id: "future-payment", entry_type: "CREDIT", origin_type: "MANUAL", amount: 100, business_date: "2026-06-01" }),
    ], { to: "2026-05-31" }, "2026-05-10");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "overdue", outstanding: 100 });
    expect(summary.balance).toBe(100);
  });

  it("applies advances and includes earlier movements in the balance", () => {
    const { rows, summary } = buildAccountStatement([
      entry({ id: "advance", entry_type: "CREDIT", origin_type: "MANUAL", amount: 40, business_date: "2026-03-01" }),
      baseEntry,
    ], { from: "2026-04-01" }, "2026-04-05");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "partial", outstanding: 60, running_balance: 60 });
    expect(summary).toMatchObject({ balance: 60, notDueDebt: 60, periodPayments: 0 });
  });
  it("marks a debit without credit as pending", () => {
    const { rows } = buildAccountStatement([baseEntry], {}, "2026-04-10");
    expect(rows[0].status).toBe("pending");
  });

  it("marks an overdue debit as overdue", () => {
    const { rows } = buildAccountStatement([baseEntry], {}, "2026-05-10");
    expect(rows[0].due_date).toBe("2026-05-01");
    expect(rows[0].status).toBe("overdue");
  });

  it("uses customer account due days when the entry has no explicit payment term", () => {
    const { rows } = buildAccountStatement([entry({ customer_account_due_days: 10, metadata: null })], {}, "2026-04-05");
    expect(rows[0].due_date).toBe("2026-04-11");
    expect(rows[0].status).toBe("pending");
  });

  it("keeps explicit payment terms over customer account due days", () => {
    const { rows } = buildAccountStatement([
      entry({ customer_account_due_days: 10, metadata: { payment_term_days: 5 } }),
    ], {}, "2026-04-05");
    expect(rows[0].due_date).toBe("2026-04-06");
  });

  it("shows a credit as payment", () => {
    const { rows, summary } = buildAccountStatement([
      entry({
        id: "entry-2",
        entry_type: "CREDIT",
        origin_type: "MANUAL",
        origin_id: "manual-1",
        document_id: null,
        amount: 40,
        business_date: "2026-04-02",
        description: "Cobro",
      }),
    ]);
    expect(rows[0].status).toBe("payment");
    expect(summary.periodPayments).toBe(40);
  });

  it("calculates customer balance", () => {
    const { summary } = buildAccountStatement([
      baseEntry,
      entry({ id: "entry-2", entry_type: "CREDIT", origin_type: "MANUAL", origin_id: "manual-1", document_id: null, amount: 35 }),
    ]);
    expect(summary.balance).toBe(65);
  });

  it("filters by date range", () => {
    const { rows } = buildAccountStatement([
      baseEntry,
      entry({ id: "entry-2", business_date: "2026-05-01", origin_id: "document-2" }),
    ], { from: "2026-05-01", to: "2026-05-31" });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("entry-2");
  });

  it("does not include occasional customers", () => {
    const { rows } = buildAccountStatement([entry({ customer_is_occasional: true })]);
    expect(rows).toHaveLength(0);
  });

  it("shows document reference", () => {
    const { rows } = buildAccountStatement([baseEntry]);
    expect(rows[0].reference).toBe("REMITO 0001-00000025");
  });

  it("prefers external invoice reference", () => {
    expect(formatDocumentReference({ ...baseEntry.document!, external_invoice_number: "F-0003-42" })).toBe("Factura F-0003-42");
  });

  it("shows external invoice reference on statement rows", () => {
    const { rows } = buildAccountStatement([
      entry({
        document: { ...baseEntry.document!, external_invoice_number: "F-0003-42" },
      }),
    ]);

    expect(rows[0].reference).toBe("Factura F-0003-42");
  });

  it("never marks estimated dates as actually overdue",()=>{
    const {rows,summary}=buildAccountStatement([entry({metadata:null,customer_account_due_days:10})],{},"2026-05-10");
    expect(rows[0]).toMatchObject({status:"pending",due_kind:"estimated"});
    expect(summary).toMatchObject({overdueDebt:0,estimatedDebt:100});
  });
  it("requires a valid frozen date, not a malformed metadata date",()=>{
    const {rows}=buildAccountStatement([entry({metadata:{due_date:"2026-02-30"}})],{},"2026-05-10");
    expect(rows[0]).toMatchObject({status:"pending",due_kind:"estimated"});
  });
  it("retains global balance and confirmed overdue under a row-only filter",()=>{
    const {summary,rows}=buildAccountStatement([baseEntry],{search:"no coincidence"},"2026-05-10");
    expect(rows).toHaveLength(0);expect(summary).toMatchObject({balance:100,overdueDebt:100});
  });
  it("neutralizes only a full explicitly linked reversal without reassigning old debt",()=>{
    const credit=entry({id:"return-credit",entry_type:"CREDIT",amount:50,created_at:"2026-04-03T12:00Z"});
    const reverse=entry({id:"return-reversal",entry_type:"DEBIT",amount:50,created_at:"2026-04-04T12:00Z",metadata:{reverses_entry_id:credit.id}});
    const {summary,rows}=buildAccountStatement([baseEntry,credit,reverse],{},"2026-05-10");
    expect(summary).toMatchObject({balance:100,overdueDebt:100,periodPayments:0});
    expect(rows.filter(r=>r.status==="adjustment")).toHaveLength(2);
  });
  it("allocates a commercial return to debit B without settling older overdue debit A",()=>{
    const b=entry({id:"debit-b",origin_id:"document-b",document_id:"document-b",amount:80,business_date:"2026-04-20",document:{...baseEntry.document!,id:"document-b",issue_date:"2026-04-20"}});
    const credit=entry({id:"return-b",origin_id:"return-b-doc",document_id:"return-b-doc",entry_type:"CREDIT",amount:30,business_date:"2026-04-22",metadata:{source:"remito_return_workflow",origin_document_id:b.document_id},document:{...baseEntry.document!,id:"return-b-doc",doc_type:"REMITO_DEVOLUCION"}});
    const {rows,summary}=buildAccountStatement([baseEntry,b,credit],{},"2026-05-10");
    expect(rows.find(r=>r.id===baseEntry.id)).toMatchObject({outstanding:100,status:"overdue",allocation_uncertain:false});
    expect(rows.find(r=>r.id===b.id)).toMatchObject({outstanding:50,status:"partial"});
    expect(rows.find(r=>r.id===credit.id)).toMatchObject({status:"adjustment"});
    expect(summary).toMatchObject({balance:150,overdueDebt:100,notDueDebt:50,periodPayments:0,unallocatedAdjustments:0,uncertainDebt:0});
  });
  it("applies true manual payments FIFO only after targeted commercial credits",()=>{
    const b=entry({id:"debit-b",origin_id:"document-b",document_id:"document-b",amount:80,business_date:"2026-04-20",document:{...baseEntry.document!,id:"document-b",issue_date:"2026-04-20"}});
    const credit=entry({id:"return-b",origin_id:"return-b-doc",document_id:"return-b-doc",entry_type:"CREDIT",amount:30,business_date:"2026-04-22",metadata:{source:"remito_return_workflow",origin_document_id:b.document_id}});
    const pay=entry({id:"pay",origin_type:"MANUAL",entry_type:"CREDIT",amount:110,business_date:"2026-04-23"});
    const {rows,summary}=buildAccountStatement([baseEntry,b,credit,pay],{},"2026-05-10");
    expect(rows.find(r=>r.id===baseEntry.id)).toMatchObject({outstanding:0,status:"paid"});
    expect(rows.find(r=>r.id===b.id)).toMatchObject({outstanding:40,status:"partial"});
    expect(summary).toMatchObject({balance:40,overdueDebt:0,notDueDebt:40,periodPayments:110,unallocatedAdjustments:0});
  });
  it("allocates a uniquely linked commercial return against a CASH_SALE debit",()=>{
    const b=entry({id:"debit-cash",origin_type:"CASH_SALE",origin_id:"sale-b",document_id:null,cash_sale_id:"sale-b",amount:60,business_date:"2026-04-20",document:null});
    const credit=entry({id:"return-cash",origin_id:"return-cash-doc",document_id:"return-cash-doc",entry_type:"CREDIT",amount:30,business_date:"2026-04-22",metadata:{source:"remito_return_workflow",origin_cash_sale_id:b.cash_sale_id}});
    const {rows,summary}=buildAccountStatement([baseEntry,b,credit],{},"2026-05-10");
    expect(rows.find(r=>r.id===b.id)).toMatchObject({outstanding:30,status:"partial"});
    expect(summary).toMatchObject({balance:130,overdueDebt:100,notDueDebt:30,unallocatedAdjustments:0});
  });
  it("keeps unallocated historical and ambiguous commercial credits out of FIFO and excludes uncertain accounts from confirmed debt",()=>{
    const missing=entry({id:"legacy",entry_type:"CREDIT",origin_id:"legacy-return",document_id:"legacy-return",amount:25,business_date:"2026-04-22",metadata:{source:"issue_document"},document:{...baseEntry.document!,doc_type:"REMITO_DEVOLUCION"}});
    const ambiguous=entry({id:"ambiguous",entry_type:"CREDIT",origin_id:"return-x",document_id:"return-x",amount:15,business_date:"2026-04-22",metadata:{source:"remito_return_workflow",origin_document_id:baseEntry.document_id}});
    const otherDebit=entry({id:"duplicate-debit",amount:80,business_date:"2026-04-20"});
    const another=entry({id:"another-customer",customer_id:"different",amount:50});
    const {rows,summary}=buildAccountStatement([baseEntry,otherDebit,missing,ambiguous,another],{},"2026-05-10");
    expect(rows.find(r=>r.id===baseEntry.id)).toMatchObject({outstanding:100,status:"pending",allocation_uncertain:true});
    expect(rows.find(r=>r.id===another.id)).toMatchObject({outstanding:50,status:"overdue",allocation_uncertain:false});
    expect(summary).toMatchObject({balance:190,overdueDebt:50,notDueDebt:0,periodPayments:0,unallocatedAdjustments:40,uncertainDebt:180});
  });
  it("caps returned credits to their own debit and reports only the excess as unallocated",()=>{
    const credit=entry({id:"over-return",origin_id:"return-y",document_id:"return-y",entry_type:"CREDIT",amount:110,business_date:"2026-04-22",metadata:{source:"remito_return_workflow",origin_document_id:baseEntry.document_id}});
    const {rows,summary}=buildAccountStatement([baseEntry,credit],{},"2026-05-10");
    expect(rows.find(r=>r.id===baseEntry.id)).toMatchObject({outstanding:0,status:"paid",allocation_uncertain:true});
    expect(summary).toMatchObject({balance:-10,overdueDebt:0,unallocatedAdjustments:10,uncertainDebt:0,periodPayments:0});
  });
  it("returns empty state data without movements", () => {
    const { rows, summary } = buildAccountStatement([]);
    expect(rows).toEqual([]);
    expect(summary).toEqual({ balance: 0, overdueDebt: 0, notDueDebt: 0, estimatedDebt: 0, periodPayments: 0, movementsCount: 0, uncertainDebt:0, unallocatedAdjustments:0 });
  });
});
