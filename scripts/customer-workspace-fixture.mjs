// Set PGLITE_MODULE to a PGlite module path if running outside the repository.
const {PGlite}=await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
import fs from 'node:fs/promises';
const db=new PGlite();
const ids={co:'00000000-0000-4000-8000-000000000001',other:'00000000-0000-4000-8000-000000000002',c:'00000000-0000-4000-8000-000000000003',u:'00000000-0000-4000-8000-000000000004',d:'00000000-0000-4000-8000-000000000005',c2:'00000000-0000-4000-8000-000000000006',req:'00000000-0000-4000-8000-000000000007',item:'00000000-0000-4000-8000-000000000008'};
await db.exec(`
create role anon;create role authenticated;
create schema auth;create table auth.users(id uuid primary key);
insert into auth.users values ('${ids.u}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function public.is_company_member(uuid,uuid) returns boolean language sql stable as $$ select $1='${ids.u}'::uuid and $2='${ids.co}'::uuid $$;
create function public.has_company_permission(uuid,uuid,text) returns boolean language sql stable as $$ select public.is_company_member($1,$2) and coalesce(current_setting('fixture.allow',true),'all') in ('all',$3) $$;
create table customers(id uuid primary key default gen_random_uuid(),company_id uuid not null,name text not null,cuit text,email text,phone text,is_occasional boolean default false,account_due_days int default 30,created_at timestamptz default now(),created_by uuid);
create table customer_fiscal_profiles(id uuid primary key,customer_id uuid,company_id uuid);
create table documents(id uuid primary key,company_id uuid,customer_id uuid,doc_type text,point_of_sale int,document_number int,external_invoice_number text,issue_date date,payment_terms text);
create table cash_sales(id uuid primary key,company_id uuid,customer_id uuid,document_id uuid,business_date date,receipt_kind text,receipt_reference text,customer_name_snapshot text,status text);
create table customer_account_entries(id uuid primary key default gen_random_uuid(),company_id uuid,customer_id uuid,entry_type text,origin_type text,origin_id uuid,document_id uuid,cash_sale_id uuid,amount numeric(14,2),business_date date,description text,notes text,metadata jsonb not null default '{}',created_at timestamptz default now(),created_by uuid default '${ids.u}');
create unique index ledger_guard on customer_account_entries(company_id,origin_type,origin_id,entry_type);
create view customer_account_summary as select company_id,customer_id,sum(case when entry_type='DEBIT' then amount else -amount end) balance,max(created_at) last_movement_at from customer_account_entries group by company_id,customer_id;
create table items(id uuid primary key,company_id uuid,name text,sku text,demand_profile text,is_active boolean);
create table stock_movements(item_id uuid,company_id uuid,type text,quantity numeric);
create table item_pricing_base(item_id uuid,company_id uuid,base_cost numeric);
create table price_lists(id uuid primary key,company_id uuid,name text);
create table price_list_items(company_id uuid,price_list_id uuid,item_id uuid,is_active boolean,needs_recalculation boolean);
create function record_customer_account_entry(p_company_id uuid,p_customer_id uuid,p_entry_type text,p_origin_type text,p_origin_id uuid,p_amount numeric,p_description text,p_business_date date,p_notes text,p_metadata jsonb,p_document_id uuid,p_cash_sale_id uuid)
returns customer_account_entries language plpgsql as $$declare v customer_account_entries;begin insert into customer_account_entries(company_id,customer_id,entry_type,origin_type,origin_id,amount,description,business_date,notes,metadata,document_id,cash_sale_id) values(p_company_id,p_customer_id,p_entry_type,p_origin_type,p_origin_id,p_amount,p_description,p_business_date,p_notes,p_metadata,p_document_id,p_cash_sale_id) returning * into v;return v;end$$;
grant select,insert,update,delete on all tables in schema public to authenticated;
select set_config('request.jwt.claim.sub','${ids.u}',false);
select set_config('fixture.allow','all',false);
`);
await db.exec(await fs.readFile('supabase/migrations/20261229064000_customer_workspace_alerts.sql','utf8'));
await db.exec(await fs.readFile('scripts/customer-workspace-qa.sql','utf8'));
await db.exec(`
insert into customers(id,company_id,name,account_due_days) values ('${ids.c}','${ids.co}','Clima Patagonia',15), ('${ids.c2}','${ids.co}','Otro cliente',30);
insert into customers(company_id,name) select '${ids.co}','Cliente '||i from generate_series(1,251)i;
insert into customers(company_id,name) values ('${ids.other}','Empresa ajena');
insert into documents values('${ids.d}','${ids.co}','${ids.c}','REMITO',7,521,null,'2026-12-08','15 días');
insert into customer_account_entries(company_id,customer_id,entry_type,origin_type,origin_id,document_id,amount,business_date,description) values
('${ids.co}','${ids.c}','DEBIT','DOCUMENT','${ids.d}','${ids.d}',260,'2026-12-08','Remito confirmado'),
('${ids.co}','${ids.c}','DEBIT','MANUAL',gen_random_uuid(),null,300,'2026-12-23','Sin plazo específico'),
('${ids.co}','${ids.c2}','CREDIT','MANUAL',gen_random_uuid(),null,999,'2026-12-23','Otro cliente');
insert into items values ('${ids.item}','${ids.co}','Item negativo','NEG','HIGH',true);
insert into stock_movements values('${ids.item}','${ids.co}','OUT',3);
select public.register_customer_account_credit_once('${ids.co}','${ids.c}','${ids.req}',120,'2026-12-20','Pago',null);
select public.register_customer_account_credit_once('${ids.co}','${ids.c}','${ids.req}',120,'2026-12-20','Pago',null);
`);
const one=async(sql)=>(await db.query(sql)).rows[0].result;
const assert=(condition,msg)=>{if(!condition)throw Error(msg);};
const customers=await one(`select public.customer_workspace_page('${ids.co}','','active',2,25) result`);
assert(customers.total===253 && customers.rows.length===25,'Pagination failed');
const statement=await one(`select public.customer_account_statement_page('${ids.co}','${ids.c}',null,'2026-12-29','all','',1,2) result`);
console.log(JSON.stringify({summary:statement.summary,total:statement.total,firstPage:statement.rows.map(r=>[r.status,r.due_kind,r.outstanding])}));
assert(statement.total===3 && statement.rows.length===2,'Statement page failed');
assert(statement.summary.balance===440 && statement.summary.overdueDebt===140 && statement.summary.estimatedDebt===300,'Totals, frozen vs estimated, FIFO or idempotency wrong');
const filtered=await one(`select public.customer_account_statement_page('${ids.co}','${ids.c}',null,'2026-12-29','overdue','',1,10) result`);
assert(filtered.total===1 && filtered.summary.balance===440 && filtered.rows[0].outstanding===140,'Filtered total / balance wrong');
const alerts=await one(`select public.operational_workspace_alerts('${ids.co}') result`);
assert(alerts.find(x=>x.key==='stock-negative').count===1 && !alerts.find(x=>x.key==='stock-low'),'Negative counted twice');
assert(alerts.find(x=>x.key==='overdue-confirmed').count===1,'Confirmed alert wrong');
await db.exec(`
insert into customer_account_entries(company_id,customer_id,entry_type,origin_type,origin_id,amount,business_date,description,created_at)
values ('${ids.co}','${ids.c}','CREDIT','DOCUMENT','00000000-0000-4000-8000-000000000011',80,'2026-12-24','Devolución','2026-12-24T12:00Z');
insert into customer_account_entries(company_id,customer_id,entry_type,origin_type,origin_id,amount,business_date,description,created_at,metadata)
select company_id,customer_id,'DEBIT','DOCUMENT',origin_id,amount,'2026-12-25','Reversión','2026-12-25T12:00Z',jsonb_build_object('reverses_entry_id',id)
from customer_account_entries where origin_id='00000000-0000-4000-8000-000000000011' and entry_type='CREDIT';
`);
const reversed=await one(`select public.customer_account_statement_page('${ids.co}','${ids.c}',null,'2026-12-29','all','',1,25) result`);
assert(reversed.summary.balance===440 && reversed.summary.overdueDebt===140 && reversed.summary.estimatedDebt===300 && reversed.rows.filter(r=>r.status==='adjustment').length===2,'Reversal pair incorrectly settles older confirmed overdue');
await db.exec(`select public.customer_workspace_archive('${ids.co}','${ids.c}',true)`);
assert((await one(`select public.customer_workspace_page('${ids.co}','','archived',1,25) result`)).rows[0].account_balance===440,'Archive loses ledger');
try{await db.exec(`select public.customer_workspace_page('${ids.other}')`);throw Error('Cross company allowed');}catch(e){if(e.message==='Cross company allowed')throw e;}
await db.exec(`select set_config('fixture.allow','cash.view',false)`);
assert(!(await one(`select public.operational_workspace_alerts('${ids.co}') result`)).some(x=>x.key==='overdue-confirmed'||x.key==='stock-negative'),'Permissions leak');
console.log('PGlite disposable fixture PASS: pagination, frozen due, FIFO, idempotency, archived debt, alerts, cross company/role checks.');
await db.close();
