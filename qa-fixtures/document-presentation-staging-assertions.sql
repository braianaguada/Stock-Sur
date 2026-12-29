-- Run only inside a rollback transaction, after the exact candidate migration 073500.
-- All UUIDs/text are generated synthetic fixtures. No real document is queried.
create temporary table qa_identity_ids(k text primary key, id uuid default gen_random_uuid()) on commit drop;
insert into qa_identity_ids(k) values ('company'),('other'),('actor'),('member'),('other_member'),('customer'),('tech'),('item'),('budget'),('internal'),('open'),('blocked'),('expired'),('revoked'),('wrong_tenant');
create function pg_temp.brand_qid(p text) returns uuid language sql stable as $$select id from qa_identity_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
values(pg_temp.brand_qid('actor'),'qa-brand-'||pg_temp.brand_qid('actor')||'@example.invalid','{"full_name":"QA Brand"}','authenticated','authenticated');
select set_config('request.jwt.claim.sub',pg_temp.brand_qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.brand_qid('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by)
select id,'QA Presentation '||k,'qa-presentation-'||id,'ACTIVE',pg_temp.brand_qid('actor') from qa_identity_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status)
values(pg_temp.brand_qid('member'),pg_temp.brand_qid('actor'),pg_temp.brand_qid('company'),'ACTIVE'),
      (pg_temp.brand_qid('other_member'),pg_temp.brand_qid('actor'),pg_temp.brand_qid('other'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
select u.id,p.id,'ALLOW' from public.permissions p cross join (select pg_temp.brand_qid('member') as id union all select pg_temp.brand_qid('other_member')) u;
insert into public.company_settings(company_id,app_name,legal_name,address,phone,whatsapp,email,primary_color,secondary_color,accent_color)
values(pg_temp.brand_qid('company'),'QA Brand','QA Razón social','QA Dirección','1111','2222','ventas@example.invalid','#15354d','#267b7f','#e8f3f2')
on conflict(company_id) do update set app_name=excluded.app_name,legal_name=excluded.legal_name,address=excluded.address,phone=excluded.phone,whatsapp=excluded.whatsapp,email=excluded.email,primary_color=excluded.primary_color,secondary_color=excluded.secondary_color,accent_color=excluded.accent_color,document_tagline=null;
insert into public.customers(id,company_id,name,is_occasional,created_by) values(pg_temp.brand_qid('customer'),pg_temp.brand_qid('company'),'QA Cliente',false,pg_temp.brand_qid('actor'));
insert into public.technicians(id,company_id,name,created_by) values(pg_temp.brand_qid('tech'),pg_temp.brand_qid('company'),'QA Técnico',pg_temp.brand_qid('actor'));
insert into public.items(id,company_id,name,sku,unit,category,created_by) values(pg_temp.brand_qid('item'),pg_temp.brand_qid('company'),'QA ítem','99881','un','QA',pg_temp.brand_qid('actor'));
insert into public.documents(id,company_id,doc_type,status,issue_date,point_of_sale,customer_kind,customer_id,customer_name,payment_terms,subtotal,tax_total,total,created_by)
values(pg_temp.brand_qid('budget'),pg_temp.brand_qid('company'),'PRESUPUESTO','BORRADOR',current_date,1,'GENERAL',pg_temp.brand_qid('customer'),'QA Cliente','Contado',100,21,121,pg_temp.brand_qid('actor'));
insert into public.documents(id,company_id,doc_type,status,issue_date,point_of_sale,customer_kind,technician_id,internal_remito_type,subtotal,tax_total,total,created_by)
values(pg_temp.brand_qid('internal'),pg_temp.brand_qid('company'),'REMITO','BORRADOR',current_date,1,'INTERNO',pg_temp.brand_qid('tech'),'CUENTA_CORRIENTE',0,0,0,pg_temp.brand_qid('actor'));
insert into public.document_lines(document_id,item_id,sku_snapshot,description,unit,quantity,unit_price,line_total,tax_pct,base_cost_snapshot,line_order,created_by)
values(pg_temp.brand_qid('budget'),pg_temp.brand_qid('item'),'99881','QA producto','un',1,121,121,21,50,1,pg_temp.brand_qid('actor'));
insert into public.document_share_links(company_id,document_id,token,enabled,expires_at,created_by)
values
(pg_temp.brand_qid('company'),pg_temp.brand_qid('budget'),pg_temp.brand_qid('open')::text,true,null,pg_temp.brand_qid('actor')),
(pg_temp.brand_qid('company'),pg_temp.brand_qid('internal'),pg_temp.brand_qid('blocked')::text,true,null,pg_temp.brand_qid('actor')),
(pg_temp.brand_qid('company'),pg_temp.brand_qid('budget'),pg_temp.brand_qid('expired')::text,true,now()-interval '1 day',pg_temp.brand_qid('actor')),
(pg_temp.brand_qid('company'),pg_temp.brand_qid('budget'),pg_temp.brand_qid('revoked')::text,false,null,pg_temp.brand_qid('actor')),
(pg_temp.brand_qid('other'),pg_temp.brand_qid('budget'),pg_temp.brand_qid('wrong_tenant')::text,true,null,pg_temp.brand_qid('actor'));
grant select on qa_identity_ids to anon;
grant execute on function pg_temp.brand_qid(text) to anon;
set local role anon;
do $$declare p jsonb; k text; begin
 p:=public.get_public_document_payload(pg_temp.brand_qid('open')::text);
 if p->>'status'<>'ok' or not (p->>'registered_customer')::boolean then raise exception 'Commercial payload unavailable'; end if;
 if p#>>'{company,phone}'<>'1111' or p#>>'{company,whatsapp}'<>'2222' or p#>>'{company,address}'<>'QA Dirección' or p#>>'{company,primary_color}'<>'#15354d' then raise exception 'Brand allowlist mismatch'; end if;
 if p#>>'{company,document_tagline}' is not null or (p#>>'{document,total}')::numeric<>121 then raise exception 'Slogan/total altered'; end if;
 if p->'document' ?| array['id','company_id','customer_id','technician_id','service_id','origin_document_id','created_by','price_list_id','created_at'] then raise exception 'Private document fields exposed'; end if;
 if p#>>'{lines,0,sku_snapshot}'<>'99881' or (p#>>'{lines,0,line_total}')::numeric<>121 then raise exception 'Line snapshot mismatch'; end if;
 if (p->'lines'->0) ?| array['id','item_id','base_cost_snapshot','manual_margin_pct','pricing_mode','price_overridden_by','created_by'] then raise exception 'Private line fields exposed'; end if;
 foreach k in array array['blocked','wrong_tenant'] loop
   if public.get_public_document_payload(pg_temp.brand_qid(k)::text)->>'status'<>'not_found' then raise exception 'Private or wrong-tenant link returned'; end if;
 end loop;
 if public.get_public_document_payload(pg_temp.brand_qid('expired')::text)->>'status'<>'expired' or public.get_public_document_payload(pg_temp.brand_qid('revoked')::text)->>'status'<>'revoked' then raise exception 'Link status mismatch'; end if;
end $$;
reset role;
do $$ begin
 if (select last_accessed_at from public.document_share_links where token=pg_temp.brand_qid('open')::text) is null then raise exception 'Valid link access not recorded'; end if;
 if exists(select 1 from public.document_share_links where token in (pg_temp.brand_qid('blocked')::text,pg_temp.brand_qid('wrong_tenant')::text,pg_temp.brand_qid('expired')::text,pg_temp.brand_qid('revoked')::text) and last_accessed_at is not null) then raise exception 'Denied link counted'; end if;
end $$;
select 'PASS: public presentation identity, commercial allowlist, invalid/internal links, unchanged financial snapshots' as result;
