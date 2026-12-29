
-- Run after the migration, on the isolated stub.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
do $$
declare co uuid:='20000000-0000-4000-8000-000000000001'; sp uuid:='30000000-0000-4000-8000-000000000001'; op uuid:='40000000-0000-4000-8000-000000000001'; a jsonb; b jsonb; r jsonb; req jsonb; n integer;
begin
 a:=public.reserve_supplier_catalog_original(co,sp,repeat('a',64),5,'text/csv','lista.csv');
 if (a->>'uploaded')::boolean then raise exception 'unexpected upload';end if;
 b:=public.reserve_supplier_catalog_original(co,sp,repeat('a',64),5,'text/csv','lista-otra.csv');
 if a->>'original_id'<>b->>'original_id' then raise exception 'different reservation';end if;
 begin perform public.reserve_supplier_catalog_original(co,sp,repeat('a',64),6,'text/csv','lista.csv');raise exception 'size mismatch accepted';exception when sqlstate '22023' then null;end;
 begin insert into storage.objects(bucket_id,name,metadata) values('supplier-catalog-originals','not-reserved','{"size":5}');raise exception 'unreserved upload allowed';exception when insufficient_privilege then null;end;
 req:=jsonb_build_object('source_original_id',a->>'original_id','source_sha256',repeat('a',64),'p_supplier_id',sp,'p_file_name','lista.csv','p_file_type','csv');
 begin perform public.archive_reviewed_supplier_import_with_original(co,op,req);raise exception 'no upload accepted';exception when raise_exception then if SQLERRM='no upload accepted' then raise;end if;end;
 insert into storage.objects(bucket_id,name,metadata) values('supplier-catalog-originals',a->>'object_path','{"size":5}');
 b:=public.reserve_supplier_catalog_original(co,sp,repeat('a',64),5,'text/csv','lista.csv');
 if not (b->>'uploaded')::boolean then raise exception 'not confirmed';end if;
 r:=public.archive_reviewed_supplier_import_with_original(co,op,req);
 if r->>'source_original_id'<>a->>'original_id' then raise exception 'not linked';end if;
 b:=public.archive_reviewed_supplier_import_with_original(co,op,req);
 if b<>r then raise exception 'retry changed';end if;
 if public.get_supplier_catalog_original(co,(r->>'document_id')::uuid)->>'declared_sha256'<>repeat('a',64) then raise exception 'not readable';end if;
 select count(*) into n from public.list_supplier_catalog_originals(co,sp);
 if n<>1 then raise exception 'duplicate link';end if;
 update storage.objects set metadata='{"size":123}' where name=a->>'object_path'; if found then raise exception 'update allowed';end if;
 delete from storage.objects where name=a->>'object_path';if found then raise exception 'delete allowed';end if;
 select count(*) into n from storage.objects where bucket_id='supplier-catalog-originals';if n<>1 then raise exception 'wrong source count';end if;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
 select count(*) into n from storage.objects where bucket_id='supplier-catalog-originals';if n<>1 then raise exception 'viewer cannot read allowed original';end if;
 begin perform public.reserve_supplier_catalog_original(co,sp,repeat('b',64),5,'text/csv','lista.csv');raise exception 'viewer can reserve';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',false);
 select count(*) into n from storage.objects where bucket_id='supplier-catalog-originals';if n<>0 then raise exception 'cross-tenant source visible';end if;
 begin perform public.get_supplier_catalog_original(co,(r->>'document_id')::uuid);raise exception 'cross-tenant metadata visible';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
 perform set_config('request.jwt.claims','{"is_impersonation":true}',false);
 select count(*) into n from storage.objects where bucket_id='supplier-catalog-originals';if n<>0 then raise exception 'impersonated source visible';end if;
end $$;
reset role;
set role anon;
do $$ begin if exists(select 1 from storage.objects where bucket_id='supplier-catalog-originals') then raise exception 'anonymous read allowed';end if;end $$;
reset role;
do $$ begin if (select count(*) from public.supplier_documents)<>1 or (select count(*) from public.supplier_catalog_original_links)<>1 or (select count(*) from public.supplier_catalog_originals)<>1 then raise exception 'duplicate database rows';end if;end $$;
select 'PASS isolated private catalog original reservation, archive retry, identity scope, storage immutability' as result;
