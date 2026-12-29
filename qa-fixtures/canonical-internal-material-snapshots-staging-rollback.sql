-- Synthetic only, run after 074500 with outer BEGIN/ROLLBACK. No real catalog/document writes.
create temporary table qa_canon_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_canon_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('view_member'),('item'),('legacy'),('empty'),('tech'),('d1'),('d2'),('ret');
create function pg_temp.qcanon(p text) returns uuid language sql stable as $$select id from qa_canon_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-snapshot-'||id||'@example.invalid','{"full_name":"QA snapshot"}','authenticated','authenticated' from qa_canon_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',pg_temp.qcanon('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qcanon('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by)
 select id,'QA Canon '||k,'qa-canon-'||id,'ACTIVE',pg_temp.qcanon('actor') from qa_canon_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status)
 values(pg_temp.qcanon('member'),pg_temp.qcanon('actor'),pg_temp.qcanon('company'),'ACTIVE'),(pg_temp.qcanon('view_member'),pg_temp.qcanon('viewer'),pg_temp.qcanon('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qcanon('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qcanon('view_member'),id,'ALLOW' from public.permissions where code='documents.view';
insert into public.technicians(id,company_id,name,created_by) values(pg_temp.qcanon('tech'),pg_temp.qcanon('company'),'QA técnico',pg_temp.qcanon('actor'));
insert into public.items(id,company_id,name,sku,unit,category,brand,model,attributes,characteristics_v2,created_by) values
 (pg_temp.qcanon('item'),pg_temp.qcanon('company'),'QA Manguera PVC','000101','m','QA','  Marca   X ','marca x','Atributos viejos | null',
 '[{"key":"material","label":"Material","value":"PVC","unit":null,"commercial":true,"order":10},{"key":"diametro","label":"Diámetro","value":"3/8","unit":"pulg","commercial":true,"order":20},{"key":"interno","label":"Nota","value":"PRIVADO-QA-123","unit":null,"commercial":false,"order":30}]',pg_temp.qcanon('actor')),
 (pg_temp.qcanon('legacy'),pg_temp.qcanon('company'),'QA Tubo','000102','m','QA','QA Tubo','X200','X200 | 2 mm | NaN | null',null,pg_temp.qcanon('actor')),
 (pg_temp.qcanon('empty'),pg_temp.qcanon('company'),'QA Válvula','000103','un','QA',null,null,'Atributo viejo oculto','[]',pg_temp.qcanon('actor'));
insert into public.stock_movements(company_id,item_id,type,quantity,unit_cost_ars,created_by)
 select pg_temp.qcanon('company'),id,'IN',100,100,pg_temp.qcanon('actor') from qa_canon_ids where k in ('item','legacy','empty');
grant select on qa_canon_ids to authenticated;grant execute on function pg_temp.qcanon(text) to authenticated;
-- SQL formatter and frontend semantics match on canonical/null/empty, placeholders and duplicates.
do $$begin
 if public._item_commercial_description('  QA   Tubo  ','QA Tubo','X200','X200 |  2   mm | NaN | null | undefined',null) is distinct from 'QA Tubo - X200 | 2 mm'
 then raise exception 'QA exact legacy formatter';end if;
 if public._item_commercial_description(' QA Válvula ',null,null,'Atributo viejo oculto','[]') is distinct from 'QA Válvula'
 then raise exception 'QA reviewed empty must hide legacy';end if;
 if public._item_commercial_description('QA Manguera PVC','  Marca   X ','marca x','Atributos viejos',
 '[{"key":"material","label":"Material","value":"PVC","unit":null,"commercial":true,"order":10},{"key":"diametro","label":"Diámetro","value":"3/8","unit":"pulg","commercial":true,"order":20},{"key":"interno","label":"Nota","value":"PRIVADO-QA-123","unit":null,"commercial":false,"order":30}]')
 is distinct from 'QA Manguera PVC · Marca X · Diámetro: 3/8 pulg' then raise exception 'QA canonical exact formatter';end if;
end $$;
set local role authenticated;
do $$declare c uuid:=pg_temp.qcanon('company'); i uuid:=pg_temp.qcanon('item'); old_d uuid:=pg_temp.qcanon('d1'); new_d uuid:=pg_temp.qcanon('d2'); tech uuid:=pg_temp.qcanon('tech'); l uuid; r jsonb; p jsonb; v_stock numeric; before_text text:='QA Manguera PVC · Marca X · Diámetro: 3/8 pulg';
begin
 if not exists(select 1 from public.search_internal_material_items_v2(c,'diámetro 3/8',20) q where q.id=i and q.characteristics_v2 is not null and q.stock=100 and q.sku='000101')
 then raise exception 'QA picker v2 canonical/stock';end if;
 if exists(select 1 from public.search_internal_material_items_v2(c,'PRIVADO-QA-123',20)) then raise exception 'QA hidden private searchable';end if;
 if exists(select 1 from public.search_internal_material_items_v2(pg_temp.qcanon('other'),'PVC',20)) then raise exception 'QA cross company picker';end if;
 p:=jsonb_build_array(jsonb_build_object('item_id',i,'quantity',2,'unit','m'),jsonb_build_object('item_id',pg_temp.qcanon('legacy'),'quantity',1,'unit','m'),jsonb_build_object('item_id',pg_temp.qcanon('empty'),'quantity',1,'unit','un'));
 perform public.create_internal_material_withdrawal(c,old_d,tech,'QA destino',null,1,p);
 if not exists(select 1 from public.document_lines where document_id=old_d and item_id=i and description=before_text and sku_snapshot='000101' and unit='m' and unit_price=0 and line_total=0)
 or not exists(select 1 from public.document_lines where document_id=old_d and item_id=pg_temp.qcanon('legacy') and description='QA Tubo - X200 | 2 mm')
 or not exists(select 1 from public.document_lines where document_id=old_d and item_id=pg_temp.qcanon('empty') and description='QA Válvula')
 then raise exception 'QA new internal snapshot canonical/null/empty';end if;
 if (select count(*) from public.document_lines where document_id=old_d and description like '%PRIVADO-QA-123%')<>0 then raise exception 'QA private description exposed';end if;
 -- The catalog is intentionally renamed and its commercial characteristic replaced.
 update public.items set name='QA nueva manguera',sku='000104',characteristics_v2='[{"key":"diametro","label":"Diámetro","value":"1/2","unit":"pulg","commercial":true,"order":20}]' where id=i and company_id=c;
 p:=jsonb_build_array(jsonb_build_object('item_id',i,'quantity',3,'unit','m'));
 perform public.update_internal_material_withdrawal(c,old_d,'QA destino editado',p);
 if not exists(select 1 from public.document_lines where document_id=old_d and item_id=i and description=before_text and sku_snapshot='000101' and unit='m' and quantity=3 and unit_price=0)
 then raise exception 'QA draft quantity edit recomputed identity';end if;
 if (select count(*) from public.document_lines where document_id=old_d)<>1 then raise exception 'QA removed lines remain';end if;
 perform public.create_internal_material_withdrawal(c,new_d,tech,'QA nuevo destino',null,1,jsonb_build_array(jsonb_build_object('item_id',i,'quantity',1,'unit','m')));
 if not exists(select 1 from public.document_lines where document_id=new_d and item_id=i and description='QA nueva manguera · Marca X · Diámetro: 1/2 pulg' and sku_snapshot='000104' and quantity=1)
 then raise exception 'QA next draft does not use new catalog identity';end if;
 select coalesce(sum(public.stock_quantity_delta(type::text,quantity)),0) into v_stock from public.stock_movements where company_id=c and item_id=i;
 if v_stock<>100 then raise exception 'QA draft touched stock';end if;
 perform public.issue_document(old_d);
 if (select coalesce(sum(public.stock_quantity_delta(type::text,quantity)),0) from public.stock_movements where company_id=c and item_id=i)<>97 then raise exception 'QA stock issue';end if;
 select id into strict l from public.document_lines where document_id=old_d and item_id=i;
 begin perform public.update_internal_material_withdrawal(c,old_d,'No cambiar',p);raise exception 'QA should reject issued edit';exception when others then if sqlerrm='QA should reject issued edit' then raise;end if;end;
 r:=public.save_remito_return_atomic(c,old_d,null,jsonb_build_array(jsonb_build_object('origin_line_id',l,'quantity',1)),'QA devolución',true,pg_temp.qcanon('ret'),null);
 if not exists(select 1 from public.document_lines dl join public.documents d on d.id=dl.document_id where d.origin_document_id=old_d and d.status='EMITIDO' and dl.origin_line_id=l and dl.description=before_text and dl.sku_snapshot='000101')
 then raise exception 'QA return must copy source description/SKU %',r;end if;
 if not exists(select 1 from public.document_lines where document_id=old_d and item_id=i and description=before_text and sku_snapshot='000101' and quantity=3) then raise exception 'QA issued snapshot changed';end if;
 if exists(select 1 from public.cash_sales where document_id in(old_d,new_d) or document_id in(select id from public.documents where origin_document_id=old_d))
 then raise exception 'QA financial side effect';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qcanon('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qcanon('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.search_internal_material_items_v2(pg_temp.qcanon('company'),'manguera',20)) then raise exception 'QA no stock permission';end if;
 if public.get_internal_material_draft(pg_temp.qcanon('company'),pg_temp.qcanon('d1'))->'lines'->0->>'description' is distinct from 'QA Manguera PVC · Marca X · Diámetro: 3/8 pulg'
 then raise exception 'QA historical snapshot read';end if;
 begin perform public._item_commercial_description('name',null,null,null,'[]');raise exception 'QA helper exposed';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: canonical/null/empty formatter, private values excluded, picker permission and stock, saved draft identity survives catalog rename/SKU and qty edit, issued and return snapshots immutable' as result;

