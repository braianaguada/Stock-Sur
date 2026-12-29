export type AccountEntryType = "DEBIT" | "CREDIT";
export type AccountOriginType = "DOCUMENT" | "CASH_SALE" | "MANUAL";
export type AccountStatementStatus = "pending" | "partial" | "paid" | "overdue" | "payment" | "adjustment";

export type AccountStatementFilters = {
  customerId?: string | null;
  from?: string | null;
  to?: string | null;
  status?: AccountStatementStatus | "all";
  search?: string | null;
};

export type AccountStatementSource = {
  id: string;
  company_id: string;
  customer_id: string | null;
  customer_name: string | null;
  customer_is_occasional?: boolean | null;
  customer_account_due_days?: number | null;
  entry_type: AccountEntryType;
  origin_type: AccountOriginType;
  origin_id: string;
  document_id: string | null;
  cash_sale_id: string | null;
  amount: number;
  business_date: string;
  created_at?: string;
  created_by?: string;
  description: string | null;
  notes: string | null;
  metadata?: Record<string, unknown> | null;
  document?: {
    id: string;
    doc_type: string | null;
    point_of_sale: number | null;
    document_number: number | null;
    external_invoice_number: string | null;
    issue_date: string | null;
  } | null;
  cashSale?: {
    id: string;
    receipt_kind: string | null;
    receipt_reference: string | null;
    business_date: string | null;
  } | null;
};

export type AccountStatementRow = AccountStatementSource & {
  due_date: string | null;
  due_kind?: "confirmed" | "estimated" | null;
  reference: string;
  origin_label: string;
  debit: number;
  credit: number;
  running_balance: number;
  outstanding: number;
  status: AccountStatementStatus;
  allocation_uncertain?: boolean;
};

export type AccountStatementSummary = {
  balance: number;
  overdueDebt: number;
  estimatedDebt?: number;
  notDueDebt: number;
  periodPayments: number;
  movementsCount: number;
  unallocatedAdjustments?: number;
  uncertainDebt?: number;
};

