-- Synthetic data only: execute after 074000 inside BEGIN/ROLLBACK wrapper.
create temporary table qa_norm_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_norm_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('viewer_member'),('supplier'),('other_supplier'),('op_create'),('op_conflict'),('op_apply'),('op_invalid'),('op_stale'),('op_empty'),('op_other'),('legacy_item');
create function pg_temp.qnorm(p text) returns uuid language sql stable as $$select id from qa_norm_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role) select id,'qa-norm-'||id||'@example.invalid','{"full_name":"QA características"}','authenticated','authenticated' from qa_norm_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',pg_temp.qnorm('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qnorm('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) select id,'QA Normalización '||k,'qa-norm-'||id,'ACTIVE',pg_temp.qnorm('actor') from qa_norm_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values(pg_temp.qnorm('member'),pg_temp.qnorm('actor'),pg_temp.qnorm('company'),'ACTIVE'),(pg_temp.qnorm('viewer_member'),pg_temp.qnorm('viewer'),pg_temp.qnorm('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qnorm('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qnorm('viewer_member'),id,'ALLOW' from public.permissions where code='stock.view';
insert into public.suppliers(id,company_id,name) values(pg_temp.qnorm('supplier'),pg_temp.qnorm('company'),'QA proveedor'),(pg_temp.qnorm('other_supplier'),pg_temp.qnorm('other'),'QA otro proveedor');
insert into public.items(id,company_id,name,sku,unit,category,attributes,structured_attributes,description,technical_notes,created_by)
 values(pg_temp.qnorm('legacy_item'),pg_temp.qnorm('company'),'mAnGuErA CRISTAL KX999 PVC 3/8','000123','m','Mangueras','R410A | 220 V','{"Material":"PVC"}','Descripción anterior intacta','Nota técnica privada',pg_temp.qnorm('actor'));
grant select on qa_norm_ids to authenticated;grant execute on function pg_temp.qnorm(text) to authenticated;
set local role authenticated;
do $$ declare c uuid:=pg_temp.qnorm('company'); i uuid:=pg_temp.qnorm('legacy_item'); data public.items%rowtype; replay public.items%rowtype; old_version timestamptz; canon jsonb;
 r jsonb; ap jsonb; event_id uuid; edited_at timestamptz; begin
 canon:='[{"key":"material","label":"Material","value":"PVC","unit":null,"commercial":true,"order":10},{"key":"diametro","label":"Diámetro","value":"3/8","unit":null,"commercial":true,"order":20},{"key":"interno","label":"Uso interno","value":"MATERIALINTERNO42","unit":null,"commercial":false,"order":30}]';
 data:=public.create_item_complete(c,pg_temp.qnorm('op_create'),jsonb_build_object('name','QA válvula','sku','000012','unit','un','supplier_id',pg_temp.qnorm('supplier'),'initial_supplier_code','000AC','characteristics_v2',canon),null,0,'["000AC"]','{}');
 replay:=public.create_item_complete(c,pg_temp.qnorm('op_create'),jsonb_build_object('name','QA válvula','sku','000012','unit','un','supplier_id',pg_temp.qnorm('supplier'),'initial_supplier_code','000AC','characteristics_v2',canon),null,0,'["000AC"]','{}');
 if data.id<>replay.id or data.sku<>'000012' or data.characteristics_v2 is distinct from canon then raise exception 'QA atomic create/canonical/SKU';end if;
 if (select count(*) from public.item_aliases where company_id=c and item_id=data.id and supplier_id=pg_temp.qnorm('supplier') and is_supplier_code and alias='000ac')<>1 then raise exception 'QA supplier alias';end if;
 begin
  perform public.create_item_complete(c,pg_temp.qnorm('op_conflict'),jsonb_build_object('name','QA conflicto','unit','un','supplier_id',pg_temp.qnorm('supplier'),'initial_supplier_code','000ac'),null,0,'[]','{}');raise exception 'QA duplicate supplier alias';
 exception when unique_violation then null;end;
 begin
  perform public.create_item_complete(c,pg_temp.qnorm('op_other'),jsonb_build_object('name','QA conflicto','unit','un','supplier_id',pg_temp.qnorm('other_supplier'),'initial_supplier_code','000ac'),null,0,'[]','{}');raise exception 'QA cross tenant supplier';
 exception when invalid_parameter_value then null;end;
 select updated_at into old_version from public.items where company_id=c and id=i;
 r:=public.list_item_normalization_candidates(c,'000123',1,30);
 if (r->>'total')::int<>1 or jsonb_typeof(r->'rows'->0->'characteristics_v2')<>'null' then raise exception 'QA legacy preview %',r;end if;
 begin
  perform public.apply_reviewed_item_normalization(c,pg_temp.qnorm('op_invalid'),jsonb_build_array(jsonb_build_object('item_id',i,'expected_updated_at',old_version,'name','Manguera cristal','characteristics_v2',canon,'accepted',false)));
  raise exception 'QA not reviewed';
 exception when invalid_parameter_value then null;end;
 begin
  perform public.apply_reviewed_item_normalization(c,pg_temp.qnorm('op_stale'),jsonb_build_array(jsonb_build_object('item_id',i,'expected_updated_at',old_version-interval '1 second','name','Manguera cristal','characteristics_v2',canon,'accepted',true)));
  raise exception 'QA stale transaction';
 exception when serialization_failure then null;end;
 ap:=jsonb_build_array(jsonb_build_object('item_id',i,'expected_updated_at',old_version,'name','Manguera cristal','characteristics_v2',canon,'accepted',true));
 r:=public.apply_reviewed_item_normalization(c,pg_temp.qnorm('op_apply'),ap);
 if (r->>'applied')::int<>1 then raise exception 'QA apply %',r;end if;
 if public.apply_reviewed_item_normalization(c,pg_temp.qnorm('op_apply'),ap) is distinct from r then raise exception 'QA idempotent replay';end if;
 event_id:=(r->'items'->0->>'event_id')::uuid;edited_at:=(r->'items'->0->>'updated_at')::timestamptz;
 if not exists(select 1 from public.items where company_id=c and id=i and sku='000123' and name='Manguera cristal' and legacy_name_before_normalization='mAnGuErA CRISTAL KX999 PVC 3/8' and characteristics_v2=canon
 and attributes='R410A | 220 V' and structured_attributes='{"Material":"PVC"}' and technical_notes='Nota técnica privada' and description='Descripción anterior intacta') then raise exception 'QA legacy fields protected';end if;
 r:=public.list_items_page(c,'KX999 PVC','active','all','all','all','name','asc',1,10);
 if (r->>'total')::int<>1 or r->'items'->0->'characteristics_v2' is distinct from canon then raise exception 'QA catalog v2 or legacy search %',r;end if;
 if not exists(select 1 from public.search_items_v2(c,'diámetro 3/8',20) where id=i and characteristics_v2=canon) then raise exception 'QA new search';end if;
 if exists(select 1 from public.search_items(c,'MATERIALINTERNO42',20)) then raise exception 'QA private value searchable';end if;
 if (public.list_pricing_items_page(c,null,'diámetro 3/8',1,10,'all')->>'totalItems')::int<1 then raise exception 'QA price page canonical search';end if;
 perform public.get_stock_overview(c);
 if (public.list_item_normalization_events(c,1,30)->>'total')::int<>1 then raise exception 'QA event';end if;
 begin
  update public.items set characteristics_v2=canon||jsonb_build_array(canon->0) where company_id=c and id=i;
  raise exception 'QA duplicate characteristic allowed';
 exception when check_violation then null;end;
 r:=public.revert_item_normalization(c,event_id,edited_at);
 if (r->>'reverted_event_id')::uuid<>event_id or not exists(select 1 from public.items where id=i and company_id=c and characteristics_v2 is null and name='mAnGuErA CRISTAL KX999 PVC 3/8' and legacy_name_before_normalization is null) then raise exception 'QA rollback normalization %',r;end if;
 select updated_at into old_version from public.items where company_id=c and id=i;
 r:=public.apply_reviewed_item_normalization(c,pg_temp.qnorm('op_empty'),jsonb_build_array(jsonb_build_object('item_id',i,'expected_updated_at',old_version,'name','mAnGuErA CRISTAL KX999 PVC 3/8','characteristics_v2','[]'::jsonb,'accepted',true)));
 if (r->>'applied')::int<>1 or not exists(select 1 from public.items where id=i and company_id=c and characteristics_v2='[]') then raise exception 'QA intentional empty distinguishes legacy';end if;
 begin perform 1 from public.item_normalization_events;raise exception 'QA raw audit accessible';exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qnorm('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qnorm('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
 begin perform public.apply_reviewed_item_normalization(pg_temp.qnorm('company'),pg_temp.qnorm('op_other'),'[]');raise exception 'QA read only applied';exception when insufficient_privilege then null;end;
 begin perform public.list_item_normalization_events(pg_temp.qnorm('company'),1,30);raise exception 'QA audit visible to readonly';exception when insufficient_privilege then null;end;
 begin perform public.list_item_normalization_candidates(pg_temp.qnorm('other'),'',1,30);raise exception 'QA cross company read';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: canonical characteristics, precise SKU, reviewed apply/replay/revert, old values retained, private search excluded, supplier alias atomic and tenant permissions' as result;

