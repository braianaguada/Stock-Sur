const {PGlite}=await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const u='00000000-0000-0000-0000-000000000001', co='00000000-0000-0000-0000-000000000002',
  job='00000000-0000-0000-0000-000000000003',tech='00000000-0000-0000-0000-000000000004',
  item='00000000-0000-0000-0000-000000000005',other='00000000-0000-0000-0000-000000000006',
  ret='00000000-0000-0000-0000-000000000007';
await db.exec(`
create role anon; create role authenticated;
create schema auth; create table auth.users(id uuid primary key); insert into auth.users values('${u}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('fixture.actor',true),'')::uuid $$;
create function is_company_member(actor uuid,company uuid) returns boolean language sql stable as $$ select actor='${u}' and company='${co}' $$;
create function has_company_permission(actor uuid,company uuid,permission text) returns boolean language sql stable as $$ select coalesce(is_company_member(actor,company),false) $$;
create table companies(id uuid primary key);
create table technicians(id uuid primary key, company_id uuid not null, is_active boolean);
create table service_jobs(id uuid primary key,company_id uuid not null,title text,status text,archived_at timestamptz,closed_at timestamptz);
create table service_job_services(id uuid primary key default gen_random_uuid(),company_id uuid,job_id uuid,title text,description text,scheduled_at timestamptz,status text,tasks_performed text,notes text,created_by uuid);
create table service_job_service_technicians(service_id uuid,company_id uuid,technician_id uuid,created_by uuid,unique(service_id,technician_id));
create type internal_remito_type as enum ('CUENTA_CORRIENTE','DESCUENTO_SUELDO');
create table documents(id uuid primary key default gen_random_uuid(),company_id uuid,doc_type text,status text,point_of_sale integer,document_number integer,customer_kind text,technician_id uuid,internal_remito_type internal_remito_type,subtotal numeric,tax_total numeric,total numeric,created_by uuid,service_id uuid,customer_id uuid,origin_document_id uuid,price_list_id uuid);
create table document_events(document_id uuid,event_type text,payload jsonb,created_by uuid);
create table items(id uuid primary key,company_id uuid,sku text,name text,unit text,is_active boolean);
create table document_lines(id uuid primary key default gen_random_uuid(),document_id uuid,item_id uuid,description text,unit text,quantity numeric,origin_line_id uuid,sku_snapshot text,line_order integer,unit_price numeric,line_total numeric,tax_pct numeric,discount_pct numeric,pricing_mode text,suggested_unit_price numeric,created_by uuid);
create table stock_movements(id uuid primary key,company_id uuid,item_id uuid,cost_document_id uuid,cost_is_cancellation boolean);
create table stock_cost_lots(id uuid primary key,company_id uuid,item_id uuid,unit_cost_ars numeric);
create table stock_cost_allocations(movement_id uuid,quantity numeric,lot_id uuid);
insert into companies values('${co}'),('${other}');
insert into technicians values('${tech}','${co}',true);
insert into items values('${item}','${co}','C001','Caño','m',true);
insert into service_jobs values('${job}','${co}','Instalación','OPEN',null,null);
select set_config('fixture.actor','${u}',false);
`);
await db.exec(readFileSync('supabase/migrations/20261229062000_work_material_reconciliation.sql','utf8'));
let result=await db.query(`select save_work_service('${co}','${job}',null,'{"title":"Equipo","status":"PENDING"}'::jsonb,array['${tech}'::uuid]) as id`); const service=result.rows[0].id;
let r=await db.query(`select create_work_material_withdrawal('${service}','${tech}',1,'[{"item_id":"${item}","quantity":15}]'::jsonb) as id`);let doc=r.rows[0].id;
let lines=await db.query(`select * from work_material_rows('${co}','${job}')`); assert.equal(lines.rows.length,1);assert.equal(Number(lines.rows[0].draft_quantity),15);assert.equal(Number(lines.rows[0].delivered),0);
let line=lines.rows[0].line_id;
await db.exec(`update documents set status='EMITIDO' where id='${doc}'`);
await db.query(`select confirm_work_material('${line}',6,'Parte firmado')`);
await db.exec(`insert into documents(id,company_id,doc_type,status,point_of_sale,technician_id,origin_document_id,subtotal,tax_total,total) values('${ret}','${co}','REMITO_DEVOLUCION','BORRADOR',1,'${tech}','${doc}',0,0,0); insert into document_lines(document_id,item_id,description,unit,quantity,origin_line_id) values('${ret}','${item}','Caño','m',5,'${line}');update documents set status='EMITIDO' where id='${ret}';`);
let rows=(await db.query(`select * from work_material_rows('${co}','${job}')`)).rows;
assert.deepEqual([rows[0].delivered,rows[0].returned,rows[0].consumed,rows[0].pending].map(Number),[15,5,6,4]); assert.equal(rows[0].unit_cost,null);
await assert.rejects(db.query(`select confirm_work_material('${line}',11,'Exceso')`),/saldo/);
await db.exec(`update service_job_services set status='DONE' where id='${service}'`);
await assert.rejects(db.exec(`update service_jobs set status='DONE' where id='${job}'`),/pendientes de verificar/);
await db.query(`select confirm_work_material('${line}',10,'Parte firmado completo')`);
await db.exec(`update service_jobs set status='DONE' where id='${job}'`);
assert.ok((await db.query(`select closed_at from service_jobs where id='${job}'`)).rows[0].closed_at);
await assert.rejects(db.query(`select confirm_work_material('${line}',9,'corrección')`),/cerrado/);
await db.exec(`update service_jobs set status='IN_PROGRESS' where id='${job}'`);
await db.query(`select confirm_work_material('${line}',8,'Corregido')`);
await assert.rejects(db.exec(`update documents set status='ANULADO' where id='${doc}'`),/consumo confirmado/);
// Exercise the actual SQL cursor beyond Supabase's 1,000 row cap.
await db.query("insert into document_lines(document_id,item_id,description,unit,quantity) select $1,$2,'Fixture masiva','m',1 from generate_series(1,1202)",[doc,item]);
let cursorDoc=null,cursorLine=null,totalRows=0,unique=new Set();
while(true){
  const page=(await db.query("select * from work_material_rows($1,$2,$3,$4,500)",[co,job,cursorDoc,cursorLine])).rows;
  for(const row of page){assert(!unique.has(row.line_id));unique.add(row.line_id);totalRows++;}
  if(page.length<500)break;
  cursorDoc=page.at(-1).document_id;cursorLine=page.at(-1).line_id;
}
assert.equal(totalRows,1203);
await db.exec(`select set_config('fixture.actor','${other}',false)`);
assert.equal((await db.query(`select * from work_material_rows('${co}','${job}')`)).rows.length,0);
await assert.rejects(db.query(`select confirm_work_material('${line}',0,'otro tenant')`),/permisos/);
console.log('PASS PGlite: migrate, atomic service+technician, draft lines, issue guard, partial return, explicit consumption, no invented cost, excess blocked, close/reopen, cancellation guard, tenant isolation, 1,203 cursor rows. Fixture schema (no live database); stock issue/returns not simulated by these synthetic status transitions.');
await db.close();
