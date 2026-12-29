import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
const db = new PGlite(); // In-memory synthetic database: no connection string and no external DB.
const a="00000000-0000-0000-0000-00000000000a", b="00000000-0000-0000-0000-00000000000b";
const actor="00000000-0000-0000-0000-000000000001", reader="00000000-0000-0000-0000-000000000002";
const item="00000000-0000-0000-0000-000000000010", neg="00000000-0000-0000-0000-000000000011", opening="00000000-0000-0000-0000-000000000012", openingNeg="00000000-0000-0000-0000-000000000013", foreign="00000000-0000-0000-0000-000000000014";
const doc="00000000-0000-0000-0000-000000000020", returned="00000000-0000-0000-0000-000000000021";
const source=readFileSync("supabase/migrations/20261027120000_stock_purchase_lots.sql","utf8");
const delta=readFileSync("supabase/migrations/20261015160000_items_server_pagination.sql","utf8").split("-- Shared sign convention for stock summaries and catalog filters.")[1].split("-- Keep natural item search")[0];
await db.exec(`
create role anon; create role authenticated;
create schema auth; grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('qa.actor',true),'')::uuid $$;
create table companies(id uuid primary key,status text);
create table items(id uuid primary key,company_id uuid not null references companies(id));
create table documents(id uuid primary key,company_id uuid not null references companies(id),doc_type text,status text,origin_document_id uuid);
create table memberships(actor uuid,company_id uuid,can_view boolean,can_edit boolean);
create function is_company_member(user_id uuid,tenant uuid) returns boolean language sql stable as $$ select exists(select 1 from memberships where actor=user_id and company_id=tenant) $$;
create function has_company_permission(user_id uuid,tenant uuid,permission text) returns boolean language sql stable as $$ select exists(select 1 from memberships where actor=user_id and company_id=tenant and case when permission='stock.view' then can_view when permission='stock.edit' then can_edit else false end) $$;
create function get_user_company_ids(user_id uuid) returns setof uuid language sql stable as $$ select company_id from memberships where actor=user_id $$;
create table stock_movements(id uuid primary key default gen_random_uuid(),company_id uuid not null references companies(id),item_id uuid not null references items(id),type text not null,quantity numeric not null,reference text,notes text,created_by uuid,created_at timestamptz default clock_timestamp());
grant select on companies,items,memberships,documents to authenticated;
grant select,insert,update,delete on stock_movements to authenticated;
alter table stock_movements enable row level security;
create policy stock_movements_read_company_member on stock_movements for select to authenticated using (is_company_member(auth.uid(),company_id) and has_company_permission(auth.uid(),company_id,'stock.view'));
create policy stock_movements_insert_company_member on stock_movements for insert to authenticated with check (company_id in (select get_user_company_ids(auth.uid())) and (created_by=auth.uid() or created_by is null) and exists(select 1 from items i where i.id=item_id and i.company_id=stock_movements.company_id) and has_company_permission(auth.uid(),company_id,'stock.edit'));
${delta}
insert into companies values ('${a}','ACTIVE'),('${b}','ACTIVE');
insert into memberships values ('${actor}','${a}',true,true),('${reader}','${a}',true,false);
insert into items values ('${item}','${a}'),('${neg}','${a}'),('${opening}','${a}'),('${openingNeg}','${a}'),('${foreign}','${b}');
insert into documents values ('${doc}','${a}','REMITO','EMITIDO',null),('${returned}','${a}','REMITO_DEVOLUCION','EMITIDO','${doc}');
insert into stock_movements(company_id,item_id,type,quantity) values ('${a}','${opening}','IN',4),('${a}','${openingNeg}','OUT',2);
`);
// Execute exact existing migration's lot schema, trigger, immutable guard and read RPC.
// Do not execute document workflow functions: they require full document/cash schema.
const lotSql=source.split("-- Document functions follow below, preserving cash/accounting behavior.")[0];
await db.exec(lotSql+"\ncommit;");
const move=async (product,type,qty,cost=null,document=null,cancellation=false,supplier=null)=>db.query(
  "insert into stock_movements(company_id,item_id,type,quantity,unit_cost_ars,cost_document_id,cost_is_cancellation,purchase_supplier,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
  [a,product,type,qty,cost,document,cancellation,supplier,actor]);