function asDateOnly(value: string): string {
  return value.slice(0, 10);
}
function addDays(date: string, days: number): string {
  const parsed = new Date(`${asDateOnly(date)}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function getMetadataText(metadata: Record<string, unknown> | null | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function getMetadataNumber(metadata: Record<string, unknown> | null | undefined, key: string): number | null {
  const value = metadata?.[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function formatDocumentReference(document: AccountStatementSource["document"]): string | null {
  if (!document) return null;
  const invoice = document.external_invoice_number?.trim();
  if (invoice) return `Factura ${invoice}`;
  if (document.point_of_sale != null && document.document_number != null) {
    return `${document.doc_type ?? "Documento"} ${String(document.point_of_sale).padStart(4, "0")}-${String(document.document_number).padStart(8, "0")}`;
  }
  return document.doc_type ?? "Documento";
}

function resolveReference(entry: AccountStatementSource): string {
  const documentReference = formatDocumentReference(entry.document);
  if (documentReference) return documentReference;
  const metadataReference =
    getMetadataText(entry.metadata, "reference_number") ??
    getMetadataText(entry.metadata, "reference") ??
    getMetadataText(entry.metadata, "receipt_reference");
  if (metadataReference) return metadataReference;
  if (entry.cashSale?.receipt_reference?.trim()) return entry.cashSale.receipt_reference.trim();
  return entry.origin_type === "MANUAL" ? "Cobro manual" : entry.origin_id;
}

function resolveDueDate(entry: AccountStatementSource) {
  if (entry.entry_type !== "DEBIT") return { date: null, kind: null } as const;
  const start=asDateOnly(entry.document?.issue_date??entry.business_date);
  const raw=getMetadataText(entry.metadata,"due_date");
  const validDate=raw&&/^\d{4}-\d{2}-\d{2}$/.test(raw)&&Number.isFinite(Date.parse(raw))&&new Date(raw).toISOString().slice(0,10)===raw&&raw>=start;
  if(validDate)return {date:raw,kind:"confirmed"} as const;
  const term=getMetadataNumber(entry.metadata,"payment_term_days");
  if(!raw&&term!==null&&Number.isInteger(term)&&term>=0&&term<=3650)return {date:addDays(start,term),kind:"confirmed"} as const;
  if(entry.metadata?.reverses_entry_id)return {date:null,kind:"estimated"} as const;
  return {date:addDays(start,entry.customer_account_due_days??30),kind:"estimated"} as const;
}

export function buildAccountStatement(entries: AccountStatementSource[],filters:AccountStatementFilters={},today=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Argentina/Buenos_Aires",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())): {rows: AccountStatementRow[];summary:AccountStatementSummary} {
  const cut=filters.to??today;
  const valid=entries.filter(e=>e.customer_id&&!e.customer_is_occasional&&(!filters.customerId||e.customer_id===filters.customerId)&&e.business_date<=cut)
    .sort((a,b)=>a.business_date.localeCompare(b.business_date)||(a.created_at??"").localeCompare(b.created_at??"")||a.id.localeCompare(b.id));
  const neutral=new Set<string>();
  for(const original of valid.filter(e=>!e.metadata?.reverses_entry_id)){
    const reversal=valid.filter(e=>e.metadata?.reverses_entry_id===original.id&&e.company_id===original.company_id&&e.customer_id===original.customer_id&&e.amount===original.amount&&e.entry_type!==original.entry_type&&(e.created_at??"")>=(original.created_at??""));
    if(reversal.length===1){neutral.add(original.id);neutral.add(reversal[0].id);}
  }
  // Reference model for unit tests only: production uses the server's paginated
  // ledger. Explicit commercial return credits target their unique proven debit
  // before actual manual collections settle remaining debt FIFO.
  const cents=(amount:number)=>Math.round(amount*100);
  const key=(e:AccountStatementSource)=>`${e.company_id}:${e.customer_id}`;
  const active=valid.filter(e=>!neutral.has(e.id));
  const activeDebits=active.filter(e=>e.entry_type==="DEBIT"&&!e.metadata?.reverses_entry_id);
  const targetedByDebit=new Map<string,number>();
  const adjustmentTotals=new Map<string,number>();
  const manualCredits=new Map<string,number>();
  for(const credit of active.filter(e=>e.entry_type==="CREDIT")){
    const k=key(credit), amount=cents(credit.amount);
    if(credit.origin_type==="MANUAL"){
      manualCredits.set(k,(manualCredits.get(k)??0)+amount);
      continue;
    }
    adjustmentTotals.set(k,(adjustmentTotals.get(k)??0)+amount);
    const commercialReturn=credit.origin_type==="DOCUMENT"&&credit.document_id!=null&&credit.document_id===credit.origin_id&&
      (credit.metadata?.source==="remito_return_workflow"||(credit.metadata?.source==="issue_document"&&credit.document?.doc_type==="REMITO_DEVOLUCION"));
    if(!commercialReturn)continue;
    const candidates=activeDebits.filter(debit=>key(debit)===k&&(
      (debit.origin_type==="DOCUMENT"&&debit.document_id!=null&&debit.document_id===debit.origin_id&&debit.document_id===credit.metadata?.origin_document_id)||
      (debit.origin_type==="CASH_SALE"&&debit.cash_sale_id!=null&&debit.cash_sale_id===debit.origin_id&&debit.cash_sale_id===credit.metadata?.origin_cash_sale_id)
    ));
    if(candidates.length===1){
      const id=candidates[0].id;
      targetedByDebit.set(id,(targetedByDebit.get(id)??0)+amount);
    }
  }
  const appliedByDebit=new Map<string,number>();
  const unallocated=new Map(adjustmentTotals);
  for(const debit of activeDebits){
    const applied=Math.min(cents(debit.amount),targetedByDebit.get(debit.id)??0);
    appliedByDebit.set(debit.id,applied);
    const k=key(debit);
    unallocated.set(k,(unallocated.get(k)??0)-applied);
  }
  const balances=new Map<string,number>();
  const rows=valid.map<AccountStatementRow>(entry=>{
    const k=key(entry),debit=entry.entry_type==="DEBIT"?entry.amount:0,credit=entry.entry_type==="CREDIT"?entry.amount:0;
    const runningCents=(balances.get(k)??0)+cents(debit)-cents(credit);
    balances.set(k,runningCents);
    const allocDebit=neutral.has(entry.id)?0:cents(debit);
    const targeted=appliedByDebit.get(entry.id)??0;
    const available=Math.max(0,allocDebit-targeted);
    const appliedManual=Math.min(available,manualCredits.get(k)??0);
    if(available>0)manualCredits.set(k,(manualCredits.get(k)??0)-appliedManual);
    const outstanding=(available-appliedManual)/100;
    const allocation_uncertain=(unallocated.get(k)??0)>0;
    const due=neutral.has(entry.id)?{date:null,kind:null} as const:resolveDueDate(entry);
    const status=neutral.has(entry.id)||entry.metadata?.reverses_entry_id||(entry.entry_type==="CREDIT"&&entry.origin_type!=="MANUAL")?"adjustment":entry.entry_type==="CREDIT"?"payment":outstanding<=0?"paid":!allocation_uncertain&&due.kind==="confirmed"&&due.date&&due.date<cut?"overdue":targeted+appliedManual>0?"partial":"pending";
    return {...entry,due_date:due.date,due_kind:due.kind,reference:resolveReference(entry),origin_label:entry.origin_type==="DOCUMENT"?"Documento":entry.origin_type==="CASH_SALE"?"Caja":"Manual",debit,credit,running_balance:runningCents/100,outstanding,status,allocation_uncertain};
  });
  const search=filters.search?.trim().toLowerCase();
  const filtered=rows.filter(r=>(!filters.from||r.business_date>=filters.from)&&(!filters.status||filters.status==="all"||r.status===filters.status)&&(!search||[r.customer_name,r.reference,r.description,r.notes,r.origin_label].filter(Boolean).join(" ").toLowerCase().includes(search)));
  const summary=rows.reduce<AccountStatementSummary>((acc,r)=>{
    acc.balance+=r.debit-r.credit;
    if(r.allocation_uncertain){
      acc.uncertainDebt=(acc.uncertainDebt??0)+r.outstanding;
    }else{
      acc.overdueDebt+=r.status==="overdue"?r.outstanding:0;
      acc.notDueDebt+=r.due_kind==="confirmed"&&r.status!=="overdue"?r.outstanding:0;
      acc.estimatedDebt=(acc.estimatedDebt??0)+(r.due_kind==="estimated"?r.outstanding:0);
    }
    if(!filters.from||r.business_date>=filters.from){acc.periodPayments+=r.status==="payment"?r.credit:0;acc.movementsCount++;}
    return acc;
  },{balance:0,overdueDebt:0,notDueDebt:0,estimatedDebt:0,periodPayments:0,movementsCount:0,uncertainDebt:0,unallocatedAdjustments:[...unallocated.values()].reduce((total,value)=>total+Math.max(0,value),0)/100});
  return {rows:filtered.reverse(),summary};
}
