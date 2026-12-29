begin;
-- Catalog originals are independent of purchase receipts / migration 070.
-- Existing supplier documents retain NULL/no source; never invent historical files.
create table public.supplier_catalog_originals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id),
  file_sha256 text not null check(file_sha256 ~ '^[a-f0-9]{64}$'),
  byte_size bigint not null check(byte_size between 1 and 20971520),
  mime_type text not null check(mime_type in ('application/pdf','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','text/plain','text/tab-separated-values')),
  original_name text not null check(length(original_name) between 1 and 240 and original_name !~ '[[:cntrl:]]' and position('/' in original_name)=0 and position(chr(92) in original_name)=0),
  object_path text not null unique,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(company_id,supplier_id,file_sha256)
);
create table public.supplier_catalog_original_links (
  supplier_document_id uuid primary key references public.supplier_documents(id) on delete cascade,
  original_id uuid not null references public.supplier_catalog_originals(id),
  linked_at timestamptz not null default now()
);
create index supplier_catalog_original_links_original_idx on public.supplier_catalog_original_links(original_id);
alter table public.supplier_catalog_originals enable row level security;
alter table public.supplier_catalog_original_links enable row level security;
revoke all on public.supplier_catalog_originals,public.supplier_catalog_original_links from public,anon,authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('supplier-catalog-originals','supplier-catalog-originals',false,20971520,array[
'application/pdf','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','text/plain','text/tab-separated-values'])
on conflict(id) do nothing;
do $$ begin
 if not exists(select 1 from storage.buckets b where b.id='supplier-catalog-originals' and b.public is false
 and b.file_size_limit=20971520 and b.allowed_mime_types @> array['application/pdf','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','text/plain','text/tab-separated-values'])
 then raise exception 'El bucket de originales no tiene la configuración privada esperada';end if;
end $$;

-- Access through a reserved whole path, never by a merely user-chosen company
-- prefix. The source table itself is not visible to browser roles.
create function public.can_access_supplier_catalog_original(p_path text,p_write boolean)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select auth.uid() is not null
 and coalesce(auth.jwt()->>'is_impersonation','false')<>'true'
 and exists(select 1 from public.supplier_catalog_originals o
 join public.suppliers s on s.id=o.supplier_id and s.company_id=o.company_id
 join public.companies c on c.id=o.company_id and c.status='ACTIVE'
 where o.object_path=p_path
 and public.is_company_member(auth.uid(),o.company_id)
 and public.has_company_permission(auth.uid(),o.company_id,case when p_write then 'suppliers.edit' else 'suppliers.view' end)
 and (not p_write or s.is_active))
$$;
revoke all on function public.can_access_supplier_catalog_original(text,boolean) from public,anon;
grant execute on function public.can_access_supplier_catalog_original(text,boolean) to authenticated;
create policy supplier_catalog_original_private_read on storage.objects for select to authenticated
using(bucket_id='supplier-catalog-originals' and public.can_access_supplier_catalog_original(name,false));
create policy supplier_catalog_original_reserved_insert on storage.objects for insert to authenticated
with check(bucket_id='supplier-catalog-originals' and public.can_access_supplier_catalog_original(name,true));
-- Restrictive guards prevent any older permissive storage policy from bypassing the dedicated bucket scope.
create policy supplier_catalog_original_guard_read on storage.objects as restrictive for select to authenticated using(bucket_id<>'supplier-catalog-originals' or public.can_access_supplier_catalog_original(name,false));
create policy supplier_catalog_original_guard_insert on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'supplier-catalog-originals' or public.can_access_supplier_catalog_original(name,true));
create policy supplier_catalog_original_guard_update on storage.objects as restrictive for update to authenticated using(bucket_id<>'supplier-catalog-originals') with check(bucket_id<>'supplier-catalog-originals');
create policy supplier_catalog_original_guard_delete on storage.objects as restrictive for delete to authenticated using(bucket_id<>'supplier-catalog-originals');
create policy supplier_catalog_original_guard_anon on storage.objects as restrictive for all to anon using(bucket_id<>'supplier-catalog-originals') with check(bucket_id<>'supplier-catalog-originals');
-- No update/upsert/delete grant or policy for this bucket. Existing general
-- bucket-specific policies must not match supplier-catalog-originals.
create function public.supplier_catalog_original_uploaded(p_original public.supplier_catalog_originals)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from storage.objects o
 where o.bucket_id='supplier-catalog-originals' and o.name=p_original.object_path
 and case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,12}$'
          then (o.metadata->>'size')::bigint=p_original.byte_size else false end)
