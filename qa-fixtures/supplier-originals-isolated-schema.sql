
-- Isolated QA schema, not a production schema dump. Deliberately broad old
-- storage policies verify restrictive bucket guards.
create schema auth; create schema storage;
create role authenticated noinherit nologin; create role anon noinherit nologin;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
grant usage on schema auth,storage,public to authenticated,anon;
grant execute on function auth.uid(),auth.jwt() to authenticated,anon;
create table public.companies(id uuid primary key,status text);
create table public.suppliers(id uuid primary key,company_id uuid not null references companies(id),is_active bool);
create table public.supplier_documents(id uuid primary key default gen_random_uuid(),company_id uuid not null,supplier_id uuid not null,file_name text,file_type text);
create table public.qa_membership(actor_id uuid,company_id uuid,permissions text[]);
create function public.is_company_member(a uuid,c uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$select exists(select from qa_membership where actor_id=a and company_id=c)$$;
create function public.has_company_permission(a uuid,c uuid,p text) returns boolean language sql stable security definer set search_path=public,pg_temp as $$select exists(select from qa_membership where actor_id=a and company_id=c and p=any(permissions))$$;
create function public.require_reviewed_import_permission(p_company uuid,p_permission text) returns uuid language plpgsql stable security definer set search_path=public,pg_temp as $$declare a uuid:=auth.uid();begin if a is null or not public.is_company_member(a,p_company) or not public.has_company_permission(a,p_company,p_permission) or not exists(select 1 from companies where id=p_company and status='ACTIVE') then raise exception 'denied' using errcode='42501';end if;return a;end $$;
create table public.reviewed_import_receipts(company_id uuid,actor_id uuid,operation_id uuid,kind text,request jsonb,result jsonb,primary key(company_id,actor_id,kind,operation_id));
create function public.archive_reviewed_supplier_import(p_company_id uuid,p_operation_id uuid,p_request jsonb) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare a uuid:=public.require_reviewed_import_permission(p_company_id,'suppliers.edit'); r public.reviewed_import_receipts%rowtype; doc uuid; v jsonb;
begin select * into r from public.reviewed_import_receipts where company_id=p_company_id and actor_id=a and operation_id=p_operation_id and kind='SUPPLIER_ARCHIVE';if found then if r.request<>p_request then raise exception 'request changed';end if;return r.result;end if;
insert into supplier_documents(company_id,supplier_id,file_name,file_type) values(p_company_id,(p_request->>'p_supplier_id')::uuid,p_request->>'p_file_name',p_request->>'p_file_type') returning id into doc;
v:=jsonb_build_object('document_id',doc,'version_id',gen_random_uuid(),'inserted_count',1);
insert into reviewed_import_receipts values(p_company_id,a,p_operation_id,'SUPPLIER_ARCHIVE',p_request,v);return v;end $$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,metadata jsonb,unique(bucket_id,name));
alter table storage.objects enable row level security;
grant select,insert,update,delete on storage.objects to authenticated,anon;
create policy qa_intentionally_broad_old_storage_policy on storage.objects for all to authenticated,anon using(true) with check(true);
insert into auth.users values('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002'),('10000000-0000-4000-8000-000000000003');
insert into companies values('20000000-0000-4000-8000-000000000001','ACTIVE'),('20000000-0000-4000-8000-000000000002','ACTIVE');
insert into suppliers values('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',true),('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',true);
insert into qa_membership values('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',array['suppliers.edit','suppliers.view']),('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001',array['suppliers.view']),('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000002',array['suppliers.edit','suppliers.view']);
