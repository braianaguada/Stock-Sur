// In-memory PostgreSQL (PGlite). No network, secrets, or staging database.
// Run: PGLITE_MODULE=<path to @electric-sql/pglite/dist/index.js> node scripts/settlements-revision-qa.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const modulePath = process.env.PGLITE_MODULE;
if (!modulePath) throw new Error("PGLITE_MODULE must point to a local PGlite module");
const { PGlite } = await import(pathToFileURL(modulePath).href);
const db = new PGlite();
const alice = "00000000-0000-4000-8000-000000000001";
const viewer = "00000000-0000-4000-8000-000000000002";
const company = "00000000-0000-4000-8000-000000000010";
const other = "00000000-0000-4000-8000-000000000011";
const settlement = "00000000-0000-4000-8000-000000000020";
const foreign = "00000000-0000-4000-8000-000000000021";
let checks = 0;
const check = (test, message) => { assert.ok(test, message); checks++; };
const rejected = async (promise, match) => { await assert.rejects(promise, match); checks++; };
const run = (sql, params = []) => db.query(sql, params);
const actor = id => run("select set_config('request.jwt.claim.sub',$1,false)", [id]);
const snapshot = async (co = company, id = settlement) => (await run("select public.get_settlement_snapshot_v2($1,$2) as v", [co,id])).rows[0].v;
const history = async (co = company, offset = 0, limit = 15) => (await run("select public.list_settlement_history_v2($1,$2,$3) as v", [co,offset,limit])).rows[0].v;
const header = { settlement_date:"2026-12-30", period_from: null, period_to: null, prepared_by_name:"QA responsable", notes:"" };
const save = async (revision, incomes, expenses, removeIn = [], removeOut = [], co = company, id = settlement) => (await run(
  "select public.save_settlement_draft_v2($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::uuid[],$8::uuid[]) as v",
  [co,id,revision,JSON.stringify(header),JSON.stringify(incomes),JSON.stringify(expenses),removeIn,removeOut]
)).rows[0].v;
try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table public.companies(id uuid primary key,status text);
    create table public.permissions(id uuid primary key default gen_random_uuid(),code text unique,module text,action text,description text);
    create table public.roles(id uuid primary key default gen_random_uuid(),code text,scope text);
    create table public.role_permissions(role_id uuid,permission_id uuid,primary key(role_id,permission_id));
    create table public.fixture_grants(actor uuid,company_id uuid,permission text);
    create function public.is_company_member(u uuid,c uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.fixture_grants where actor=u and company_id=c)$$;
    create function public.has_company_permission(u uuid,c uuid,p text) returns boolean language sql stable security definer as $$select exists(select 1 from public.fixture_grants where actor=u and company_id=c and permission=p)$$;
    create function public.update_updated_at_column() returns trigger language plpgsql as $$begin new.updated_at:=now(); return new; end;$$;
    grant usage on schema public,auth to authenticated;
    insert into auth.users values ('${alice}'),('${viewer}');
    insert into public.companies values ('${company}','ACTIVE'),('${other}','ACTIVE');
    insert into public.fixture_grants select '${alice}', '${company}', 'settlements.'||p from unnest(array['view','create','edit','submit','receive','cancel']) p;
    insert into public.fixture_grants values ('${viewer}','${company}','settlements.view'),('${alice}','${other}','settlements.view'),('${alice}','${other}','settlements.create');
  `);
  for (const file of [
    "20260617120000_settlements_base.sql", "20260617130000_settlements_hardening.sql",
    "20260617140000_settlements_created_by_nullable.sql", "20260618120000_save_settlement_draft_rpc.sql",
    "20261230081300_settlement_complete_revision.sql",
  ]) await db.exec(readFileSync("supabase/migrations/" + file, "utf8"));
  await db.exec("grant select,insert,update,delete on public.settlements,public.settlement_income_lines,public.settlement_expense_lines to authenticated");
  await actor(alice);
  await db.exec("set role authenticated");
  check((await history()).total===0, "opening an empty history does not write");
  await run("insert into public.settlements(id,company_id,prepared_by_name) values($1,$2,'QA'),($3,$4,'Other')", [settlement,company,foreign,other]);
  const empty = await snapshot();
  check(empty.incomeLines.length===0 && empty.expenseLines.length===0, "new draft empty");
  check((await history()).total===1, "history company scoped");
  // 1005 existing rows ensure JSON snapshot isn't PostgREST row-capped.
  await run(`insert into public.settlement_income_lines(company_id,settlement_id,line_date,customer_name,concept,cash_amount,other_amount,display_order)
    select $1,$2,date '2026-12-30','QA','Ingreso '||n,1.25,0,n from generate_series(1,1005) n`,[company,settlement]);
  const full=await snapshot();
  check(full.incomeLines.length===1005, "complete snapshot beyond REST limit");
  check((await history()).rows[0].totals.income_total===1256.25, "total from complete set");
  await rejected(save(full.revision,full.incomeLines.slice(0,1000),[]), /lista de ingresos no esta completa/);
  check((await snapshot()).incomeLines.length===1005, "partial replacement rejected, no loss");
  await rejected(save(full.revision,[...full.incomeLines.slice(0,-1),full.incomeLines[0]],[]), /duplicados/);
  const bad=full.incomeLines.map((l,i)=>i===0?{...l,cash_amount:1.234}:l);
  await rejected(save(full.revision,bad,[]), /Importe invalido/);
  const missing=full.incomeLines.map((l,i)=>i===0?{...l,cash_amount:null}:l);
  await rejected(save(full.revision,missing,[]), /Importe invalido/);
  await rejected(save(full.revision,full.incomeLines.map((l,i)=>i===0?{...l,cash_amount:-5}:l),[]), /Importe invalido/);
  await rejected(run("update public.settlement_income_lines set cash_amount='NaN'::numeric where id=$1",[full.incomeLines[0].id]), /Importe invalido/);
  // An external mutation invalidates the snapshot revision without deleting any rows.
  await run("update public.settlement_income_lines set concept='Cambio concurrente' where id=$1",[full.incomeLines[0].id]);
  await rejected(save(full.revision,full.incomeLines,[]), /cambio desde la ultima lectura/);
  let current=await snapshot();
  check(current.incomeLines[0].concept==="Cambio concurrente", "concurrent edit preserved");
  const kept=current.incomeLines.slice(1);
  const removed=current.incomeLines[0].id;
  const expense={id:null,line_date:"2026-12-30",detail:"QA gasto",cash_amount:1234.56,other_amount:12,display_order:1};
  const saved=await save(current.revision,kept,[expense],[removed]);
  check(saved.incomeLines.length===1004 && saved.expenseLines.length===1, "explicit removal and new expense applied");
  check(saved.incomeLines[0].id===kept[0].id && saved.incomeLines[0].created_by===kept[0].created_by, "line identity and origin preserved");
  check(saved.expenseLines[0].cash_amount===1234.56 && saved.expenseLines[0].other_amount===12, "strict amounts stored");
  check((await history()).rows[0].totals.expense_total===1246.56, "history includes both payment methods");
  check((await history(company,1,1)).rows.length===0 && (await history(company,1,1)).total===1,"pagination and total are separate");
  await rejected(save(saved.revision,[],[],[],[],other,settlement), /permisos/);
  await rejected(snapshot(company,foreign), /no encontrada/);
  check(!(await run("select has_function_privilege('authenticated','public.save_settlement_draft(uuid,jsonb,jsonb,jsonb)','EXECUTE') as ok")).rows[0].ok,"legacy unsafe RPC unavailable");
  const t=(rev,action,receiver=null)=>run("select public.transition_settlement_v2($1,$2,$3,$4,$5) as v",[company,settlement,rev,action,receiver]);
  await rejected(t(full.revision,"submit"), /cambio desde la ultima lectura/);
  current=(await t(saved.revision,"submit")).rows[0].v;
  check(current.settlement.status==="SUBMITTED" && current.settlement.settlement_number===1,"presented exactly once and numbered");
  await rejected(save(current.revision,current.incomeLines,current.expenseLines), /Solo los borradores/);
  await rejected(t(current.revision,"receive",""), /indicar quien recibio/);
  current=(await t(current.revision,"receive","QA receptor")).rows[0].v;
  check(current.settlement.status==="RECEIVED" && current.settlement.received_by_name==="QA receptor","received with responsible");
  await actor(viewer);
  check((await history()).total===1,"viewer can read");
  await rejected(t(current.revision,"cancel"), /permisos/);
  await rejected(save(current.revision,current.incomeLines,current.expenseLines), /permisos/);
  await rejected(history(other), /permisos/);
  await actor(alice);
  current=(await t(current.revision,"cancel")).rows[0].v;
  check(current.settlement.status==="CANCELLED" && current.incomeLines.length===1004,"cancel retains history and details");
  console.log("PASS",checks,"synthetic settlement checks; no remote database used.");
} finally { await db.close(); }
