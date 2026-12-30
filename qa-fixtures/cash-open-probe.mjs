const { PGlite } = await import(process.env.PGLITE_MODULE ?? '../local-sql-qa/node_modules/@electric-sql/pglite/dist/index.js');
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const company='11111111-1111-4111-8111-111111111111', other='99999999-9999-4999-8999-999999999999', creator='22222222-2222-4222-8222-222222222222', viewer='33333333-3333-4333-8333-333333333333', closer='44444444-4444-4444-8444-444444444444', editor='55555555-5555-4555-8555-555555555555';
const day='2026-12-28';
await db.exec(`
create role anon;create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('qa.actor',true),'')::uuid$$;
create table qa_permissions(actor uuid, company uuid, permission text);
create function public.has_company_permission(uuid,uuid,text) returns bool language sql stable security definer as $$select exists(select 1 from qa_permissions where actor=$1 and company=$2 and permission=$3)$$;
insert into qa_permissions values
 ('${creator}','${company}','cash.view'),('${creator}','${company}','cash.create'),('${creator}','${company}','cash.close'),
 ('${viewer}','${company}','cash.view'),('${closer}','${company}','cash.view'),('${closer}','${company}','cash.close'),
 ('${editor}','${company}','cash.view'),('${editor}','${company}','cash.edit');
create table public.cash_closures(id uuid default gen_random_uuid() primary key,business_date date not null,company_id uuid not null,responsible_id uuid,created_by uuid,status text default 'ABIERTO',
 expected_cash_remito_total numeric default 0, expected_cash_facturable_total numeric default 0, expected_services_remito_total numeric default 0,
 expected_cash_sales_total numeric default 0, expected_point_sales_total numeric default 0, expected_transfer_sales_total numeric default 0,
 expected_account_sales_total numeric default 0, expected_cash_expenses_total numeric default 0, expected_account_expenses_total numeric default 0,
 expected_sales_total numeric default 0, expected_cash_to_render numeric default 0, expected_non_cash_total numeric default 0,
 counted_cash_total numeric,counted_point_total numeric,counted_transfer_total numeric,cash_difference numeric,point_difference numeric,transfer_difference numeric,
 notes text,closed_at timestamptz,unique(company_id,business_date));
create table cash_sales(id uuid default gen_random_uuid(), company_id uuid,business_date date,payment_method text,status text,amount_total numeric,closure_id uuid);
create table cash_expenses(id uuid default gen_random_uuid(),company_id uuid,business_date date,expense_kind text,cancelled_at timestamptz,amount_total numeric,closure_id uuid);
create table cash_adjustments(id uuid default gen_random_uuid(),company_id uuid,business_date date,payment_method text,cancelled_at timestamptz,signed_amount numeric,closure_id uuid);
alter table cash_closures enable row level security;
create policy closure_read on cash_closures for select to authenticated using (public.has_company_permission(auth.uid(),company_id,'cash.view'));
grant usage on schema auth to authenticated;grant select on cash_closures to authenticated;
`);
const closedTotals=fs.readFileSync('supabase/migrations/20261228223200_preserve_closed_cash_totals.sql','utf8');
await db.exec(closedTotals);
const oldClose=fs.readFileSync('supabase/migrations/20260528120000_remito_devolucion_cash_adjustments.sql','utf8');
const start=oldClose.indexOf('create or replace function public.close_cash_closure(');const end=oldClose.indexOf('create or replace function public.issue_document(',start);
assert(start>=0&&end>start);await db.exec(oldClose.slice(start,end));
await db.exec(fs.readFileSync('supabase/migrations/20261229075000_cash_explicit_open.sql','utf8'));
const asActor=async(a)=>{await db.exec('reset role');await db.query("select set_config('qa.actor',$1,false)",[a]);await db.exec('set role authenticated');};
const q=(sql,args=[])=>db.query(sql,args);
const count=async()=>Number((await q('select count(*) from cash_closures')).rows[0].count);
const open=(d=day,c=company)=>q('select * from public.open_cash_closure($1,$2)',[d,c]);
const legacy=(d=day,c=company)=>q('select * from public.get_or_create_cash_closure($1,$2)',[d,c]);
await asActor(viewer);assert.equal(await count(),0);
await assert.rejects(open(),/permisos/);await assert.rejects(legacy(),/permisos/);assert.equal(await count(),0);
await assert.rejects(q("insert into cash_closures(company_id,business_date) values($1,$2)",[company,day]),/permission|row-level/);
await asActor(closer);await assert.rejects(open(),/permisos/);await assert.rejects(legacy(),/permisos/);assert.equal(await count(),0);
await asActor(creator);await assert.rejects(open(day,other),/permisos/);
const one=(await open()).rows[0],two=(await open()).rows[0];assert.equal(one.id,two.id);assert.equal(await count(),1);assert.equal(one.status,'ABIERTO');
await db.exec('reset role');
await q("insert into cash_sales(company_id,business_date,payment_method,status,amount_total) values ($1,$2,'EFECTIVO','REGISTRADA',120),($1,$2,'POINT','REGISTRADA',40)",[company,day]);
await q("insert into cash_expenses(company_id,business_date,expense_kind,amount_total) values($1,$2,'CAJA',20)",[company,day]);
await q("insert into cash_adjustments(company_id,business_date,payment_method,signed_amount) values($1,$2,'SERVICIOS_REMITO',-10)",[company,day]);
await asActor(viewer);const view=(await legacy()).rows[0];assert.equal(Number(view.expected_sales_total),0,'viewer legacy path must not recalculate');await assert.rejects(open(),/permisos/);
await asActor(creator);const recalc=(await open()).rows[0];assert.equal(Number(recalc.expected_sales_total),150);assert.equal(Number(recalc.expected_cash_to_render),100);
await asActor(closer);const closed=(await q('select * from public.close_cash_closure($1,$2,$3,$4,$5)',[one.id,100,40,null,'QA close'])).rows[0];assert.equal(closed.status,'CERRADO');assert.equal(Number(closed.cash_difference),0);
await db.exec('reset role');await q("insert into cash_sales(company_id,business_date,payment_method,status,amount_total) values($1,$2,'EFECTIVO','REGISTRADA',500)",[company,day]);
await asActor(creator);const again=(await open()).rows[0];assert.equal(again.id,one.id);assert.equal(again.status,'CERRADO');assert.equal(Number(again.expected_sales_total),150);
await asActor(editor);const editorOpen=(await open('2026-12-27')).rows[0];assert.equal(editorOpen.status,'ABIERTO');
await asActor(viewer);assert.equal(await count(),2);
await db.close();console.log('PASS: readonly, viewer/close-only deny missing, tenant isolation, idempotent open, editor permissions, sale+expense+adjustment totals, close, immutable closed snapshot');
