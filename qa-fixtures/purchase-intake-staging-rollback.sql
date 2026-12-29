
create temporary table qa_purchase_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_purchase_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('view_member'),('item'),('usd_item'),('supplier'),('order'),('close_order'),('line'),('usd_line'),('close_line'),('req1'),('req2'),('req3'),('req4');
create function pg_temp.qid(p text) returns uuid language sql stable as $$select id from qa_purchase_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role) select id,'qa-purchase-'||id||'@example.invalid','{"full_name":"QA Compra"}','authenticated','authenticated' from qa_purchase_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',pg_temp.qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) select id,'QA Compra '||k,'qa-purchase-'||id,'ACTIVE',pg_temp.qid('actor') from qa_purchase_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values(pg_temp.qid('member'),pg_temp.qid('actor'),pg_temp.qid('company'),'ACTIVE'),(pg_temp.qid('view_member'),pg_temp.qid('viewer'),pg_temp.qid('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qid('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qid('view_member'),id,'ALLOW' from public.permissions where code in ('suppliers.view','stock.view');
insert into public.items(id,company_id,name,sku,unit,category,created_by) values(pg_temp.qid('item'),pg_temp.qid('company'),'QA manguera','10001','m','QA',pg_temp.qid('actor')),(pg_temp.qid('usd_item'),pg_temp.qid('company'),'QA tubo','10002','m','QA',pg_temp.qid('actor'));
insert into public.suppliers(id,company_id,name) values(pg_temp.qid('supplier'),pg_temp.qid('company'),'QA Proveedor');

insert into qa_purchase_ids(k) values('intake1'),('intake2'),('intake3'),('row1'),('row2'),('row3'),('row4');
insert into public.supplier_purchase_orders(id,company_id,supplier_id,order_number,status,supplier_name_snapshot,totals_by_currency,created_by) values(pg_temp.qid('order'),pg_temp.qid('company'),pg_temp.qid('supplier'),901,'SENT','QA Proveedor','{"ARS":900000}',pg_temp.qid('actor'));
insert into public.supplier_purchase_order_lines(id,company_id,purchase_order_id,line_order,product_name_snapshot,raw_description_snapshot,quantity,currency,unit_cost) values(pg_temp.qid('line'),pg_temp.qid('company'),pg_temp.qid('order'),1,'QA manguera','Rollo 100m',9,'ARS',100000);
grant select on qa_purchase_ids to authenticated;grant execute on function pg_temp.qid(text) to authenticated;
set local role authenticated;
do $$declare c uuid:=pg_temp.qid('company'); supplier_uuid uuid:=pg_temp.qid('supplier'); order_uuid uuid:=pg_temp.qid('order'); i uuid:=pg_temp.qid('item'); r jsonb; again jsonb; source_path text; lines jsonb; result jsonb; blocked bool; begin
r:=public.create_purchase_intake(c,pg_temp.qid('intake1'),supplier_uuid,order_uuid,'QA-remito1.pdf','application/pdf',100,repeat('1',64));
source_path:=r#>>'{intake,source_path}';
again:=public.create_purchase_intake(c,gen_random_uuid(),supplier_uuid,order_uuid,'QA-remito1.pdf','application/pdf',100,repeat('1',64));
if again#>>'{intake,id}' is distinct from pg_temp.qid('intake1')::text or not (again->>'replayed')::bool then raise exception 'QA duplicate source';end if;
blocked:=false;begin perform public.confirm_purchase_evidence(c,pg_temp.qid('intake1'));exception when others then blocked:=true;end;if not blocked then raise exception 'QA missing file confirmed';end if;
insert into storage.objects(bucket_id,name,metadata) values('purchase-evidence',source_path,'{"size":100,"mimetype":"application/pdf"}');
perform public.confirm_purchase_evidence(c,pg_temp.qid('intake1'));
lines:=jsonb_build_array(jsonb_build_object('source_line_id',pg_temp.qid('row1'),'order_line_id',pg_temp.qid('line'),'item_id',i,'supplier_code','QA-001','description','QA manguera','quantity',5,'conversion_factor',100,'stock_unit','m','sku','10001','currency','ARS','net_cost_per_order_unit',null,'unknown_confirmed',true,'exchange_rate',1,'source_page',1,'verified',true,'save_alias',true));
perform public.save_purchase_intake_review(c,pg_temp.qid('intake1'),0,'REMITO','QA-001',current_date,'OCR sintético',true,lines);
if exists(select 1 from public.stock_movements where company_id=c) then raise exception 'QA draft changed stock';end if;
result:=public.confirm_purchase_intake(c,pg_temp.qid('intake1'),1);
again:=public.confirm_purchase_intake(c,pg_temp.qid('intake1'),1);
if result#>>'{intake,status}' is distinct from 'RECEIVED' or result#>>'{intake,receipt_id}' is distinct from again#>>'{intake,receipt_id}' or not (again->>'replayed')::bool then raise exception 'QA confirmation idempotency';end if;
if (select received_quantity from public.supplier_purchase_order_lines where id=pg_temp.qid('line'))<>5 or (select count(*) from public.stock_movements where company_id=c)<>1 then raise exception 'QA order receipt stock';end if;
r:=public.create_purchase_intake(c,pg_temp.qid('intake2'),supplier_uuid,null,'QA-photo.jpg','image/jpeg',200,repeat('2',64));
source_path:=r#>>'{intake,source_path}';insert into storage.objects(bucket_id,name,metadata) values('purchase-evidence',source_path,'{"size":200,"mimetype":"image/jpeg"}');
perform public.confirm_purchase_evidence(c,pg_temp.qid('intake2'));
lines:=jsonb_build_array(
jsonb_build_object('source_line_id',pg_temp.qid('row2'),'item_id',i,'description','QA manguera adicional','quantity',400,'conversion_factor',1,'stock_unit','m','sku','10001','currency','ARS','net_cost_per_order_unit',1200,'exchange_rate',1,'source_page',1,'verified',true),
jsonb_build_object('source_line_id',pg_temp.qid('row3'),'new_item',jsonb_build_object('name','QA producto nuevo','unit','un','sku',''),'supplier_code','QA-NEW-070','description','QA producto nuevo','quantity',2,'conversion_factor',1,'currency','ARS','net_cost_per_order_unit',1000,'exchange_rate',1,'source_page',1,'verified',true));
perform public.save_purchase_intake_review(c,pg_temp.qid('intake2'),0,'REMITO','QA-002',current_date,'OCR foto sintética',true,lines);
result:=public.confirm_purchase_intake(c,pg_temp.qid('intake2'),1);
if result#>>'{intake,status}' is distinct from 'RECEIVED' then raise exception 'QA direct receipt status';end if;
if (select count(*) from public.purchase_order_receipts where company_id=c and source_kind='DIRECT' and purchase_order_id is null)<>1 or (select count(*) from public.stock_movements where company_id=c)<>3 then raise exception 'QA direct receipt no fake order';end if;
r:=public.create_purchase_intake(c,pg_temp.qid('intake3'),supplier_uuid,null,'QA-duplicate-number.pdf','application/pdf',150,repeat('3',64));source_path:=r#>>'{intake,source_path}';
insert into storage.objects(bucket_id,name,metadata) values('purchase-evidence',source_path,'{"size":150,"mimetype":"application/pdf"}');perform public.confirm_purchase_evidence(c,pg_temp.qid('intake3'));
perform public.save_purchase_intake_review(c,pg_temp.qid('intake3'),0,'REMITO','QA-002',current_date,'duplicado',true,jsonb_build_array(jsonb_build_object('source_line_id',pg_temp.qid('row4'),'item_id',i,'description','QA duplicate','quantity',1,'conversion_factor',1,'stock_unit','m','sku','10001','currency','ARS','net_cost_per_order_unit',1200,'exchange_rate',1,'verified',true)));
blocked:=false;begin perform public.confirm_purchase_intake(c,pg_temp.qid('intake3'),1);exception when others then blocked:=true;end;if not blocked then raise exception 'QA duplicate document posted';end if;
if (select count(*) from public.stock_movements where company_id=c)<>3 then raise exception 'QA duplicate stock';end if;
end $$;
reset role;
do $$declare c uuid:=pg_temp.qid('company'); i uuid:=pg_temp.qid('item'); q numeric;v numeric;unknown numeric; begin
select sum(a.quantity),sum(a.quantity*l.unit_cost_ars) filter(where l.unit_cost_ars is not null),sum(a.quantity) filter(where l.unit_cost_ars is null) into q,v,unknown from public.stock_cost_allocations a join public.stock_cost_lots l on l.id=a.lot_id where l.item_id=i;
if q is distinct from 900 or v is distinct from 480000 or unknown is distinct from 500 then raise exception 'QA unknown vs known valuation % % %',q,v,unknown;end if;
if (select count(*) from jsonb_array_elements(public.suggest_purchase_intake_items(c,pg_temp.qid('supplier'),array['qa-new-070'])) x)<>1 then raise exception 'QA exact supplier suggestion';end if;
if (public.list_purchase_intakes(c,null,pg_temp.qid('supplier'),1,20)->>'total')::int<>2 or (public.list_purchase_intakes(c,pg_temp.qid('order'),pg_temp.qid('supplier'),1,20)->>'total')::int<>1 then raise exception 'QA receipt context mixed';end if;
if (select count(*) from public.item_aliases where company_id=c and supplier_id=pg_temp.qid('supplier') and alias='qa-new-070' and is_supplier_code)<>1 then raise exception 'QA explicit new item alias';end if;
if exists(select 1 from public.cash_sales where company_id=c) or exists(select 1 from public.cash_expenses where company_id=c) or exists(select 1 from public.customer_account_entries where company_id=c) then raise exception 'QA finance mutation';end if;
if (select count(*) from storage.buckets where id='purchase-evidence' and not public)<>1 then raise exception 'QA bucket private';end if;
end $$;
select set_config('request.jwt.claim.sub',pg_temp.qid('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare r jsonb; begin
r:=public.get_purchase_intake(pg_temp.qid('company'),pg_temp.qid('intake2'));
if not public.purchase_evidence_object_access(r->>'source_path',false) or public.purchase_evidence_object_access(r->>'source_path',true) then raise exception 'QA viewer storage policy';end if;
begin perform public.confirm_purchase_intake(pg_temp.qid('company'),pg_temp.qid('intake3'),1);raise exception 'QA viewer received';exception when insufficient_privilege then null;end;
begin perform public.get_purchase_intake(pg_temp.qid('other'),pg_temp.qid('intake1'));raise exception 'QA cross tenant';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: private evidence, explicit reviewed partial order and direct receipts/new item, unknown cost, SHA and document dedupe, FIFO and access' as result;
