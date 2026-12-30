import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
const db = new PGlite(); // Synthetic isolated database only; no connection or staging access.
const actor="00000000-0000-0000-0000-000000000001", reader="00000000-0000-0000-0000-000000000002", second="00000000-0000-0000-0000-000000000003";
const a="00000000-0000-0000-0000-00000000000a", b="00000000-0000-0000-0000-00000000000b";
const request="00000000-0000-0000-0000-000000000011", closed="00000000-0000-0000-0000-000000000012", serviceRequest="00000000-0000-0000-0000-000000000013", failed="00000000-0000-0000-0000-000000000014";
await db.exec(`
create role anon; create role authenticated;
create schema auth; grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('qa.actor',true),'')::uuid$$;
create table companies(id uuid primary key,status text);
create table memberships(actor uuid,company_id uuid,writer boolean);
create function is_company_member(actor_id uuid,tenant uuid) returns boolean language sql stable as $$select exists(select 1 from memberships where actor=actor_id and company_id=tenant)$$;
create function has_company_permission(actor_id uuid,tenant uuid,permission text) returns boolean language sql stable as $$select exists(select 1 from memberships where actor=actor_id and company_id=tenant and writer)$$;
create table documents(id uuid primary key default gen_random_uuid(),company_id uuid,doc_type text default 'PRESUPUESTO',customer_kind text default 'GENERAL',payload jsonb);
create type service_document_status as enum ('DRAFT','SENT');
create type service_document_type as enum ('QUOTE','REMITO');
create table service_documents(id uuid primary key default gen_random_uuid(),company_id uuid,status service_document_status,payload jsonb);
create table work_material_withdrawals(document_id uuid);
create table quotes(id uuid primary key default gen_random_uuid(),company_id uuid);
create table quote_lines(id uuid primary key default gen_random_uuid(),company_id uuid);
grant select,insert,update,delete on all tables in schema public to authenticated;
alter table documents enable row level security;
create policy tenant_docs on documents for all to authenticated using(is_company_member(auth.uid(),company_id)) with check(is_company_member(auth.uid(),company_id));
alter table quotes enable row level security;
create policy quotes_read on quotes for select to authenticated using(is_company_member(auth.uid(),company_id));
create policy quotes_insert_company_member on quotes for insert to authenticated with check(is_company_member(auth.uid(),company_id));
create policy quotes_update_company_member on quotes for update to authenticated using(is_company_member(auth.uid(),company_id));
create policy quotes_delete_company_member on quotes for delete to authenticated using(is_company_member(auth.uid(),company_id));
alter table quote_lines enable row level security;
create policy quote_lines_insert_company_member on quote_lines for insert to authenticated with check(is_company_member(auth.uid(),company_id));
create policy quote_lines_update_company_member on quote_lines for update to authenticated using(is_company_member(auth.uid(),company_id));
create policy quote_lines_delete_company_member on quote_lines for delete to authenticated using(is_company_member(auth.uid(),company_id));
-- These canonical stubs test the wrapper's transaction boundary and authorization,
-- not the existing commercial/financial validators already covered by their fixtures.
create function save_document_draft_atomic(p_company_id uuid,p_document_id uuid,p_header jsonb,p_lines jsonb) returns uuid language plpgsql as $$
declare result uuid;begin
  insert into documents(company_id,payload) values(p_company_id,p_header) returning id into result;
  if p_header->>'fail'='true' then raise exception 'canonical rejected' using errcode='22023';end if;
  return result;
end;$$;
create function save_service_document_with_sections(
  uuid,uuid,uuid,service_document_status,text,date,date,text,text,text,text,text,text,jsonb,text,numeric,date,timestamptz,text,boolean,text,numeric,boolean,boolean,numeric
) returns service_documents language plpgsql security definer set search_path=public as $$
declare result service_documents;begin insert into service_documents(company_id,status,payload) values($2,$4,$14) returning * into result; return result;end;$$;
create function duplicate_document(source_id uuid) returns documents language sql as $$insert into documents(company_id,payload) select company_id,payload from documents where id=source_id returning *$$;
create function create_service_document_copy_with_sections(source_id uuid,target_type service_document_type) returns service_documents language sql as $$insert into service_documents(company_id,status,payload) select company_id,'DRAFT',payload from service_documents where id=source_id returning *$$;
create table document_share_links(id uuid primary key default gen_random_uuid(),company_id uuid,document_id uuid,token text,enabled boolean default true,expires_at timestamptz,created_by uuid,created_at timestamptz default now());
create table service_document_share_links(id uuid primary key default gen_random_uuid(),company_id uuid,service_document_id uuid,token text,enabled boolean default true,expires_at timestamptz,created_by uuid,created_at timestamptz default now());
grant select on service_document_share_links,document_share_links to authenticated;
create unique index one_active_service_link on service_document_share_links(service_document_id) where enabled;
create schema extensions;
-- No actual token generation tested in this isolated fixture.
create function extensions.gen_random_bytes(integer) returns bytea language sql as $$select decode(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),'hex')$$;
insert into companies values ('${a}','ACTIVE'),('${b}','ACTIVE');
insert into memberships values ('${actor}','${a}',true),('${reader}','${a}',false),('${second}','${a}',true);
insert into quotes(company_id) values ('${a}');
`);
await db.exec(readFileSync(new URL("../supabase/migrations/20261230081400_document_save_recovery.sql",import.meta.url),"utf8"));
await db.exec(readFileSync(new URL("../supabase/migrations/20261230081401_document_share_serialization.sql",import.meta.url),"utf8"));
await db.exec(`set role authenticated;select set_config('qa.actor','${actor}',false)`);
const call=async(company,id,kind,payload)=>(await db.query("select public.save_document_attempt_v1($1,$2,$3,$4::jsonb) as id",[company,id,kind,JSON.stringify(payload)])).rows[0].id;
const recover=async(company,id,kind,close=false)=>(await db.query("select public.recover_document_save_attempt_v1($1,$2,$3,$4) as value",[company,id,kind,close])).rows[0].value;
const payload={p_document_id:null,p_header:{notes:"QA"},p_lines:[{quantity:2}]};
const one=await call(a,request,"commercial",payload);
assert.equal(await call(a,request,"commercial",payload),one);
assert.deepEqual(await recover(a,request,"commercial"),{status:"SAVED",documentId:one});
await assert.rejects(call(a,request,"commercial",{...payload,p_header:{notes:"changed"}}),/datos diferentes/);
assert.equal((await db.query("select count(*)::int as n from documents")).rows[0].n,1);
await assert.rejects(call(a,failed,"commercial",{...payload,p_header:{fail:true}}),/canonical rejected/);
assert.deepEqual(await recover(a,failed,"commercial"),{status:"NOT_FOUND"});
assert.equal((await db.query("select count(*)::int as n from documents")).rows[0].n,1);
assert.deepEqual(await recover(a,closed,"commercial",true),{status:"CLOSED"});
await assert.rejects(call(a,closed,"commercial",payload),/cerró/);
assert.deepEqual(await recover(a,closed,"commercial"),{status:"CLOSED",documentId:null});
const servicePayload={p_document_id:null,p_status:"SENT",p_issue_date:"2026-12-30",p_lines:[{description:"Trabajo"}]};
const svc=await call(a,serviceRequest,"service",servicePayload);
assert.equal(await call(a,serviceRequest,"service",servicePayload),svc);
assert.equal((await db.query("select count(*)::int as n from service_documents")).rows[0].n,1);
const copyRequest="00000000-0000-0000-0000-000000000015", serviceCopyRequest="00000000-0000-0000-0000-000000000016";
const copyPayload={p_operation:"copy",p_source_document_id:one};
const copy=await call(a,copyRequest,"commercial",copyPayload);
assert.notEqual(copy,one);assert.equal(await call(a,copyRequest,"commercial",copyPayload),copy);
assert.equal((await db.query("select count(*)::int as n from documents")).rows[0].n,2);
const svcCopyPayload={p_operation:"copy",p_source_document_id:svc,p_target_type:"REMITO"};
const svcCopy=await call(a,serviceCopyRequest,"service",svcCopyPayload);
assert.notEqual(svcCopy,svc);assert.equal(await call(a,serviceCopyRequest,"service",svcCopyPayload),svcCopy);
assert.equal((await db.query("select count(*)::int as n from service_documents")).rows[0].n,2);
const commercialLink=(await db.query("select (public.create_document_share_link($1,null)).id as id",[one])).rows[0].id;
assert.equal((await db.query("select (public.create_document_share_link($1,null)).id as id",[one])).rows[0].id,commercialLink);
const serviceLink=(await db.query("select (public.create_service_document_share_link($1,now()+interval '1 day')).id as id",[svc])).rows[0].id;
assert.equal((await db.query("select (public.create_service_document_share_link($1,null)).id as id",[svc])).rows[0].id,serviceLink);
await db.exec("reset role;update service_document_share_links set expires_at=now()-interval '1 day';set role authenticated");
assert.notEqual((await db.query("select (public.create_service_document_share_link($1,null)).id as id",[svc])).rows[0].id,serviceLink);
assert.equal((await db.query("select count(*)::int as n from service_document_share_links where enabled")).rows[0].n,1);
await assert.rejects(call(b,request,"commercial",payload));
await assert.rejects(recover(b,request,"commercial"));
assert.equal((await db.query("select count(*)::int as n from quotes")).rows[0].n,1);
await assert.rejects(db.query("insert into quotes(company_id) values($1)",[a]));
assert.equal((await db.query("delete from quotes returning id")).rows.length,0);
await db.exec(`select set_config('qa.actor','${reader}',false)`);
await assert.rejects(call(a,request,"commercial",payload));
await assert.rejects(recover(a,request,"commercial"));
await db.exec(`select set_config('qa.actor','${second}',false)`);
assert.deepEqual(await recover(a,request,"commercial"),{status:"NOT_FOUND"});
assert.equal((await db.query("select count(*)::int as n from stock_sur_private.document_save_attempts")).rows[0].n,0);
await db.close();
console.log("PASS: synthetic receipt/idempotency, rollback, tombstone, actor/tenant/permission, retired legacy writes, share retry/expiry. Canonical business validators and real multi-session concurrency not asserted by this isolated fixture.");
