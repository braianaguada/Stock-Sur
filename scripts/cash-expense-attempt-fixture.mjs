// Synthetic, isolated PostgreSQL/PGlite fixture. No external DB or credentials.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const {PGlite}=await import(process.env.PGLITE_MODULE ? pathToFileURL(process.env.PGLITE_MODULE).href : "@electric-sql/pglite");
const db=new PGlite();
const uid=(n)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const company=uid(1),other=uid(2),paused=uid(3),actor=uid(4),peer=uid(5),viewer=uid(6),outsider=uid(7),day="2026-12-30";
await db.exec(`
create role anon; create role authenticated;
create schema auth; grant usage on schema public,auth to authenticated,anon;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table public.companies(id uuid primary key, status text);
create table public.fixture_permissions(actor uuid, company uuid, permission text);
create function public.is_company_operable(c uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from public.companies where id=c and status='ACTIVE') $$;
create function public.is_company_member(a uuid,c uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from public.fixture_permissions where actor=a and company=c) $$;
create function public.has_company_permission(a uuid,c uuid,p text) returns boolean language sql stable security definer as $$ select exists(select 1 from public.fixture_permissions where actor=a and company=c and permission=p) $$;
create type public.cash_closure_status as enum('ABIERTO','CERRADO');
create type public.cash_expense_kind as enum('CAJA','CUENTA_CORRIENTE');
create table public.cash_closures(id uuid primary key default gen_random_uuid(),company_id uuid,business_date date,status public.cash_closure_status, unique(company_id,business_date));
create table public.cash_expenses(id uuid primary key default gen_random_uuid(),company_id uuid not null,business_date date not null,
 spent_at timestamptz not null,expense_kind public.cash_expense_kind not null,category text not null,amount_total numeric(14,2) not null check(amount_total>0),
 description text not null check(nullif(btrim(description),'') is not null),has_receipt boolean not null,receipt_reference text,notes text,created_by uuid not null,cancelled_at timestamptz);
create table public.fixture_cash_events(expense_id uuid);
create function public.fixture_log() returns trigger language plpgsql as $$ begin if new.description='QA trigger failure' then raise exception 'QA trigger failed'; end if; insert into public.fixture_cash_events values(new.id); return new; end $$;
create trigger fixture_log after insert on public.cash_expenses for each row execute function public.fixture_log();
insert into public.companies values ('${company}','ACTIVE'),('${other}','ACTIVE'),('${paused}','PAUSED');
insert into fixture_permissions select '${actor}','${company}',p from unnest(array['cash.view','cash.create']) p;
insert into fixture_permissions select '${peer}','${company}',p from unnest(array['cash.view','cash.edit']) p;
insert into fixture_permissions select '${actor}','${other}',p from unnest(array['cash.view','cash.create']) p;
insert into fixture_permissions select '${actor}','${paused}',p from unnest(array['cash.view','cash.create']) p;
insert into fixture_permissions values ('${viewer}','${company}','cash.view'),('${outsider}','${other}','cash.view');
insert into public.cash_closures(company_id,business_date,status) values ('${company}','${day}','ABIERTO'),('${other}','${day}','ABIERTO'),('${paused}','${day}','ABIERTO');
`);
await db.exec(readFileSync(new URL("../supabase/migrations/20261230081000_cash_expense_attempts.sql",import.meta.url),"utf8"));
async function auth(a){await db.exec("reset role; set request.jwt.claim.sub to '"+a+"'; set role authenticated;");}
async function register(op,{co=company,date=day,amount=1250,description="Gasto QA",kind="CAJA",category="OTROS",hasReceipt=false,receipt=null,notes=null}={}){
 const {rows}=await db.query("select public.register_cash_expense_atomic($1::uuid,$2::uuid,$3::date,$4::public.cash_expense_kind,$5::text,$6::numeric,$7::text,$8::boolean,$9::text,$10::text) as result",[co,op,date,kind,category,amount,description,hasReceipt,receipt,notes]);return rows[0].result;
}
async function verify(op,co=company){const {rows}=await db.query("select public.verify_cash_expense_attempt($1::uuid,$2::uuid) as result",[co,op]);return rows[0].result;}
async function counts(){await db.exec("reset role");return (await db.query("select (select count(*)::int from cash_expenses) as expenses,(select count(*)::int from fixture_cash_events) as events,(select count(*)::int from cash_expense_attempts) as attempts")).rows[0];}
await auth(actor); assert.equal(await verify(uid(20)),null);
const original=await register(uid(20),{description:" Gasto QA ",hasReceipt:true,receipt:" T-1 ",notes:" Nota "});
assert.equal(original.status,"REGISTERED");assert.equal(original.actor_id,actor);assert.equal(original.request_payload.amount_total,1250);assert.equal(original.request_payload.description,"Gasto QA");assert.equal(original.request_payload.receipt_reference,"T-1");
assert.deepEqual(await verify(uid(20)),original);
assert.deepEqual(await register(uid(20),{hasReceipt:true,receipt:"T-1",notes:"Nota"}),original);
await assert.rejects(register(uid(20),{amount:1300}),/incompatible/);
await assert.rejects(register(uid(20),{co:other}),/incompatible/);
assert.equal(await verify(uid(20),other),null);
await assert.rejects(register(uid(21),{amount:"1.001"}),/invalidos/);
await assert.rejects(register(uid(21),{amount:"NaN"}),/invalidos/);
await assert.rejects(register(uid(21),{amount:0}),/invalidos/);
await assert.rejects(register(uid(21),{date:"2026-12-28"}),/no esta abierta/);
await assert.rejects(register(uid(21),{co:paused}),/Sin permiso/);
await assert.rejects(register(uid(21),{description:"QA trigger failure"}),/QA trigger failed/);
assert.equal(await verify(uid(21)),null);
assert.deepEqual(await counts(),{expenses:1,events:1,attempts:1});
await auth(peer); assert.equal(await verify(uid(20)),null); await assert.rejects(register(uid(20)),/incompatible/);
const second=await register(uid(22),{kind:"CUENTA_CORRIENTE",amount:10.25});assert.equal(second.status,"REGISTERED");
await auth(viewer);assert.equal(await verify(uid(20)),null);await assert.rejects(register(uid(23)),/Sin permiso/);
await auth(outsider);await assert.rejects(verify(uid(20)),/Sin permiso/);
await db.exec("reset role; set role anon");await assert.rejects(verify(uid(20)),/permission denied/);await assert.rejects(register(uid(23)),/permission denied/);
await auth(actor);await assert.rejects(db.query("select * from public.cash_expense_attempts"),/permission denied/);
await db.exec("reset role; update public.cash_closures set status='CERRADO' where company_id='"+company+"'");
await auth(actor);assert.deepEqual(await verify(uid(20)),original);assert.deepEqual(await register(uid(20),{hasReceipt:true,receipt:"T-1",notes:"Nota"}),original);
await assert.rejects(register(uid(24)),/no esta abierta/);
await db.exec("reset role; update public.cash_expenses set cancelled_at=now(),notes='Anulado luego' where id='"+original.expense_id+"'");
await auth(actor);assert.equal((await verify(uid(20))).status,"CANCELLED");assert.equal((await register(uid(20),{hasReceipt:true,receipt:"T-1",notes:"Nota"})).status,"CANCELLED");
await db.exec("reset role; delete from public.cash_expenses where id='"+original.expense_id+"'");
await auth(actor);assert.equal((await verify(uid(20))).status,"MISSING");assert.equal((await register(uid(20),{hasReceipt:true,receipt:"T-1",notes:"Nota"})).status,"MISSING");
assert.deepEqual(await counts(),{expenses:1,events:2,attempts:2});
await db.close();console.log("PASS: cash expense atomic receipt, replay, exact payload, permissions, closed-day verification, cancelled/deleted result, two distinct writes/events; zero external DB access.");
