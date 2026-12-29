
-- Synthetic only. Execute inside the parent's enclosing BEGIN/ROLLBACK, with
-- exact 072500 candidate applied inside that transaction (strip its wrapper).
-- Synthetic storage metadata stands in for the real Storage API; no bytes uploaded.
create temporary table qa_supplier_original_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_supplier_original_ids(k) values ('company'),('other'),('actor'),('viewer'),('outsider'),('member'),('view_member'),('other_member'),('supplier'),('other_supplier'),('operation'),('wrong_operation');
create function pg_temp.qoid(p text) returns uuid language sql stable as $$select id from qa_supplier_original_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
select id,'qa-catalog-original-'||id||'@example.invalid','{"full_name":"QA original"}','authenticated','authenticated' from qa_supplier_original_ids where k in ('actor','viewer','outsider');
select set_config('request.jwt.claim.sub',pg_temp.qoid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qoid('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) select id,'QA original '||k,'qa-catalog-original-'||id,'ACTIVE',pg_temp.qoid('actor') from qa_supplier_original_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values(pg_temp.qoid('member'),pg_temp.qoid('actor'),pg_temp.qoid('company'),'ACTIVE'),(pg_temp.qoid('view_member'),pg_temp.qoid('viewer'),pg_temp.qoid('company'),'ACTIVE'),(pg_temp.qoid('other_member'),pg_temp.qoid('outsider'),pg_temp.qoid('other'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qoid('member'),id,'ALLOW' from public.permissions where code in ('suppliers.view','suppliers.edit');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qoid('view_member'),id,'ALLOW' from public.permissions where code='suppliers.view';
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qoid('other_member'),id,'ALLOW' from public.permissions where code in ('suppliers.view','suppliers.edit');
insert into public.suppliers(id,company_id,name) values(pg_temp.qoid('supplier'),pg_temp.qoid('company'),'QA proveedor original'),(pg_temp.qoid('other_supplier'),pg_temp.qoid('other'),'QA proveedor otro');
grant select on qa_supplier_original_ids to authenticated,anon;
grant execute on function pg_temp.qoid(text) to authenticated,anon;
create temporary table qa_original_result(r jsonb) on commit drop;
grant select,insert on qa_original_result to authenticated,anon;
set local role authenticated;
do $$
declare c uuid:=pg_temp.qoid('company'); s uuid:=pg_temp.qoid('supplier'); op uuid:=pg_temp.qoid('operation'); sha text:=repeat('a',64); a jsonb; b jsonb; req jsonb; r jsonb; n integer;
begin
 a:=public.reserve_supplier_catalog_original(c,s,sha,5,'text/csv','qa-lista.csv');
 b:=public.reserve_supplier_catalog_original(c,s,sha,5,'text/csv','qa-otra.csv');
 if a->>'original_id' is distinct from b->>'original_id' or (a->>'uploaded')::bool then raise exception 'QA reservation mismatch';end if;
 begin perform public.reserve_supplier_catalog_original(c,s,sha,6,'text/csv','qa-lista.csv');raise exception 'QA wrong size accepted';exception when sqlstate '22023' then null;end;
 begin insert into storage.objects(bucket_id,name,metadata) values('supplier-catalog-originals',c::text||'/not-reserved','{"size":5}');raise exception 'QA unreserved upload';exception when insufficient_privilege then null;end;
 req:=jsonb_build_object('source_original_id',a->>'original_id','source_sha256',sha,'p_supplier_id',s,'p_document_title','QA lista','p_file_name','qa-lista.csv','p_file_type','csv','p_catalog_title','QA catálogo','p_version_title','QA versión','p_lines',jsonb_build_array(jsonb_build_object('supplier_code','QA-1','raw_description','QA producto','normalized_description','qa producto','product_name','QA producto','cost',100,'currency','ARS','tax_treatment','EXCLUDED','row_index',1,'match_status','PENDING')),'rejected_count',0);
 begin perform public.archive_reviewed_supplier_import_with_original(c,op,req);raise exception 'QA no upload accepted';exception when raise_exception then if SQLERRM='QA no upload accepted' then raise;end if;end;
 insert into storage.objects(bucket_id,name,metadata) values('supplier-catalog-originals',a->>'object_path','{"size":5}');
 b:=public.reserve_supplier_catalog_original(c,s,sha,5,'text/csv','qa-lista.csv');
 if not (b->>'uploaded')::bool then raise exception 'QA upload not recognized';end if;
 r:=public.archive_reviewed_supplier_import_with_original(c,op,req);
 if r->>'source_original_id' is distinct from a->>'original_id' or (r->>'inserted_count')::int<>1 then raise exception 'QA original not linked %',r;end if;
 b:=public.archive_reviewed_supplier_import_with_original(c,op,req);
 if r is distinct from b then raise exception 'QA retry mismatch';end if;
 b:=public.get_reviewed_import_receipt(c,'SUPPLIER_ARCHIVE',op);
 if b->>'source_original_id' is distinct from a->>'original_id' then raise exception 'QA receipt omitted original';end if;
 if public.get_supplier_catalog_original(c,(r->>'document_id')::uuid)->>'declared_sha256' is distinct from sha then raise exception 'QA source missing';end if;
 select count(*) into n from public.list_supplier_catalog_originals(c,s);if n<>1 then raise exception 'QA duplicate manifest';end if;
 begin update storage.objects set metadata='{"size":123}' where name=a->>'object_path';if found then raise exception 'QA original update allowed';end if;exception when insufficient_privilege then null;end;
 begin delete from storage.objects where name=a->>'object_path';if found then raise exception 'QA original delete allowed';end if;exception when insufficient_privilege then null;end;
 begin perform 1 from public.supplier_catalog_originals;raise exception 'QA raw source accessible';exception when insufficient_privilege then null;end;
 insert into qa_original_result values(r);
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qoid('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qoid('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare c uuid:=pg_temp.qoid('company'); s uuid:=pg_temp.qoid('supplier'); n integer; begin
select count(*) into n from public.list_supplier_catalog_originals(c,s);if n<>1 then raise exception 'QA viewer cannot see authorized source';end if;
begin perform public.reserve_supplier_catalog_original(c,s,repeat('b',64),5,'text/csv','qa-lista.csv');raise exception 'QA viewer reserve';exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qoid('outsider')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qoid('outsider'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare c uuid:=pg_temp.qoid('company'); r jsonb; n integer; begin
select qa_original_result.r into r from qa_original_result;
begin perform public.get_supplier_catalog_original(c,(r->>'document_id')::uuid);raise exception 'QA cross-tenant read';exception when insufficient_privilege then null;end;
select count(*) into n from storage.objects where bucket_id='supplier-catalog-originals' and name like c::text||'/%';if n<>0 then raise exception 'QA cross-tenant objects visible';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qoid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qoid('actor'),'role','authenticated','is_impersonation',true)::text,true);
set local role authenticated;
do $$ begin
begin perform public.list_supplier_catalog_originals(pg_temp.qoid('company'),pg_temp.qoid('supplier'));raise exception 'QA impersonation read';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ declare c uuid:=pg_temp.qoid('company'); begin
if (select count(*) from public.supplier_catalog_originals where company_id=c)<>1 or (select count(*) from public.supplier_catalog_original_links l join public.supplier_catalog_originals o on o.id=l.original_id where o.company_id=c)<>1 or (select count(*) from public.supplier_catalog_versions where company_id=c)<>1 or (select count(*) from public.supplier_catalog_lines where company_id=c)<>1 then raise exception 'QA duplicate persisted rows inside rollback';end if;
end $$;
select 'PASS: private catalog original hash reservation, confirmed size, atomic archive retry, source recovery, tenant and impersonation guards (synthetic storage metadata)' as result;
