-- This fixture must be executed as one explicit transaction that always ROLLBACKs.
-- It reproduces the exact document-editor and conversion catalog selects against
-- the deployed PostgreSQL schema with RLS as an authenticated synthetic actor.
begin;
create temporary table qa_document_list_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_document_list_ids(k) values ('company'),('other'),('actor'),('member'),('other_member'),('supplier'),('list'),('formula'),('override'),('outsider');
create function pg_temp.qdoclist(p text) returns uuid language sql stable as $$select id from qa_document_list_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-doclist-'||id||'@example.invalid','{"full_name":"QA Document List"}','authenticated','authenticated'
 from qa_document_list_ids where k='actor';
select set_config('request.jwt.claim.sub',pg_temp.qdoclist('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qdoclist('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by)
 select id,'QA catalog '||k,'qa-doclist-'||id,'ACTIVE',pg_temp.qdoclist('actor') from qa_document_list_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status)
 values(pg_temp.qdoclist('member'),pg_temp.qdoclist('actor'),pg_temp.qdoclist('company'),'ACTIVE'),(pg_temp.qdoclist('other_member'),pg_temp.qdoclist('actor'),pg_temp.qdoclist('other'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select m.id,p.id,'ALLOW' from qa_document_list_ids m cross join public.permissions p where m.k in ('member','other_member');
insert into public.items(id,company_id,name,sku,unit,category,attributes,characteristics_v2,created_by)
 values(pg_temp.qdoclist('formula'),pg_temp.qdoclist('company'),'QA Formula','71001','m','QA','Legacy hidden',
        '[{"key":"diametro","label":"Diámetro","value":"5","unit":"mm","commercial":true,"order":20}]'::jsonb,pg_temp.qdoclist('actor')),
       (pg_temp.qdoclist('override'),pg_temp.qdoclist('company'),'QA Particular','71002','un','QA','Legacy label',null,pg_temp.qdoclist('actor')),
       (pg_temp.qdoclist('outsider'),pg_temp.qdoclist('other'),'QA Other','71003','un','QA',null,null,pg_temp.qdoclist('actor'));
insert into public.suppliers(id,company_id,name)
 values(pg_temp.qdoclist('supplier'),pg_temp.qdoclist('company'),'QA price doc');
insert into public.price_lists(id,company_id,supplier_id,name,created_by,flete_pct,utilidad_pct,impuesto_pct)
 values(pg_temp.qdoclist('list'),pg_temp.qdoclist('company'),pg_temp.qdoclist('supplier'),'QA document price',pg_temp.qdoclist('actor'),10,55,21);
delete from public.company_users where id=pg_temp.qdoclist('other_member') and company_id=pg_temp.qdoclist('other');
grant select on qa_document_list_ids to authenticated;
grant execute on function pg_temp.qdoclist(text) to authenticated;
set local role authenticated;
do $$
declare c uuid:=pg_temp.qdoclist('company'); l uuid:=pg_temp.qdoclist('list'); f uuid:=pg_temp.qdoclist('formula'); o uuid:=pg_temp.qdoclist('override'); rows jsonb; ids uuid[]; blocked boolean:=false;
begin
 if auth.uid() is distinct from pg_temp.qdoclist('actor') then raise exception 'QA auth failed';end if;
 perform public.update_item_base_cost(c,f,100);
 perform public.update_item_base_cost(c,o,200);
 update public.price_list_items set manual_price_enabled=true,final_price_override=2499
  where company_id=c and price_list_id=l and item_id=o;
 begin
   execute 'select item_id from public.price_list_items order by id limit 0';
 exception when undefined_column then blocked:=true;end;
 if not blocked then raise exception 'Old invalid order did not reproduce';end if;
 -- Actual catalog payload and sorting used by the Document editor.
 select jsonb_agg(to_jsonb(p)) into rows from (
  select item_id,is_active,base_cost,calculated_price,flete_pct,utilidad_pct,impuesto_pct,final_price_override,manual_price_enabled,manual_price_note,needs_recalculation
  from public.price_list_items where company_id=c and price_list_id=l and is_active=true order by item_id limit 1000 offset 0
 ) p;
 if jsonb_array_length(rows)<>2 or not exists(select 1 from jsonb_array_elements(rows) x where x->>'item_id'=f::text and (x->>'calculated_price')::numeric>0 and not (x->>'needs_recalculation')::boolean)
 or not exists(select 1 from jsonb_array_elements(rows) x where x->>'item_id'=o::text and (x->>'manual_price_enabled')::boolean and (x->>'final_price_override')::numeric=2499)
 then raise exception 'QA exact catalog list payload invalid';end if;
 -- Actual conversion wizard subset, same composite key/page stability.
 select array_agg(item_id order by item_id) into ids from (select item_id from public.price_list_items
  where company_id=c and price_list_id=l and is_active=true order by item_id limit 1000 offset 0) p;
 if cardinality(ids)<>2 or not(f=any(ids) and o=any(ids)) then raise exception 'QA conversion list query invalid';end if;
 select jsonb_agg(to_jsonb(i)) into rows from (select id,sku,name,supplier,attributes,brand,model,category,unit,characteristics_v2 from public.items
  where company_id=c and is_active=true order by name,id limit 1000 offset 0) i;
 if jsonb_array_length(rows)<>2 or not exists(select 1 from jsonb_array_elements(rows) x where x->>'id'=f::text and x->'characteristics_v2'->0->>'value'='5')
 or not exists(select 1 from jsonb_array_elements(rows) x where x->>'id'=o::text and x->'characteristics_v2'='null'::jsonb)
 then raise exception 'QA item identity query invalid';end if;
 if exists(select 1 from public.items where company_id=pg_temp.qdoclist('other')) then raise exception 'QA cross company leak';end if;
end $$;
reset role;
select 'PASS: authenticated editor and conversion select, old 42703 reproduced, composite key, effective formula and override, canonical and legacy item shapes, tenant isolation' as result;
rollback;
