const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
import fs from "node:fs";
import assert from "node:assert/strict";
const db=new PGlite();
const C="10000000-0000-4000-8000-000000000001",D="10000000-0000-4000-8000-000000000002";
const u="10000000-0000-4000-8000-000000000003";
const ids=(n)=>"20000000-0000-4000-8000-"+String(n).padStart(12,"0");
await db.exec(`
create schema auth; create role anon; create role authenticated;
create function auth.uid() returns uuid language sql stable as $$ select '${u}'::uuid $$;
create function public.is_company_operable(uuid) returns boolean language sql as $$ select $1='${C}'::uuid $$;
create function public.is_company_member(uuid,uuid) returns boolean language sql as $$ select $2='${C}'::uuid $$;
create function public.has_company_permission(uuid,uuid,text) returns boolean language sql as $$ select coalesce(current_setting('app.allow_cost',true),'yes')='yes' $$;
create function public.register_item_stock_entry_atomic(uuid,uuid,uuid,numeric) returns void language sql as $$ select $$;
create function public.register_item_stock_entry_atomic_v2(uuid,uuid,uuid,numeric,numeric,uuid,boolean) returns void language sql as $$ select $$;
create type public.movement_type as enum (\u0027IN\u0027,\u0027OUT\u0027,\u0027ADJUSTMENT\u0027);
create function public.register_manual_stock_movement_atomic(uuid,uuid,uuid,public.movement_type,numeric,text,numeric,text) returns void language sql as $$ select $$;
create table public.documents(id uuid primary key, company_id uuid not null, doc_type text, status text, origin_document_id uuid);
create table public.document_lines(id uuid primary key, document_id uuid, item_id uuid, quantity numeric);
create table public.stock_movements(id uuid primary key, company_id uuid,item_id uuid,cost_document_id uuid,cost_is_cancellation boolean default false);
create table public.stock_cost_lots(id uuid primary key,company_id uuid,item_id uuid,unit_cost_ars numeric);
create table public.stock_cost_allocations(id uuid primary key,movement_id uuid,company_id uuid,item_id uuid,lot_id uuid,quantity numeric,manual_cost_revision_id uuid,manual_unit_cost_snapshot numeric);
`);
const migration=fs.readFileSync(process.argv[2]??"supabase/migrations/20261230081500_material_cost_coverage_and_capabilities.sql","utf8");await db.exec(migration);
const insert=async(sql,args)=>db.query(sql,args);
async function doc(n,kind,status,origin=null,c=C){await insert("insert into documents values($1,$2,$3,$4,$5)",[ids(n),c,kind,status,origin?ids(origin):null]);}
async function line(n,doc,item,qty){await insert("insert into document_lines values($1,$2,$3,$4)",[ids(n),ids(doc),ids(item),qty]);}
async function lot(n,item,unit,c=C){await insert("insert into stock_cost_lots values($1,$2,$3,$4)",[ids(n),c,ids(item),unit]);}
async function movement(n,doc,item,c=C,cancel=false){await insert("insert into stock_movements values($1,$2,$3,$4,$5)",[ids(n),c,ids(item),ids(doc),cancel]);}
async function alloc(n,mov,item,lot,qty,revision=null,cost=null,c=C){await insert("insert into stock_cost_allocations values($1,$2,$3,$4,$5,$6,$7,$8)",[ids(n),ids(mov),c,ids(item),ids(lot),qty,revision?ids(revision):null,cost]);}
await doc(1,"REMITO","EMITIDO");await line(25,1,99,500);await line(26,1,99,50);
await lot(101,99,1000);await lot(102,99,1200);await movement(200,1,99);await alloc(300,200,99,101,-500);await alloc(301,200,99,102,-50);
await doc(2,"REMITO_DEVOLUCION","EMITIDO",1);await line(27,2,99,50);await movement(201,2,99);await alloc(302,201,99,102,50);
await doc(3,"REMITO","BORRADOR");await line(28,3,99,100);
await doc(4,"REMITO","EMITIDO");await line(29,4,98,5);await lot(103,98,null);await movement(202,4,98);await alloc(303,202,98,103,-5);
await doc(5,"REMITO","EMITIDO");await line(30,5,97,1);await lot(104,97,0);await movement(203,5,97);await alloc(304,203,97,104,-1);
await doc(6,"REMITO","EMITIDO");await line(31,6,99,4); // no movements
await doc(7,"REMITO","EMITIDO",null,D);await line(32,7,99,1);
await doc(8,"REMITO","EMITIDO");await line(33,8,99,2);await movement(204,8,99);await alloc(305,204,99,102,-2,3000,null); // estimated revision, unknown
await doc(9,"REMITO","EMITIDO");await line(34,9,99,2);await movement(205,9,99);await alloc(306,205,99,102,-2,3001,1100);
const fetch=async(list,returns=false,c=C)=>(await db.query("select get_document_material_cost_coverage($1,$2,$3) v",[c,list.map(ids),returns])).rows[0].v;
let r=await fetch([1]);assert.deepEqual(r,[{document_id:ids(1),known_cost:560000,known_groups:1,total_groups:1}]);
r=await fetch([1],true);assert.equal(r[0].known_cost,500000);assert.equal(r[0].known_groups,2);assert.equal(r[0].total_groups,2);
r=await fetch([2,3,4,5,6,7,8,9]);assert.deepEqual(r.map(x=>[x.document_id,x.known_cost,x.known_groups,x.total_groups]),[[2,60000,1,1],[4,0,0,1],[5,0,1,1],[6,0,0,1],[8,0,0,1],[9,2200,1,1]].map(([n,...rest])=>[ids(n),...rest]));
await assert.rejects(fetch([7],false,D),/Sin permiso/);
await db.exec("set app.allow_cost='no'");await assert.rejects(fetch([1]),/Sin permiso/);
await db.exec("set app.allow_cost='yes'");
assert.deepEqual((await db.query("select stock_entry_capabilities($1) v",[C])).rows[0].v,{legacy:true,v2:true,manual:true});
await db.exec("drop function public.register_item_stock_entry_atomic_v2(uuid,uuid,uuid,numeric,numeric,uuid,boolean)");
assert.deepEqual((await db.query("select stock_entry_capabilities($1) v",[C])).rows[0].v,{legacy:true,v2:false,manual:true});
console.log("PASS: synthetic FIFO 550m = $560000; 50m return = $60000; grouped duplicates, unknown/zero, missing movements, cross-tenant, estimated revision, permission, absent v2 capability.");
await db.close();
