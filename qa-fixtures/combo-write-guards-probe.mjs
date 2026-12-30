import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
const db = new PGlite(); // Synthetic in-memory database. No remote connection.
const a="00000000-0000-0000-0000-00000000000a", b="00000000-0000-0000-0000-00000000000b";
const editor="00000000-0000-0000-0000-000000000001", viewer="00000000-0000-0000-0000-000000000002", sales="00000000-0000-0000-0000-000000000003", member="00000000-0000-0000-0000-000000000004", foreignActor="00000000-0000-0000-0000-000000000005";
const i1="00000000-0000-0000-0000-000000000011", i2="00000000-0000-0000-0000-000000000012", i3="00000000-0000-0000-0000-000000000013", foreign="00000000-0000-0000-0000-000000000014";
const line = (item_id,quantity,notes=null)=>({item_id,quantity,notes});
try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('qa.actor',true),'')::uuid $$;
    create table companies(id uuid primary key);
    create table items(id uuid primary key, company_id uuid not null references companies(id), is_active boolean not null default true);
    create table memberships(actor uuid, company_id uuid, can_view boolean,can_edit boolean,can_docs boolean);
    create function is_company_member(user_id uuid,tenant uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from memberships where actor=user_id and company_id=tenant) $$;
    create function has_company_permission(user_id uuid,tenant uuid,permission text) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from memberships where actor=user_id and company_id=tenant and case when permission='stock.view' then can_view when permission='stock.edit' then can_edit when permission in ('documents.create','documents.edit','documents.view') then can_docs else false end) $$;
    insert into auth.users values ('${editor}'),('${viewer}'),('${sales}'),('${member}'),('${foreignActor}');
    insert into companies values ('${a}'),('${b}');
    insert into memberships values ('${editor}','${a}',true,true,false), ('${viewer}','${a}',true,false,false), ('${sales}','${a}',false,false,true), ('${member}','${a}',false,false,false), ('${foreignActor}','${b}',true,true,false);
    insert into items values ('${i1}','${a}',true),('${i2}','${a}',true),('${i3}','${a}',false),('${foreign}','${b}',true);
  `);
  await db.exec(readFileSync("supabase/migrations/20260508150000_product_combos.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20260508170000_product_combos_rpc.sql","utf8"));
  await db.exec("grant select,insert,update,delete on public.product_combos,public.product_combo_lines to authenticated; grant select on public.items to authenticated;");
  await db.exec(readFileSync("supabase/migrations/20261230081100_product_combo_write_guards.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20261230081110_idempotent_combo_creation.sql","utf8"));
  async function actor(id) { await db.exec("reset role"); await db.query("select set_config('qa.actor',$1,false)",[id]); await db.exec("set role authenticated"); }
  async function catalog(company=a,all=true) { return (await db.query("select public.get_product_combo_catalog_v2($1,$2) as data",[company,all])).rows[0].data; }
  async function attempt(company,request,name,desc,lines,cancel=false) { return (await db.query("select public.create_product_combo_atomic_v3($1,$2,$3,$4,true,$5::jsonb,$6) as result",[company,request,name,desc,JSON.stringify(lines),cancel])).rows[0].result; }
  async function create(company,name,desc,lines) { const r=await attempt(company,randomUUID(),name,desc,lines); assert.equal(r.state,"CREATED"); return r.comboId; }
  async function save(company,id,name,desc,lines,revision,ids,active=true) { return (await db.query("select public.upsert_product_combo_with_lines_v2($1,$2,$3,$4,$5,$6::jsonb,$7,$8::uuid[]) as id",[company,id,name,desc,active,JSON.stringify(lines),revision,ids])).rows[0].id; }
  async function toggle(company,id,active,revision) {return db.query("select public.set_product_combo_active_v2($1,$2,$3,$4)",[company,id,active,revision]);}
  await actor(editor);
  const request=randomUUID(), originalLines=[line(i1,2,"Nota 1"),line(i2,3,"Nota 2")];
  const created=await attempt(a,request,"Combo original","Descripción histórica",originalLines);
  assert.equal(created.state,"CREATED"); const id=created.comboId;
  // Simulate that the first response never arrived: replay exact payload.
  assert.deepEqual(await attempt(a,request,"Combo original","Descripción histórica",originalLines),created);
  assert.deepEqual(await attempt(a,request,"Combo original","Descripción histórica",originalLines,true),created);
  await assert.rejects(attempt(a,request,"Otro nombre","Descripción histórica",originalLines),/datos diferentes/);
  const cancelId=randomUUID();
  const cancelled=await attempt(a,cancelId,"Pendiente sin guardar",null,[line(i1,1)],true);
  assert.deepEqual(cancelled,{state:"CANCELLED",comboId:null});
  // A delayed request after cancellation cannot create a second combo.
  assert.deepEqual(await attempt(a,cancelId,"Pendiente sin guardar",null,[line(i1,1)]),cancelled);
  await assert.rejects(db.query("select public.upsert_product_combo_with_lines_v2($1,null,'Viejo',null,true,$2::jsonb,null,'{}')",[a,JSON.stringify([line(i1,1)])]),/creación identificada/);
  await assert.rejects(db.query("select public._upsert_product_combo_with_lines_impl($1,null,'Interno',null,true,$2::jsonb,null,'{}')",[a,JSON.stringify([line(i1,1)])]),/permission denied/);
  await assert.rejects(db.query("select * from public.product_combo_create_requests"),/permission denied/);
  const initial=await catalog();
  assert.equal(initial.comboCount,1);assert.equal(initial.lineCount,2);
  const version=initial.combos[0].updated_at, ids=initial.lines.map(l=>l.id);
  // A partial snapshot (even with the correct header revision) cannot replace all lines.
  await assert.rejects(save(a,id,"Nombre parcial",null,[line(i1,7)],version,[ids[0]]),/no se cargaron completos/);
  assert.deepEqual(await catalog(),initial);
  // Existing descriptions and individual line IDs/notes survive a rename.
  await save(a,id,"Renombrado",initial.combos[0].description,[line(i1,2,"Nota 1"),line(i2,3,"Nota 2")],version,ids);
  const renamed=await catalog();
  assert.equal(renamed.combos[0].description,"Descripción histórica");
  assert.deepEqual(renamed.lines,initial.lines);
  assert.notEqual(renamed.combos[0].updated_at,version);
  await assert.rejects(save(a,id,"Obsoleto","x",[line(i1,9)],version,ids),/cambió/);
  await assert.rejects(toggle(a,id,false,version),/cambió/);
  await assert.rejects(save(a,id,"No","No",[line(foreign,1)],renamed.combos[0].updated_at,ids),/otra empresa/);
  assert.deepEqual(await catalog(),renamed);
  await assert.rejects(create(a,"Inválido",null,[line(i3,1)]),/inactivo/);
  await assert.rejects(create(a,"Inválido",null,[line(i1,0)]),/mayor a cero/);
  await assert.rejects(create(a,"Inválido",null,[line(i1,"NaN")]),/finita/);
  await assert.rejects(create(a,"Duplicado",null,[line(i1,1),line(i1,2)]),/repetir/);
  assert.equal((await catalog()).comboCount,1);
  await actor(viewer);
  assert.equal((await catalog()).lineCount,2);
  await assert.rejects(create(a,"Prohibido",null,[line(i1,1)]),/permiso/);
  await assert.rejects(toggle(a,id,false,renamed.combos[0].updated_at),/permiso/);
  await assert.rejects(db.query("update public.product_combos set name='No' where id=$1",[id]),/permission denied/);
  await assert.rejects(db.query("delete from public.product_combo_lines where combo_id=$1",[id]),/permission denied/);
  await assert.rejects(db.query("select public.upsert_product_combo_with_lines($1,null,'Viejo',null,true,$2::jsonb)",[a,JSON.stringify([line(i1,1)])]),/permission denied/);
  await actor(member);
  assert.equal((await db.query("select id from public.product_combos")).rows.length,0);
  assert.equal((await db.query("select id from public.product_combo_lines")).rows.length,0);
  await assert.rejects(catalog(),/permiso/);
  await actor(sales);
  assert.equal((await catalog(a,false)).lineCount,2);
  await assert.rejects(catalog(a,true),/permiso/);
  await assert.rejects(create(a,"Prohibido",null,[line(i1,1)]),/permiso/);
  await actor(foreignActor);
  assert.equal((await db.query("select id from public.product_combos where company_id=$1",[a])).rows.length,0);
  await assert.rejects(catalog(a,false),/permiso/);
  await assert.rejects(save(b,id,"Otra empresa",null,[line(foreign,1)],renamed.combos[0].updated_at,ids),/otra empresa|no existe/);
  await actor(editor);
  await toggle(a,id,false,renamed.combos[0].updated_at);
  const inactive=await catalog();
  assert.equal(inactive.combos[0].is_active,false);assert.deepEqual(inactive.lines,initial.lines);
  await actor(sales);
  assert.equal((await catalog(a,false)).comboCount,0);
  assert.equal((await db.query("select id from public.product_combo_lines where combo_id=$1",[id])).rows.length,0);

  // Seed an intentionally large combo to reproduce the original API cap.
  await db.exec("reset role");
  const large=(await db.query("insert into product_combos(company_id,name,is_active) values ($1,'Extenso',true) returning id",[a])).rows[0].id;
  await db.query("with items_inserted as (insert into items(id,company_id,is_active) select gen_random_uuid(),$1,true from generate_series(1,1001) returning id) insert into product_combo_lines(combo_id,item_id,quantity,line_order) select $2,id,1,row_number() over(order by id) from items_inserted",[a,large]);
  await actor(sales);
  const snapshot=await catalog(a,false);
  assert.equal(snapshot.comboCount,1);assert.equal(snapshot.lineCount,1001);assert.equal(snapshot.lines.length,1001);
  await actor(editor);
  const complete=await catalog();
  const full=complete.lines.filter(l=>l.combo_id===large);
  const header=complete.combos.find(c=>c.id===large);
  await assert.rejects(save(a,large,"Truncado",null,full.slice(0,1000),header.updated_at,full.slice(0,1000).map(l=>l.id)),/no se cargaron completos/);
  assert.equal((await catalog()).lineCount,1003);
  console.log("PASS exact combo migrations: same-attempt replay and cancel tombstone, mismatch blocked, private receipts denied; stock edit/view; sales active-only; restricted and cross-tenant; legacy/direct write denied; stale/version/partial rejection; preserved description/notes/IDs; atomic status; 1001-line snapshot.");
} finally { await db.close(); }
