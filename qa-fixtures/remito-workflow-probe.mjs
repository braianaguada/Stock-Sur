import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const {PGlite}=await import(process.env.PGLITE_MODULE??'@electric-sql/pglite');
const db=new PGlite();
const read=name=>readFileSync('supabase/migrations/'+name,'utf8');
const fifo=read('20261027120000_stock_purchase_lots.sql');
const migration=read('20261229061000_remito_return_workflow.sql');
const movements=read('20261015160000_items_server_pagination.sql').split('-- Shared sign convention for stock summaries and catalog filters.')[1].split('-- Keep natural item search')[0];
const normalize=read('20261015220000_sale_quantity_validation.sql').split('revoke all on function public.normalize_sale_unit')[0].replace('begin;','');
const ledger=read('20260511170000_customer_account_debit_generation_fix.sql');
const ledgerRecord=ledger.slice(0,ledger.indexOf('create or replace function public.register_customer_account_debit_from_document('));
const ledgerCash=ledger.slice(ledger.indexOf('create or replace function public.register_customer_account_debit_from_cash_sale('),ledger.indexOf('create or replace function public.register_customer_account_credit_from_cash_sale('));
const ledgerDoc=read('20260613143000_harden_internal_remito_guards.sql').split('create or replace function public.register_customer_account_debit_from_document(')[1].split('create or replace function public.reject_internal_remito_billing(')[0];
const legacyReturns=read('20260528120000_remito_devolucion_cash_adjustments.sql');
const returnHelpers=legacyReturns.slice(legacyReturns.indexOf('create or replace function public.register_customer_account_credit_from_document('),legacyReturns.indexOf('create or replace function public.recalculate_cash_closure_totals('));
const legacyCash=read('20260713200000_register_remito_in_cash.sql');
const cashCancel=read('20260318193000_cash_per_company.sql').split('create or replace function public.cancel_cash_sale(')[1].split('create or replace function public.close_cash_closure(')[0];
const uid=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const company=uid(1),other=uid(2),actor=uid(3),viewer=uid(4),customer=uid(5),tech=uid(6),item=uid(10),legacy=uid(11),tracked=uid(12),otherItem=uid(13),roundItem=uid(14),ccItem=uid(15),cashItem=uid(16),internalItem=uid(17);
const cashOnly=uid(8);
const today=new Date().toISOString().slice(0,10);
await db.exec(`
create role anon;create role authenticated;create schema auth;grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('qa.actor',true),'')::uuid$$;
create table companies(id uuid primary key,status text);
create table customers(id uuid primary key,company_id uuid not null,name text,is_occasional bool);
create table technicians(id uuid primary key,company_id uuid,name text);
create table service_jobs(id uuid,customer_id uuid);create table service_job_services(id uuid,job_id uuid,company_id uuid);
create table items(id uuid primary key,company_id uuid not null references companies(id),unit text not null);
create table company_settings(company_id uuid primary key,allow_issue_remitos_without_stock bool);
create type movement_type as enum ('IN','OUT','ADJUSTMENT');
create type document_type as enum('PRESUPUESTO','REMITO','REMITO_DEVOLUCION');
create type document_status as enum('BORRADOR','ENVIADO','APROBADO','RECHAZADO','EMITIDO','ANULADO');
create type document_customer_kind as enum('GENERAL','EMPRESA','INTERNO');
create type cash_payment_method as enum('EFECTIVO','EFECTIVO_REMITO','EFECTIVO_FACTURABLE','SERVICIOS_REMITO','POINT','TRANSFERENCIA','CUENTA_CORRIENTE');
create type cash_receipt_kind as enum('PENDIENTE','REMITO','FACTURA');
create type customer_account_entry_type as enum('DEBIT','CREDIT');
create type customer_account_origin_type as enum('DOCUMENT','CASH_SALE','MANUAL');
create table documents(id uuid primary key default gen_random_uuid(),company_id uuid not null,doc_type document_type,status document_status default 'BORRADOR',
 origin_document_id uuid,technician_id uuid,customer_kind document_customer_kind default 'GENERAL',internal_remito_type text,service_id uuid,point_of_sale int default 1,
 document_number int,issue_date date default current_date,updated_at timestamptz default clock_timestamp(),customer_id uuid,customer_name text,customer_tax_id text,customer_tax_condition text,
 payment_terms text,delivery_address text,salesperson text,price_list_id uuid,notes text,source_document_id uuid,source_document_type document_type,source_document_number_snapshot text,
 subtotal numeric(14,2) default 0,tax_total numeric(14,2) default 0,total numeric(14,2) default 0,discount_total numeric(14,2) default 0,external_invoice_status text,external_invoice_number text,created_at timestamptz default now(),created_by uuid default auth.uid());
create table document_lines(id uuid primary key default gen_random_uuid(),document_id uuid not null references documents(id),item_id uuid,sku_snapshot text,description text,unit text,quantity numeric(14,3),unit_price numeric(14,2),
 discount_pct numeric default 0,tax_pct numeric default 21,line_total numeric(14,2),line_order int default 1,pricing_mode text default 'MANUAL_PRICE',suggested_unit_price numeric default 0,
 base_cost_snapshot numeric,list_flete_pct_snapshot numeric,list_utilidad_pct_snapshot numeric,list_impuesto_pct_snapshot numeric,manual_margin_pct numeric,price_overridden_by uuid,price_overridden_at timestamptz,
 created_by uuid default auth.uid());
create table document_sequences(company_id uuid,doc_type document_type,point_of_sale int,last_number int,updated_at timestamptz, primary key(company_id,doc_type,point_of_sale));
create table document_events(document_id uuid,event_type text,payload jsonb,created_by uuid);
create table cash_closures(id uuid primary key default gen_random_uuid(),company_id uuid,business_date date,status text default 'ABIERTO',unique(company_id,business_date));
create table cash_sales(id uuid primary key default gen_random_uuid(),company_id uuid,business_date date,sold_at timestamptz,customer_id uuid,customer_name_snapshot text,payment_method cash_payment_method,receipt_kind cash_receipt_kind,status text,document_id uuid,receipt_reference text,amount_total numeric,closure_id uuid,created_by uuid,notes text,created_at timestamptz default now());
create table cash_adjustments(id uuid primary key default gen_random_uuid(),company_id uuid,business_date date,occurred_at timestamptz default now(),document_id uuid,adjustment_kind text,payment_method cash_payment_method,
 amount_total numeric check(amount_total>0),signed_amount numeric check(signed_amount=-amount_total),customer_id uuid,customer_name_snapshot text,closure_id uuid,notes text,cancelled_at timestamptz,cancelled_by uuid,created_by uuid);
create unique index cash_adjustments_active_document_uidx on cash_adjustments(document_id) where cancelled_at is null;
create table customer_account_entries(id uuid primary key default gen_random_uuid(),company_id uuid,customer_id uuid,entry_type customer_account_entry_type,origin_type customer_account_origin_type,origin_id uuid,
 document_id uuid,cash_sale_id uuid,amount numeric,business_date date,description text,notes text,metadata jsonb,created_by uuid,created_at timestamptz default clock_timestamp(),
 unique(company_id,origin_type,origin_id,entry_type));
create function is_company_member(user_id uuid,tenant uuid) returns boolean language sql stable as $$select user_id in ('${actor}','${viewer}','${cashOnly}') and tenant='${company}'$$;
create function has_company_permission(user_id uuid,tenant uuid,permission text) returns boolean language sql stable as $$select tenant='${company}' and (user_id='${actor}' or (user_id='${viewer}' and permission='documents.view') or (user_id='${cashOnly}' and permission in ('documents.view','cash.create')))$$;
create function get_user_company_ids(user_id uuid) returns setof uuid language sql stable as $$select '${company}'::uuid where user_id in ('${actor}','${viewer}','${cashOnly}')$$;
create function get_or_create_cash_closure(day date,tenant uuid) returns cash_closures language plpgsql security definer as $$declare result cash_closures;begin insert into cash_closures(company_id,business_date) values(tenant,day) on conflict(company_id,business_date) do nothing;select * into result from cash_closures where company_id=tenant and business_date=day;return result;end$$;
create function recalculate_cash_closure_totals(uuid) returns void language sql as $$select$$;
create function normalize_document_included_vat() returns trigger language plpgsql as $$begin new.subtotal=round(new.total/1.21,2);new.tax_total=new.total-new.subtotal;return new;end$$;
create trigger normalize_document_included_vat before insert or update of total on documents for each row execute function normalize_document_included_vat();
create function validate_cash_adjustment_document() returns trigger language plpgsql as $$begin return new;end$$;
create trigger trg_cash_adjustments_validate_document before insert or update on cash_adjustments for each row execute function validate_cash_adjustment_document();
create function guard_closed_adjustment_fixture() returns trigger language plpgsql as $$begin if exists(select 1 from cash_closures where id=old.closure_id and status='CERRADO') then raise exception 'CERRADO';end if;return new;end$$;
create trigger guard_closed_adjustment before update on cash_adjustments for each row execute function guard_closed_adjustment_fixture();
create function attach_adjustment_fixture() returns trigger language plpgsql as $$begin new.closure_id:=(select id from cash_closures where company_id=new.company_id and business_date=new.business_date);return new;end$$;
create trigger attach_adjustment_fixture before insert on cash_adjustments for each row execute function attach_adjustment_fixture();
create table stock_movements(id uuid primary key default gen_random_uuid(),company_id uuid not null references companies(id),item_id uuid not null references items(id),type movement_type not null,quantity numeric not null,reference text,notes text,created_by uuid,created_at timestamptz default clock_timestamp());
${movements}
${normalize}
${ledgerRecord}
${ledgerCash}
create or replace function public.register_customer_account_debit_from_document(${ledgerDoc}
${returnHelpers}
${legacyCash}
create or replace function public.cancel_cash_sale(${cashCancel}
create trigger cash_debit_fixture after insert or update of payment_method,customer_id,amount_total,business_date on cash_sales for each row execute function sync_cash_sale_customer_account_debit();
insert into companies values ('${company}','ACTIVE'),('${other}','ACTIVE');
insert into company_settings values ('${company}',false),('${other}',false);
insert into customers values ('${customer}','${company}','Demo cliente',false);
insert into technicians values ('${tech}','${company}','Demo técnico');
insert into items values ('${item}','${company}','un'),('${legacy}','${company}','un'),('${tracked}','${company}','un'),('${otherItem}','${other}','un'),('${roundItem}','${company}','un'),('${ccItem}','${company}','un'),('${cashItem}','${company}','un'),('${internalItem}','${company}','un');
insert into stock_movements(company_id,item_id,type,quantity) values ('${company}','${item}','IN',5),('${company}','${legacy}','IN',10),('${company}','${legacy}','OUT',5),('${company}','${tracked}','IN',20),('${company}','${roundItem}','IN',20),('${company}','${ccItem}','IN',20),('${company}','${cashItem}','IN',20),('${company}','${internalItem}','IN',20);
insert into documents(id,company_id,doc_type,status,document_number,total) values ('${uid(30)}','${company}','REMITO','EMITIDO',100,50);
insert into document_lines(id,document_id,item_id,description,unit,quantity,unit_price,line_total) values ('${uid(31)}','${uid(30)}','${legacy}','Legacy','un',5,10,50);
alter table documents enable row level security;alter table document_lines enable row level security;alter table cash_adjustments enable row level security;
create policy documents_read_company_member on documents for select to authenticated using(is_company_member(auth.uid(),company_id));
create policy documents_insert_company_member on documents for insert to authenticated with check(true);
create policy documents_update_company_member on documents for update to authenticated using(true) with check(true);
create policy documents_delete_company_member on documents for delete to authenticated using(true);
create policy document_lines_read_company_member on document_lines for select to authenticated using(exists(select 1 from documents where id=document_id));
create policy document_lines_insert_company_member on document_lines for insert to authenticated with check(true);
create policy document_lines_update_company_member on document_lines for update to authenticated using(true) with check(true);
create policy document_lines_delete_company_member on document_lines for delete to authenticated using(true);
grant select,insert,update,delete on documents,document_lines,cash_adjustments to authenticated;
alter table cash_sales enable row level security;
create policy cash_sales_read_company_member on cash_sales for select to authenticated using(is_company_member(auth.uid(),company_id) and has_company_permission(auth.uid(),company_id,'cash.view'));
create policy cash_sales_insert_company_member on cash_sales for insert to authenticated with check(is_company_member(auth.uid(),company_id) and created_by=auth.uid() and has_company_permission(auth.uid(),company_id,'cash.create'));
grant select,insert on cash_sales to authenticated;
grant select on companies,items,customers,technicians,company_settings to authenticated;
`);
await db.exec(fifo);await db.exec(migration);
await db.exec('create trigger validate_document_recipient_rules before insert or update of doc_type,customer_id,customer_name,customer_tax_id,customer_tax_condition,customer_kind,internal_remito_type,technician_id,payment_terms,service_id,status,company_id on documents for each row execute function validate_document_recipient_rules()');
await db.exec(`set qa.actor='${actor}'`);
const draft=async(n,product,lines,{cust=null,technician=null,kind='GENERAL',terms='Contado',total=lines.reduce((sum,l)=>sum+l.total,0)}={})=>{
 const id=uid(n);
 await db.query("insert into documents(id,company_id,doc_type,status,customer_id,customer_name,technician_id,customer_kind,payment_terms,internal_remito_type,total) values($1,$2,'REMITO','BORRADOR',$3,$4,$5,$6,$7,$8,$9)",[id,company,cust,cust?'Demo':null,technician,kind,kind==='INTERNO'?null:terms,kind==='INTERNO'?'CUENTA_CORRIENTE':null,total]);
 for(const [i,l] of lines.entries()) await db.query("insert into document_lines(id,document_id,item_id,description,unit,quantity,unit_price,line_total,line_order,tax_pct,discount_pct,base_cost_snapshot) values($1,$2,$3,'Demo','un',$4,$5,$6,$7,$8,$9,15)",[uid(n*100+i),id,product,l.qty,l.price,l.total,i+1,l.tax??21,l.discount??0]);
 return id;
};
const issue=async id=>(await db.query("select (issue_document($1)).status status",[id])).rows[0].status;
const stock=async id=>(await db.query("select sum(stock_quantity_delta(type::text,quantity))::float8 balance from stock_movements where item_id=$1",[id])).rows[0].balance;
const context=async(origin,ret=null)=>(await db.query("select get_remito_return_context($1,$2,$3) j",[company,origin,ret])).rows[0].j;
const save=async(origin,quantities,request,ret=null,expected=null,emit=false)=>(await db.query("select save_remito_return_atomic($1,$2,$3,$4::jsonb,$5,$6,$7,$8) j",[company,origin,ret,JSON.stringify(quantities),"nota",emit,request,expected])).rows[0].j;
const refund=async(ret,amount,request,date=today)=>(await db.query("select register_remito_return_refund($1,$2,$3,$4,$5,$6) j",[company,ret,amount,date,"reintegro confirmado",request])).rows[0].j;
const changeStatus=async(id,status)=>(await db.query("select (transition_document_status($1,$2)).status status",[id,status])).rows[0].status;
const line=(qty,price,total=qty*price,tax=21,discount=0)=>({qty,price,total,tax,discount});
const q=(id,quantity)=>({origin_line_id:id,quantity});
const posting=async(id,type)=>(await db.query("select coalesce(sum(amount),0)::float8 amount from customer_account_entries where origin_id=$1 and entry_type=$2",[id,type])).rows[0].amount;
const saleBad=await draft(40,item,[line(3,10),line(3,10)],{total:60});
await assert.rejects(issue(saleBad),/Stock insuficiente/);assert.equal(await stock(item),5);
const history=await context(uid(30));assert.equal(history.rows[0].availableQty,5);
await assert.rejects(save(uid(30),[q(uid(31),3),q(uid(31),3)],uid(900)),/repetidas/);
await assert.rejects(save(uid(30),[q(uid(31),6)],uid(901)),/disponible/);assert.equal(await stock(legacy),5);
const historical=await save(uid(30),[q(uid(31),3)],uid(902),null,null,true);assert.equal(historical.status,'EMITIDO');assert.equal(await stock(legacy),8);
assert.deepEqual(await save(uid(30),[q(uid(31),3)],uid(902),null,null,true),historical);
assert.equal(await issue(historical.documentId),'EMITIDO');assert.equal(await stock(legacy),8);
assert.equal((await context(uid(30))).rows[0].availableQty,2);
await assert.rejects(save(uid(30),[q(uid(31),3)],uid(903)),/disponible/);
const oldReturnCount=(await db.query("select count(*)::int n from documents where origin_document_id=$1",[uid(30)])).rows[0].n;assert.equal(oldReturnCount,1);
const rounded=await draft(41,roundItem,[line(3,3.33,10,21,7)]);assert.equal(await issue(rounded),'EMITIDO');
const partials=[];for(let n=0;n<3;n++){const r=await save(rounded,[q(uid(4100),1)],uid(910+n),null,null,true);partials.push(r.total);}
assert.deepEqual(partials,[3.33,3.34,3.33]);assert.equal(await stock(roundItem),20);
const cc=await draft(42,ccItem,[line(5,20)],{cust:customer,terms:'30 días'});await issue(cc);
const ccSale=(await db.query("select (register_cash_sale_from_remito($1,$2,'CUENTA_CORRIENTE')).id id",[company,cc])).rows[0].id;assert.equal(await posting(ccSale,'DEBIT'),100);
assert.equal((await context(cc)).financial.kind,'ACCOUNT_CREDIT');
const ccRet=await save(cc,[q(uid(4200),2)],uid(920),null,null,true);assert.equal(ccRet.total,40);assert.equal(await posting(ccRet.documentId,'CREDIT'),40);
await assert.rejects(refund(ccRet.documentId,40,uid(921)),/cobro real/);
await assert.rejects(changeStatus(cc,'ANULADO'),/devoluciones emitidas/);
assert.equal(await changeStatus(ccRet.documentId,'ANULADO'),'ANULADO');assert.equal(await posting(ccRet.documentId,'DEBIT'),40);assert.equal(await stock(ccItem),15);
await db.query("select cancel_cash_sale($1,'prueba')",[ccSale]);assert.equal(await posting(ccSale,'CREDIT'),100);
const cash=await draft(43,cashItem,[line(5,20)],{cust:customer});await issue(cash);const cashSale=(await db.query("select (register_cash_sale_from_remito($1,$2,'EFECTIVO_REMITO')).id id",[company,cash])).rows[0].id;
const cashRet=await save(cash,[q(uid(4300),2)],uid(930),null,null,true);assert.equal(cashRet.total,40);assert.equal(await posting(cashRet.documentId,'CREDIT'),0);
assert.equal((await context(cash,cashRet.documentId)).financial.can_refund,true);
await assert.rejects(refund(cashRet.documentId,41,uid(931)),/cobro real/);
await assert.rejects(db.query("select register_cash_adjustment_from_return($1,current_date,'legacy')",[cashRet.documentId]),/ajuste de reintegro confirmado/);
const registered=await refund(cashRet.documentId,40,uid(932));assert.equal(registered.amount,40);
assert.deepEqual(await refund(cashRet.documentId,40,uid(932)),registered);
assert.equal((await db.query("select (register_cash_adjustment_from_return($1,current_date,'legacy')).id id",[cashRet.documentId])).rows[0].id,registered.adjustmentId);
assert.equal((await db.query("select count(*)::int n from cash_adjustments where document_id=$1",[cashRet.documentId])).rows[0].n,1);
await assert.rejects(changeStatus(cashRet.documentId,'ANULADO'),/usada en caja/);
await db.query("select cancel_cash_adjustment($1,'prueba')",[registered.adjustmentId]);assert.equal(await changeStatus(cashRet.documentId,'ANULADO'),'ANULADO');
const internal=await draft(44,internalItem,[line(5,20)],{kind:'INTERNO',technician:tech});await issue(internal);
await assert.rejects(db.query("select register_cash_sale_from_remito($1,$2,'EFECTIVO_REMITO')",[company,internal]),/interno/);
const internalRet=await save(internal,[q(uid(4400),2)],uid(940),null,null,true);assert.equal(internalRet.total,0);assert.equal(await stock(internalItem),17);
assert.equal((await context(internal,internalRet.documentId)).financial.kind,'INTERNAL');assert.equal((await context(internal,internalRet.documentId)).return_document.customer_kind,'INTERNO');
const technicallyAssigned=await draft(45,internalItem,[line(2,20)],{cust:customer,technician:tech});await issue(technicallyAssigned);
const techCommercialSale=(await db.query("select (register_cash_sale_from_remito($1,$2,'CUENTA_CORRIENTE')).id id",[company,technicallyAssigned])).rows[0].id;assert.equal(await posting(techCommercialSale,'DEBIT'),40);
const techReturn=await save(technicallyAssigned,[q(uid(4500),1)],uid(942),null,null,true);
const techContext=await context(technicallyAssigned,techReturn.documentId);
assert.equal(techReturn.total,20);assert.equal(techContext.return_document.customer_kind,'GENERAL');assert.equal(techContext.return_document.customer_id,customer);assert.equal(techContext.return_document.technician_id,tech);assert.equal(techContext.origin.customer_id,customer);assert.equal(await posting(techReturn.documentId,'CREDIT'),20);
assert.equal(Number((await db.query("select base_cost_snapshot from document_lines where document_id=$1",[techReturn.documentId])).rows[0].base_cost_snapshot),15);
const technicalWithdrawal=await draft(46,internalItem,[line(2,20)],{technician:tech});await issue(technicalWithdrawal);
const withdrawalReturn=await save(technicalWithdrawal,[q(uid(4600),1)],uid(943),null,null,true);
assert.equal(withdrawalReturn.total,0);assert.equal((await context(technicalWithdrawal,withdrawalReturn.documentId)).return_document.customer_kind,'INTERNO');
await assert.rejects(refund(internalRet.documentId,1,uid(941)),/cobro real/);
const pending=await save(uid(30),[q(uid(31),1)],uid(950));const p=(await context(uid(30),pending.documentId)).returnDraft;
assert.equal(p.id,pending.documentId);assert.equal((await context(uid(30),pending.documentId)).rows[0].selectedQty,1);
await assert.rejects(save(uid(30),[q(uid(31),2)],uid(951),pending.documentId,null),/cambió/);
const edit=await save(uid(30),[q(uid(31),2)],uid(952),pending.documentId,p.updatedAt);assert.equal(edit.documentId,pending.documentId);assert.equal(edit.total,20);
await assert.rejects(save(uid(30),[q(uid(31),1)],uid(952),pending.documentId,p.updatedAt),/otra solicitud/);
await db.exec(`set qa.actor='${viewer}';set role authenticated`);
assert.equal((await context(uid(30))).capabilities.issue,false);assert.equal((await context(cash)).financial.kind,'UNVERIFIED');assert.equal((await context(cash)).financial.refundAvailable,null);assert.equal((await context(internal)).financial.kind,'INTERNAL');
await assert.rejects(save(uid(30),[q(uid(31),1)],uid(960)),e=>e.code==='42501');
await assert.rejects(db.query("select _remito_financial($1,null)",[uid(30)]),e=>e.code==='42501');
await db.exec(`reset role;set qa.actor='${cashOnly}';set role authenticated`);
const cashRestricted=await context(cash);
assert.equal(cashRestricted.financial.kind,'UNVERIFIED');assert.equal(cashRestricted.financial.refundAvailable,null);assert.equal(cashRestricted.capabilities.refund,false);
await assert.rejects(refund(cashRet.documentId,1,uid(972)),e=>e.code==='42501');
await db.exec(`reset role;set qa.actor='${actor}'`);
const newSale=await draft(47,tracked,[line(1,10)],{cust:customer});await issue(newSale);
await db.exec('set role authenticated');
await assert.rejects(db.query("insert into cash_sales(company_id,business_date,payment_method,receipt_kind,status,document_id,amount_total,created_by) values($1,current_date,'EFECTIVO_REMITO','REMITO','COMPROBANTADA',$2,10,$3)",[company,newSale,actor]),e=>e.code==='42501');
await assert.rejects(db.query("insert into cash_sales(company_id,business_date,payment_method,receipt_kind,status,receipt_reference,amount_total,created_by) values($1,current_date,'EFECTIVO_FACTURABLE','FACTURA','COMPROBANTADA','FAKE',10,$2)",[company,actor]),e=>e.code==='42501');
await assert.rejects(db.query("insert into cash_sales(company_id,business_date,payment_method,receipt_kind,status,amount_total,created_by) values($1,current_date,'EFECTIVO','PENDIENTE','PENDIENTE_COMPROBANTE',10,$2)",[other,actor]),e=>e.code==='42501');
await db.query("insert into cash_sales(company_id,business_date,payment_method,receipt_kind,status,amount_total,created_by) values($1,current_date,'EFECTIVO','PENDIENTE','PENDIENTE_COMPROBANTE',10,$2)",[company,actor]);
assert.ok((await db.query("select (register_cash_sale_from_remito($1,$2,'EFECTIVO_REMITO')).id id",[company,newSale])).rows[0].id);

await assert.rejects(db.query("insert into documents(company_id,doc_type,status,document_number,created_by) values($1,'REMITO','EMITIDO',999,$2)",[company,actor]),e=>e.code==='42501');
await assert.rejects(db.query("update document_lines set quantity=99 where document_id=$1 returning id",[pending.documentId]).then(r=>{if(r.rows.length===0)throw Object.assign(new Error('RLS prevented'),{code:'42501'});}),e=>e.code==='42501');
await db.close();
console.log(JSON.stringify({status:'PASS',sha256:createHash('sha256').update(migration).digest('hex'),scope:'PGlite synthetic schema with exact FIFO, ledger helpers, historical cash and new workflow functions. Permissions and closure recalculation fixture; no staging/production DB. No independent concurrent sessions.',checks:['grouped outgoing stock','legacy return cap','idempotency','historical cents','CC cash-sale debit/return credit/reversal','cash refund cap and duplicate/reversal','internal zero/stock only','edit version and RLS','legacy refund fail closed','cash.create without cash.view masks finance','direct pending allowed, linked receipt/cross tenant denied','definer registration still works']},null,2));
