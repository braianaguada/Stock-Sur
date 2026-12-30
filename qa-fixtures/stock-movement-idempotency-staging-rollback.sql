-- Random synthetic tenant/users; all writes rolled back.
begin;
create temporary table qa_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_ids(k) values ('company'),('actor'),('viewer'),('member'),('view_member'),('item'),('movement'),('movement_null'),('out'),('adjust_add'),('adjust_remove'),('other'),('other_item'),('other_member');
create function pg_temp.qa_id(p text) returns uuid language sql stable as $$select id from qa_ids where k=p$$;
grant select on qa_ids to authenticated;
grant execute on function pg_temp.qa_id(text) to authenticated;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-stock-'||id||'@example.invalid','{"full_name":"QA stock"}','authenticated','authenticated' from qa_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',pg_temp.qa_id('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qa_id('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) select id,'QA stock UUID','qa-stock-'||id,'ACTIVE',pg_temp.qa_id('actor') from qa_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values(pg_temp.qa_id('member'),pg_temp.qa_id('actor'),pg_temp.qa_id('company'),'ACTIVE'),(pg_temp.qa_id('view_member'),pg_temp.qa_id('viewer'),pg_temp.qa_id('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qa_id('member'),id,'ALLOW' from public.permissions where code in ('stock.view','stock.edit');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qa_id('view_member'),id,'ALLOW' from public.permissions where code='stock.view';
insert into public.items(id,company_id,name,sku,unit,created_by) values(pg_temp.qa_id('item'),pg_temp.qa_id('company'),'QA UUID item','990001','m',pg_temp.qa_id('actor'));
insert into public.company_users(id,user_id,company_id,status) values(pg_temp.qa_id('other_member'),pg_temp.qa_id('actor'),pg_temp.qa_id('other'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qa_id('other_member'),id,'ALLOW' from public.permissions where code in ('stock.view','stock.edit');
insert into public.items(id,company_id,name,sku,unit,created_by) values(pg_temp.qa_id('other_item'),pg_temp.qa_id('other'),'QA other item','990002','m',pg_temp.qa_id('actor'));
delete from public.company_users where id=pg_temp.qa_id('other_member');
set local role authenticated;
do $$ declare c uuid:=pg_temp.qa_id('company'); i uuid:=pg_temp.qa_id('item'); m uuid:=pg_temp.qa_id('movement'); n uuid:=pg_temp.qa_id('movement_null'); begin
 perform public.register_manual_stock_movement_atomic(c,i,m,'IN',1.25,' QA referencia ',0,'QA proveedor');
 if not exists(select 1 from public.stock_movements where id=m and company_id=c and item_id=i and type='IN' and quantity=1.25 and reference=' QA referencia ' and created_by=auth.uid() and unit_cost_ars=0 and purchase_supplier='QA proveedor') then raise exception 'Readback mismatch';end if;
 begin
   perform public.register_manual_stock_movement_atomic(c,i,m,'IN',1.25,' QA referencia ',0,'QA proveedor');
   perform public.register_manual_stock_movement_atomic(c,i,m,'IN',1.25,' QA referencia ',null,'QA proveedor');
   raise exception 'different payload succeeded';
 exception when unique_violation then null;end;
 if (select count(*) from public.stock_movements where company_id=c and item_id=i)<>1 then raise exception 'duplicate allocation';end if;
 if not exists(select 1 from jsonb_array_elements(public.get_stock_overview(c)) r where r->>'item_id'=i::text and (r->>'total')::numeric=1.25) then raise exception 'duplicate balance';end if;
 perform public.register_manual_stock_movement_atomic(c,i,n,'IN',0.25,null,null,null);
 if not exists(select 1 from public.stock_movements where id=n and reference is null and unit_cost_ars is null and purchase_supplier is null) then raise exception 'null readback';end if;

 perform public.register_manual_stock_movement_atomic(c,i,pg_temp.qa_id('out'),'OUT',0.5,'Salida QA',null,null);
 perform public.register_manual_stock_movement_atomic(c,i,pg_temp.qa_id('adjust_add'),'ADJUSTMENT',0.75,null,5,'QA');
 perform public.register_manual_stock_movement_atomic(c,i,pg_temp.qa_id('adjust_remove'),'ADJUSTMENT',-1,null,null,null);
 perform public.register_manual_stock_movement_atomic(c,i,pg_temp.qa_id('adjust_remove'),'ADJUSTMENT',-1,null,null,null);
 if not exists(select 1 from jsonb_array_elements(public.get_stock_overview(c)) r where r->>'item_id'=i::text and (r->>'total')::numeric=0.75) then raise exception 'OUT/adjustment balance';end if;
 if (select count(*) from public.stock_movements where company_id=c and item_id=i)<>5 then raise exception 'replay created extra rows';end if;
 begin
   perform public.register_manual_stock_movement_atomic(c,pg_temp.qa_id('other_item'),gen_random_uuid(),'IN',1,null,null,null);
   raise exception 'cross tenant item allowed';
 exception when invalid_parameter_value then null;end;
 begin
   perform public.register_manual_stock_movement_atomic(pg_temp.qa_id('other'),pg_temp.qa_id('other_item'),gen_random_uuid(),'IN',1,null,null,null);
   raise exception 'cross tenant company allowed';
 exception when insufficient_privilege then null;end;
 begin
   perform public.register_manual_stock_movement_atomic(c,i,gen_random_uuid(),'OUT',1,null,0,'QA');
   raise exception 'out purchase cost accepted';
 exception when invalid_parameter_value then null;end;
end $$;
select set_config('request.jwt.claim.sub',pg_temp.qa_id('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qa_id('viewer'),'role','authenticated')::text,true);
do $$ begin
 if not exists(select 1 from public.stock_movements where id=pg_temp.qa_id('movement') and company_id=pg_temp.qa_id('company') and created_by=pg_temp.qa_id('actor')) then raise exception 'viewer cannot verify';end if;
 begin
   perform public.register_manual_stock_movement_atomic(pg_temp.qa_id('company'),pg_temp.qa_id('item'),gen_random_uuid(),'IN',1,null,null,null);
   raise exception 'viewer wrote';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: atomic manual UUID RPC, exact readback, replay and mismatched UUID, OUT and +/- adjustment, NULL vs zero, stock.view-only and cross-company' as result;
rollback;
