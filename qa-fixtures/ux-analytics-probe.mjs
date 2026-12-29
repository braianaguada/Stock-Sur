// Run only against an isolated PGlite instance, not a Supabase server.
// PGLITE_MODULE points to a separately installed npm package (no prod dependencies introduced).
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
const db = new PGlite();
const companyA = "10000000-0000-4000-8000-000000000001";
const companyB = "10000000-0000-4000-8000-000000000002";
const admin = "20000000-0000-4000-8000-000000000001";
const operator = "20000000-0000-4000-8000-000000000002";
const other = "20000000-0000-4000-8000-000000000003";
await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create table public.companies (id uuid primary key, active boolean not null default true);
  insert into public.companies(id) values ('${companyA}'),('${companyB}');
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('fixture.uid',true),'')::uuid;
  $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('fixture.jwt',true),''),'{}')::jsonb;
  $$;
  create function public.is_company_operable(p_company uuid) returns boolean language sql stable as $$
    select active from public.companies where id=p_company;
  $$;
  create function public.is_company_member(p_user uuid,p_company uuid) returns boolean language sql stable as $$
    select (p_company='${companyA}'::uuid and p_user in ('${admin}','${operator}'))
        or (p_company='${companyB}'::uuid and p_user='${other}'::uuid);
  $$;
  create function public.has_company_permission(p_user uuid,p_company uuid,p_perm text) returns boolean language sql stable as $$
    select case when p_user='${operator}'::uuid then null else p_perm='settings.manage' and ((p_user='${admin}' and p_company='${companyA}') or (p_user='${other}' and p_company='${companyB}')) end;
  $$;
  grant usage on schema public,auth to authenticated,anon;
`);
await db.exec(await fs.readFile(new URL("../supabase/migrations/20261229030000_ux_analytics_pilot.sql",import.meta.url),"utf8"));
const identity = async (user, jwt = "{}") => {
  await db.exec("reset role");
  await db.query("select set_config('fixture.uid',$1,false),set_config('fixture.jwt',$2,false)", [user,jwt]);
  await db.exec("set role authenticated");
};
const state = async (company) => (await db.query("select public.ux_analytics_state($1) as s",[company])).rows[0].s;
const enable = async (company, on) => (await db.query("select public.ux_analytics_set_enabled($1,$2) as s",[company,on])).rows[0].s;
const events = [{route:"items",control:"page",kind:"view",viewport:"wide",cell:-1},{route:"items",control:"items.save",kind:"click",viewport:"wide",cell:14}];
const record = async (company, gen, list) => (await db.query("select public.ux_analytics_record($1,$2,$3::jsonb) as ok",[company,gen,JSON.stringify(list)])).rows[0].ok;
const summary = async (company) => (await db.query("select public.ux_analytics_summary($1,'items','wide',30) as s",[company])).rows[0].s;
await identity(admin);
assert.deepEqual(await state(companyA), {available:false,enabled:false,generation:0});
await assert.rejects(enable(companyA,true),/Piloto no habilitado/);
assert.equal(await record(companyA,0,events),false);
await db.exec("reset role; update public.ux_analytics_rollout set ready=true");
await identity(admin);
assert.deepEqual(await state(companyA), {available:true,enabled:false,generation:0});
const enabled = await enable(companyA,true);
assert.equal(enabled.enabled,true);
await identity(operator);
assert.equal(await state(companyA).then(s=>s.enabled),true);
await assert.rejects(enable(companyA,true),/Acceso denegado/);
await assert.rejects(summary(companyA),/Acceso denegado/);
assert.equal(await record(companyA,enabled.generation,events),true);
assert.equal(await record(companyA,enabled.generation,events),true);
await assert.rejects(record(companyA,enabled.generation,[...events,{...events[1],value:"PII"}]),/Medición inválida/);
await assert.rejects(record(companyA,enabled.generation,[{...events[1],control:"customer-Amanda-123"}]),/Medición inválida/);
await assert.rejects(record(companyA,enabled.generation,[{...events[1],route:"public/document/secret"}]),/Medición inválida/);
await assert.rejects(record(companyA,enabled.generation,Array.from({length:21},()=>events[0])),/Medición inválida/);
await assert.rejects(db.query("select * from public.ux_analytics_daily"),/permission denied/);
await assert.rejects(state(companyB),/Acceso denegado/);
await assert.rejects(record(companyB,enabled.generation,events),/Acceso denegado/);
await db.exec("reset role");
await db.query("update public.companies set active=false where id=$1",[companyA]);
await identity(operator);
await assert.rejects(record(companyA,enabled.generation,events),/Acceso denegado/);
await db.exec("reset role");
await db.query("update public.companies set active=true where id=$1",[companyA]);
await identity(operator,'{"is_impersonation":true}');
await assert.rejects(record(companyA,enabled.generation,events),/Acceso denegado/);
await identity(admin);
assert.equal((await summary(companyA)).find(r=>r.control==="page").count,2);
assert.equal((await summary(companyA)).find(r=>r.control==="items.save").count,2);
await db.exec("reset role");
await db.query("insert into public.ux_analytics_daily values ($1,current_date-45,'items','page','view','wide',-1,999)",[companyA]);
await db.query("select public.ux_analytics_purge_expired()");
assert.equal((await db.query("select count(*)::int as n from public.ux_analytics_daily where count=999")).rows[0].n,0);
await db.exec("set role authenticated");
assert.equal(await enable(companyA,false).then(s=>s.enabled),false);
assert.deepEqual(await summary(companyA),[]);
const enabledAgain=await enable(companyA,true);
assert.notEqual(enabledAgain.generation,enabled.generation);
assert.equal(await record(companyA,enabled.generation,events),false);
await identity(other);
assert.deepEqual(await summary(companyB),[]);
await assert.rejects(summary(companyA),/Acceso denegado/);
await db.exec("reset role; set role anon");
await assert.rejects(state(companyA),/permission denied/);
await db.close();
console.log("UX analytics SQL synthetic fixture: rollout gate, roles, cross-tenant, impersonation, closed payload, atomic invalid batch, aggregates, purge, disable and generation PASS.");