$$;
revoke all on function public.supplier_catalog_original_uploaded(public.supplier_catalog_originals) from public,anon,authenticated;

create function public.reserve_supplier_catalog_original(p_company_id uuid,p_supplier_id uuid,p_sha256 text,p_byte_size bigint,p_mime_type text,p_file_name text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare actor uuid; original public.supplier_catalog_originals%rowtype; object_name text;
begin
 actor:=public.require_reviewed_import_permission(p_company_id,'suppliers.edit');
 if coalesce(auth.jwt()->>'is_impersonation','false')='true' then raise exception 'No se permite cargar archivos en modo suplantación' using errcode='42501';end if;
 if not exists(select 1 from public.suppliers s where s.id=p_supplier_id and s.company_id=p_company_id and s.is_active)
 then raise exception 'Proveedor activo no disponible';end if;
 if p_sha256 is null or p_sha256 !~ '^[a-f0-9]{64}$' or p_byte_size is null or p_byte_size not between 1 and 20971520
 or p_mime_type is null or p_mime_type not in ('application/pdf','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','text/plain','text/tab-separated-values')
 or p_file_name is null or length(trim(p_file_name)) not between 1 and 240 or p_file_name~'[[:cntrl:]]' or position('/' in p_file_name)>0 or position(chr(92) in p_file_name)>0
 then raise exception 'Archivo original inválido' using errcode='22023';end if;
 object_name:=p_company_id::text||'/'||p_supplier_id::text||'/'||p_sha256;
 insert into public.supplier_catalog_originals(company_id,supplier_id,file_sha256,byte_size,mime_type,original_name,object_path,created_by)
 values(p_company_id,p_supplier_id,p_sha256,p_byte_size,p_mime_type,trim(p_file_name),object_name,actor)
 on conflict(company_id,supplier_id,file_sha256) do nothing;
 select * into strict original from public.supplier_catalog_originals where company_id=p_company_id and supplier_id=p_supplier_id and file_sha256=p_sha256 for share;
 if original.byte_size<>p_byte_size then raise exception 'El original tiene otro tamaño; verificá el archivo' using errcode='22023';end if;
 return jsonb_build_object('original_id',original.id,'object_path',original.object_path,'uploaded',public.supplier_catalog_original_uploaded(original));
end $$;
revoke all on function public.reserve_supplier_catalog_original(uuid,uuid,text,bigint,text,text) from public,anon;
grant execute on function public.reserve_supplier_catalog_original(uuid,uuid,text,bigint,text,text) to authenticated;

-- Publish using the already tested import transaction. Add the source ID to
-- the exact request fingerprint, so a lost response cannot publish twice.
-- Link and archived version commit in the same database transaction.
create function public.archive_reviewed_supplier_import_with_original(p_company_id uuid,p_operation_id uuid,p_request jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare actor uuid; supplier_uuid uuid; file_uuid uuid; doc_uuid uuid; original public.supplier_catalog_originals%rowtype; v_result jsonb;
begin
 actor:=public.require_reviewed_import_permission(p_company_id,'suppliers.edit');
 if coalesce(auth.jwt()->>'is_impersonation','false')='true' then raise exception 'No se permite archivar en modo suplantación' using errcode='42501';end if;
 supplier_uuid:=(p_request->>'p_supplier_id')::uuid;
 file_uuid:=(p_request->>'source_original_id')::uuid;
 if file_uuid is null or supplier_uuid is null then raise exception 'Falta el archivo original reservado';end if;
 select * into original from public.supplier_catalog_originals where id=file_uuid and company_id=p_company_id and supplier_id=supplier_uuid for share;
 if not found or not public.supplier_catalog_original_uploaded(original) then raise exception 'No se confirmó el archivo original completo';end if;
 if p_request->>'p_file_name' is null or length(trim(p_request->>'p_file_name')) not between 1 and 240 or (p_request->>'p_file_name')~'[[:cntrl:]]' or position('/' in (p_request->>'p_file_name'))>0 or position(chr(92) in (p_request->>'p_file_name'))>0 then raise exception 'Nombre de archivo inválido';end if;
 if (p_request->>'source_sha256') is distinct from original.file_sha256 then raise exception 'Archivo original no coincide con la revisión';end if;
 v_result:=public.archive_reviewed_supplier_import(p_company_id,p_operation_id,p_request);
 doc_uuid:=(v_result->>'document_id')::uuid;
 if not exists(select 1 from public.supplier_documents d where d.id=doc_uuid and d.company_id=p_company_id and d.supplier_id=supplier_uuid) then raise exception 'El documento confirmado no coincide';end if;
 insert into public.supplier_catalog_original_links(supplier_document_id,original_id) values(doc_uuid,original.id)
 on conflict(supplier_document_id) do nothing;
 if not exists(select 1 from public.supplier_catalog_original_links l where l.supplier_document_id=doc_uuid and l.original_id=original.id) then raise exception 'Conflicto de origen archivado';end if;
 v_result:=v_result||jsonb_build_object('source_original_id',original.id,'source_sha256',original.file_sha256);
 update public.reviewed_import_receipts r set result=v_result where r.company_id=p_company_id and r.actor_id=actor and r.kind='SUPPLIER_ARCHIVE' and r.operation_id=p_operation_id;
 return v_result;
end $$;
revoke all on function public.archive_reviewed_supplier_import_with_original(uuid,uuid,jsonb) from public,anon;
grant execute on function public.archive_reviewed_supplier_import_with_original(uuid,uuid,jsonb) to authenticated;

-- Listing only actual, uploaded source references; historical rows without
-- an original remain absent. The per-document RPC supplies the download path.
create function public.list_supplier_catalog_originals(p_company_id uuid,p_supplier_id uuid)
returns table(supplier_document_id uuid,byte_size bigint,mime_type text,declared_sha256 text)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 perform public.require_reviewed_import_permission(p_company_id,'suppliers.view');
 if coalesce(auth.jwt()->>'is_impersonation','false')='true' then raise exception 'Originales privados no disponibles en modo suplantación' using errcode='42501';end if;
 return query select d.id,o.byte_size,o.mime_type,o.file_sha256 from public.supplier_catalog_original_links l
 join public.supplier_catalog_originals o on o.id=l.original_id
 join public.supplier_documents d on d.id=l.supplier_document_id and d.company_id=o.company_id and d.supplier_id=o.supplier_id
 where d.company_id=p_company_id and d.supplier_id=p_supplier_id and public.supplier_catalog_original_uploaded(o);
end $$;
create function public.get_supplier_catalog_original(p_company_id uuid,p_document_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 perform public.require_reviewed_import_permission(p_company_id,'suppliers.view');
 if coalesce(auth.jwt()->>'is_impersonation','false')='true' then raise exception 'Originales privados no disponibles en modo suplantación' using errcode='42501';end if;
 select jsonb_build_object('object_path',o.object_path,'file_name',d.file_name,'byte_size',o.byte_size,'declared_sha256',o.file_sha256,'mime_type',o.mime_type) into result
 from public.supplier_catalog_original_links l
 join public.supplier_catalog_originals o on o.id=l.original_id
 join public.supplier_documents d on d.id=l.supplier_document_id and d.company_id=o.company_id and d.supplier_id=o.supplier_id
 where d.company_id=p_company_id and d.id=p_document_id and public.supplier_catalog_original_uploaded(o);
 return result;
end $$;
revoke all on function public.list_supplier_catalog_originals(uuid,uuid),public.get_supplier_catalog_original(uuid,uuid) from public,anon;
grant execute on function public.list_supplier_catalog_originals(uuid,uuid),public.get_supplier_catalog_original(uuid,uuid) to authenticated;
comment on column public.supplier_catalog_originals.file_sha256 is 'SHA-256 declared by the client from the bytes reviewed; server confirms reservation and stored size, not an independently computed storage digest.';
notify pgrst,'reload schema';
commit;
