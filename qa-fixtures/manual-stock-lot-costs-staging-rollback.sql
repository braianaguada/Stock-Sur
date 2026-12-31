-- Run after 076000 inside an outer BEGIN/ROLLBACK. Synthetic tenants only.
create temporary table qa_lot_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_lot_ids(k) values ('company'),('other'),('actor'),('viewer'),('stock_editor'),('member'),('viewer_member'),('stock_member'),('supplier'),('other_supplier'),('create'),('create_bad'),('create_unknown'),('create_zero'),('create_legacy'),('entry'),('entry2'),('entrybad'),('revision'),('revision2'),('revision3'),('revision4');
create function pg_temp.qlot(p text) returns uuid language sql stable as $$select id from qa_lot_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role) select id,'qa-lot-'||id||'@example.invalid','{"full_name":"QA lotes"}','authenticated','authenticated' from qa_lot_ids where k in ('actor','viewer','stock_editor');
select set_config('request.jwt.claim.sub',pg_temp.qlot('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qlot('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) select id,'QA Lotes '||k,'qa-lotes-'||id,'ACTIVE',pg_temp.qlot('actor') from qa_lot_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values(pg_temp.qlot('member'),pg_temp.qlot('actor'),pg_temp.qlot('company'),'ACTIVE'),(pg_temp.qlot('viewer_member'),pg_temp.qlot('viewer'),pg_temp.qlot('company'),'ACTIVE'),(pg_temp.qlot('stock_member'),pg_temp.qlot('stock_editor'),pg_temp.qlot('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qlot('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qlot('viewer_member'),id,'ALLOW' from public.permissions where code='stock.view';
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qlot('stock_member'),id,'ALLOW' from public.permissions where code in ('stock.view','stock.edit');
insert into public.suppliers(id,company_id,name) values(pg_temp.qlot('supplier'),pg_temp.qlot('company'),'QA proveedor lote'),(pg_temp.qlot('other_supplier'),pg_temp.qlot('other'),'QA otro proveedor');
grant select on qa_lot_ids to authenticated;grant execute on function pg_temp.qlot(text) to authenticated;
set local role authenticated;
do $$declare c uuid:=pg_temp.qlot('company'); i public.items; j public.items; z public.items; legacy public.items;
 r public.stock_movements; lot uuid; second uuid; ev jsonb; val jsonb; old_alloc uuid; old_alloc_count int; p jsonb; base numeric;
begin
 p:=jsonb_build_object('name','QA Manguera','sku','001234','unit','m','initial_unit_cost_ars',1000,'initial_supplier_id',pg_temp.qlot('supplier'),'initial_cost_unknown_confirmed',false);
 i:=public.create_item_complete(c,pg_temp.qlot('create'),p,1450,500,'[]','{}');
 if (public.create_item_complete(c,pg_temp.qlot('create'),p,1450,500,'[]','{}')).id<>i.id then raise exception 'QA alta retry';end if;
 select base_cost into base from public.item_pricing_base where company_id=c and item_id=i.id;
 if base is distinct from 1450 then raise exception 'QA base independiente %',base;end if;
 r:=public.register_item_stock_entry_atomic_v2(c,i.id,pg_temp.qlot('entry'),400,1200,pg_temp.qlot('supplier'),false);
 if r.unit_cost_ars<>1200 or r.purchase_supplier is distinct from 'QA proveedor lote' then raise exception 'QA cost and supplier';end if;
 if (public.register_item_stock_entry_atomic_v2(c,i.id,pg_temp.qlot('entry'),400,1200,pg_temp.qlot('supplier'),false)).id<>r.id then raise exception 'QA entrada retry';end if;
 begin perform public.register_item_stock_entry_atomic_v2(c,i.id,pg_temp.qlot('entry'),400,999,null,false);raise exception 'QA conflicting entry';exception when invalid_parameter_value then null;end;
 begin perform public.register_item_stock_entry_atomic_v2(c,i.id,pg_temp.qlot('entrybad'),10,null,null,false);raise exception 'QA unknown implicit';exception when invalid_parameter_value then null;end;
 begin perform public.register_item_stock_entry_atomic_v2(c,i.id,pg_temp.qlot('entrybad'),10,3,pg_temp.qlot('other_supplier'),false);raise exception 'QA cross supplier';exception when invalid_parameter_value then null;end;
 begin perform public.create_item_complete(c,pg_temp.qlot('create_bad'),jsonb_build_object('name','QA bad','sku','001235','unit','m','initial_unit_cost_ars',null,'initial_cost_unknown_confirmed',false),100,10,'[]','{}');raise exception 'QA alta implicit lot cost';exception when invalid_parameter_value then null;end;
 val:=public.get_stock_purchase_valuation(c);
 if (val->>'known_value')::numeric<>980000 or (select sum(quantity) from public.stock_movements where company_id=c and item_id=i.id)<>900 then raise exception 'QA 500@1000+400@1200 %',val;end if;
 select id into lot from public.stock_cost_lots where company_id=c and item_id=i.id and received_quantity=500;
 select id into second from public.stock_cost_lots where company_id=c and item_id=i.id and received_quantity=400;
 insert into public.stock_movements(company_id,item_id,type,quantity,created_by) values(c,i.id,'OUT',200,pg_temp.qlot('actor'));
 select id into old_alloc from public.stock_cost_allocations where company_id=c and lot_id=lot and quantity=-200;
 if old_alloc is null then raise exception 'QA FIFO consumed wrong lot';end if;
 select count(*) into old_alloc_count from public.stock_cost_allocations where company_id=c;
 begin perform public.correct_stock_lot_unit_cost(c,lot,1100,'Corrección documental','QA remito 1','DOCUMENTED',null,pg_temp.qlot('revision'),500);raise exception 'QA stale balance';exception when serialization_failure then null;end;
 ev:=public.correct_stock_lot_unit_cost(c,lot,1100,'Corrección documental','QA remito 1','DOCUMENTED',null,pg_temp.qlot('revision'),300);
 if (ev->>'balance_at_confirmation')::numeric<>300 or (ev->>'previous_unit_cost')::numeric<>1000 then raise exception 'QA revision partial %',ev;end if;
 if not (public.correct_stock_lot_unit_cost(c,lot,1100,'Corrección documental','QA remito 1','DOCUMENTED',null,pg_temp.qlot('revision'),300)->>'replayed')::boolean then raise exception 'QA correction retry';end if;
 begin perform public.correct_stock_lot_unit_cost(c,lot,1101,'Corrección','QA 2','DOCUMENTED',null,pg_temp.qlot('revision2'),300);raise exception 'QA stale revision';exception when serialization_failure then null;end;
 if (public.get_stock_purchase_valuation(c)->>'known_value')::numeric<>810000 then raise exception 'QA corrected remaining only';end if;
 if (select count(*) from public.stock_cost_allocations where company_id=c)<>old_alloc_count
 or not exists(select 1 from public.stock_cost_allocations where id=old_alloc and quantity=-200 and manual_cost_revision_id is null and manual_unit_cost_snapshot is null)
 or (select unit_cost_ars from public.stock_cost_lots where id=lot)<>1000
 or (select base_cost from public.item_pricing_base where company_id=c and item_id=i.id)<>1450 then raise exception 'QA historical allocations/base rewritten';end if;
 insert into public.stock_movements(company_id,item_id,type,quantity,created_by) values(c,i.id,'OUT',100,pg_temp.qlot('actor'));
 if not exists(select 1 from public.stock_cost_allocations where lot_id=lot and quantity=-100 and manual_cost_revision_id=pg_temp.qlot('revision') and manual_unit_cost_snapshot=1100) then raise exception 'QA future FIFO cost snapshot';end if;
 ev:=public.correct_stock_lot_unit_cost(c,lot,1150,'Nueva referencia','QA 3','ESTIMATED',pg_temp.qlot('revision'),pg_temp.qlot('revision2'),200);
 val:=public.get_stock_purchase_valuation(c);
 if (val->>'known_value')::numeric<>480000 or (val->>'estimated_value')::numeric<>230000 or (val->>'estimated_items')::int<>1 then raise exception 'QA estimated separated %',val;end if;
 insert into public.stock_movements(company_id,item_id,type,quantity,created_by) values(c,i.id,'OUT',100,pg_temp.qlot('actor'));
 if not exists(select 1 from public.stock_cost_allocations where lot_id=lot and quantity=-100 and manual_cost_revision_id=pg_temp.qlot('revision2') and manual_unit_cost_snapshot is null)
 or not exists(select 1 from public.stock_cost_allocations where lot_id=lot and quantity=-100 and manual_cost_revision_id=pg_temp.qlot('revision') and manual_unit_cost_snapshot=1100) then raise exception 'QA estimate not historical cost';end if;
 ev:=public.correct_stock_lot_unit_cost(c,lot,0,'Bonificación documentada','QA nota 4','DOCUMENTED',pg_temp.qlot('revision2'),pg_temp.qlot('revision3'),100);
 val:=public.get_stock_purchase_valuation(c);
 if (val->>'estimated_items')::int<>0 or (val->>'known_value')::numeric<>480000 or (val->>'known_items')::int<>1 then raise exception 'QA explicit zero is known %',val;end if;
 j:=public.create_item_complete(c,pg_temp.qlot('create_unknown'),jsonb_build_object('name','QA desconocido','sku','001236','unit','un','initial_unit_cost_ars',null,'initial_cost_unknown_confirmed',true),2000,3,'[]','{}');
 z:=public.create_item_complete(c,pg_temp.qlot('create_zero'),jsonb_build_object('name','QA cero','sku','001237','unit','un','initial_unit_cost_ars',0,'initial_cost_unknown_confirmed',false),null,2,'[]','{}');
 legacy:=public.create_item_complete(c,pg_temp.qlot('create_legacy'),jsonb_build_object('name','QA antiguo','sku','001238','unit','un'),555,2,'[]','{}');
 if not exists(select 1 from public.stock_cost_lots where company_id=c and item_id=j.id and unit_cost_ars is null)
 or not exists(select 1 from public.stock_cost_lots where company_id=c and item_id=z.id and unit_cost_ars=0)
 or not exists(select 1 from public.stock_cost_lots where company_id=c and item_id=legacy.id and unit_cost_ars is null)
 then raise exception 'QA zero unknown legacy distinct';end if;
 if (select count(*) from public.stock_movements where company_id=c)<>8 or (select count(*) from public.cash_sales where company_id=c)<>0 or (select count(*) from public.cash_expenses where company_id=c)<>0 then raise exception 'QA no extra stock/Caja';end if;
 if not exists(select 1 from jsonb_array_elements(public.list_stock_cost_lots(c,i.id)) x where (x->>'id')::uuid=lot and (x->>'manual_revision')::int=3 and jsonb_array_length(x->'manual_cost_history')=3) then raise exception 'QA history response';end if;
 begin perform 1 from public.manual_stock_lot_cost_events;raise exception 'QA raw audit access';exception when insufficient_privilege then null;end;
end $$;
reset role;

select set_config('request.jwt.claim.sub',pg_temp.qlot('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qlot('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare c uuid:=pg_temp.qlot('company'); i uuid; l uuid; begin
 select id into i from public.items where company_id=c and sku='001234';select id into l from public.stock_cost_lots where company_id=c and item_id=i and received_quantity=500;
 if exists(select 1 from jsonb_array_elements(public.list_stock_cost_lots(c,i)) x where (x->>'can_correct_cost')::boolean or jsonb_array_length(x->'manual_cost_history')>0) then raise exception 'QA read-only audit controls';end if;
 begin perform public.correct_stock_lot_unit_cost(c,l,1200,'x','y','DOCUMENTED',null,gen_random_uuid(),100);raise exception 'QA viewer corrected';exception when insufficient_privilege then null;end;
 begin perform public.register_item_stock_entry_atomic_v2(c,i,gen_random_uuid(),1,0,null,false);raise exception 'QA viewer entry';exception when insufficient_privilege then null;end;
 begin perform public.list_stock_cost_lots(pg_temp.qlot('other'),i);raise exception 'QA cross tenant';exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qlot('stock_editor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qlot('stock_editor'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare c uuid:=pg_temp.qlot('company'); i uuid; l uuid; begin
 select id into i from public.items where company_id=c and sku='001236';
 select id into l from public.stock_cost_lots where company_id=c and item_id=i and received_quantity=3;
 perform public.correct_stock_lot_unit_cost(c,l,55,'Costo inventario documentado','QA recibo 5','DOCUMENTED',null,pg_temp.qlot('revision4'),3);
 perform public.register_item_stock_entry_atomic_v2(c,i,pg_temp.qlot('entry2'),2,null,null,true);
end $$;
reset role;
select 'PASS: explicit lot acquisition cost, independent base, FIFO 980000, partial current correction, future documented consumption snapshot, estimates separated, zero/unknown, legacy, idempotency and tenant roles' as result;