const balances=async product=>(await db.query("select l.kind,l.unit_cost_ars::float8 cost,sum(x.quantity)::float8 remaining from stock_cost_lots l join stock_cost_allocations x on x.lot_id=l.id where l.company_id=$1 and l.item_id=$2 group by l.id order by l.acquired_at,l.id",[a,product])).rows;
const reconcile=async product=>{
 const r=await db.query("select (select coalesce(sum(stock_quantity_delta(type,quantity)),0) from stock_movements where company_id=$1 and item_id=$2)::float8 movement,(select coalesce(sum(quantity),0) from stock_cost_allocations where company_id=$1 and item_id=$2)::float8 allocated",[a,product]);assert.equal(r.rows[0].movement,r.rows[0].allocated);
};
assert.deepEqual(await balances(opening),[{kind:"OPENING",cost:null,remaining:4}]);
assert.deepEqual(await balances(openingNeg),[{kind:"OPENING",cost:null,remaining:-2}]);
await move(item,"IN",10,550,null,false,"Proveedor A");await move(item,"IN",10,450,null,false,"Proveedor B");
await move(item,"OUT",12,null,doc);assert.deepEqual(await balances(item),[{kind:"PURCHASE",cost:550,remaining:0},{kind:"PURCHASE",cost:450,remaining:8}]);await reconcile(item);
await move(item,"IN",3,null,returned);assert.deepEqual((await balances(item)).map(x=>x.remaining),[3,8]);await reconcile(item);
await assert.rejects(move(item,"IN",12,null,doc,true),/Anula primero/);
await move(item,"OUT",3,null,returned,true);await db.query("update documents set status='ANULADO' where id=$1",[returned]);assert.deepEqual((await balances(item)).map(x=>x.remaining),[0,8]);
await move(item,"IN",12,null,doc,true);assert.deepEqual((await balances(item)).map(x=>x.remaining),[10,10]);await reconcile(item);
await move(neg,"OUT",3);await reconcile(neg);await move(neg,"IN",5,400);await reconcile(neg);
assert.deepEqual(await balances(neg),[{kind:"SHORTAGE",cost:null,remaining:0},{kind:"PURCHASE",cost:400,remaining:2}]);
await move(neg,"ADJUSTMENT",-4);await reconcile(neg);
await move(neg,"IN",1);await reconcile(neg);
assert.equal((await balances(neg)).reduce((n,x)=>n+x.remaining,0),-1);
await move(openingNeg,"IN",3,0);await reconcile(openingNeg);assert.deepEqual(await balances(openingNeg),[{kind:"OPENING",cost:null,remaining:0},{kind:"PURCHASE",cost:0,remaining:1}]);
await assert.rejects(move(neg,"OUT",1,10),/costo de compra/);
await assert.rejects(db.query("delete from stock_movements where company_id=$1",[a]),/historicos/);
await db.exec(`set qa.actor='${actor}';set role authenticated;`);
const rpc=await db.query("select list_stock_cost_lots($1,$2) lots",[a,item]);assert.equal(rpc.rows[0].lots.length,2);assert.equal(rpc.rows[0].lots[0].supplier,"Proveedor A");
await assert.rejects(db.query("select list_stock_cost_lots($1,$2)",[b,foreign]),/permisos/);
await assert.rejects(db.query("insert into stock_movements(company_id,item_id,type,quantity,cost_is_cancellation) values($1,$2,'IN',1,true)",[a,item]));
await db.exec("reset role;");
await db.exec(`set qa.actor='${reader}';set role authenticated;`);
assert.equal((await db.query("select list_stock_cost_lots($1,$2) lots",[a,item])).rows[0].lots.length,2);
await assert.rejects(db.query("insert into stock_movements(company_id,item_id,type,quantity,unit_cost_ars) values($1,$2,'IN',1,5)",[a,item]));
await db.exec("reset role;");
await db.query("update companies set status='INACTIVE' where id=$1",[a]);
await db.exec("set role authenticated;");
await assert.rejects(db.query("select list_stock_cost_lots($1,$2)",[a,item]),/permisos/);
await db.close();
console.log(JSON.stringify({status:"PASS",scope:"exact migration lot trigger and RPC; synthetic minimal schema, no live DB, not full issue/transition functions",sha256:createHash("sha256").update(source).digest("hex"),checks:["opening unknown","FIFO oldest","return/cancel allocations","negative compensation","zero cost","outgoing cost rejection","immutable movement","tenant/read-only/inactive RLS"]},null,2));
