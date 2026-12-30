-- Entire transaction is rolled back. Random synthetic tenant and users only.
begin;
create temporary table qa_audit_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_audit_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('view_member'),('supplier'),('list'),('customer'),('order'),('line'),('op'),('foreign_item'),('other_member');
create function pg_temp.qa_id(p text) returns uuid language sql stable as $$select id from qa_audit_ids where k=p$$;
create temp table qa_audit_results(path text,status text,detail text) on commit drop;
grant select on qa_audit_ids to authenticated;
grant select,insert on qa_audit_results to authenticated;
grant execute on function pg_temp.qa_id(text) to authenticated;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-func-'||id||'@example.invalid','{"full_name":"QA funcional"}','authenticated','authenticated' from qa_audit_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',pg_temp.qa_id('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qa_id('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) select id,'QA funcional '||k,'qa-func-'||id,'ACTIVE',pg_temp.qa_id('actor') from qa_audit_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values(pg_temp.qa_id('member'),pg_temp.qa_id('actor'),pg_temp.qa_id('company'),'ACTIVE'),(pg_temp.qa_id('view_member'),pg_temp.qa_id('viewer'),pg_temp.qa_id('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qa_id('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qa_id('view_member'),id,'ALLOW' from public.permissions where code='stock.view';
insert into public.company_users(id,user_id,company_id,status) values(pg_temp.qa_id('other_member'),pg_temp.qa_id('actor'),pg_temp.qa_id('other'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qa_id('other_member'),id,'ALLOW' from public.permissions;
insert into public.items(id,company_id,name,sku,unit,created_by) values(pg_temp.qa_id('foreign_item'),pg_temp.qa_id('other'),'QA EXTERNO CONFIDENCIAL','990099','un',pg_temp.qa_id('actor'));
delete from public.company_users where id=pg_temp.qa_id('other_member');
insert into public.suppliers(id,company_id,name) values(pg_temp.qa_id('supplier'),pg_temp.qa_id('company'),'QA proveedor');
insert into public.price_lists(id,company_id,supplier_id,name,created_by,flete_pct,utilidad_pct,impuesto_pct)
 values(pg_temp.qa_id('list'),pg_temp.qa_id('company'),pg_temp.qa_id('supplier'),'QA lista',pg_temp.qa_id('actor'),10,20,21);
insert into public.customers(id,company_id,name) values(pg_temp.qa_id('customer'),pg_temp.qa_id('company'),'QA cliente');
insert into public.supplier_purchase_orders(id,company_id,supplier_id,order_number,status,supplier_name_snapshot,totals_by_currency,created_by)
 values(pg_temp.qa_id('order'),pg_temp.qa_id('company'),pg_temp.qa_id('supplier'),901,'SENT','QA proveedor','{"ARS":900}',pg_temp.qa_id('actor'));
insert into public.supplier_purchase_order_lines(id,company_id,purchase_order_id,line_order,product_name_snapshot,raw_description_snapshot,quantity,currency,unit_cost)
 values(pg_temp.qa_id('line'),pg_temp.qa_id('company'),pg_temp.qa_id('order'),1,'QA manguera','Caja 10m',1,'ARS',900);
set local role authenticated;
do $$declare c uuid:=pg_temp.qa_id('company');l uuid:=pg_temp.qa_id('list');day date:=(now() at time zone 'America/Argentina/Buenos_Aires')::date; v jsonb; i public.items; canon jsonb:='[{"key":"diametro","label":"Diámetro","value":"3/8","unit":"pulg","commercial":true,"order":10},{"key":"internal","label":"Nota","value":"INTERNOQA123","unit":null,"commercial":false,"order":20}]';cl public.cash_closures;begin
 i:=public.create_item_complete(c,pg_temp.qa_id('op'),jsonb_build_object('name','QA filtro','sku','001234','unit','un','attributes','Anterior 2 mm','characteristics_v2',canon,'supplier_id',pg_temp.qa_id('supplier')),1000,5,'[]','{}');
 begin
  v:=public.list_items_page(c,'diámetro 3/8','active','all','all','all','name','asc',1,10);
  if (v->>'total')::int<>1 or v#>'{items,0,characteristics_v2}' is distinct from canon then raise exception 'bad item shape';end if;
  if not exists(select 1 from public.search_items_v2(c,'diámetro 3/8',20) where id=i.id and characteristics_v2=canon) then raise exception 'search result';end if;
  if exists(select 1 from public.search_items_v2(c,'INTERNOQA123',20)) then raise exception 'internal searchable';end if;
  insert into qa_audit_results values('Items / search v2','PASS','canonical + private excluded');
 exception when others then insert into qa_audit_results values('Items / search v2','FAIL',sqlstate||':'||sqlerrm);end;
 begin
  v:=public.get_stock_overview(c);
  if not exists(select 1 from jsonb_array_elements(v) r where r->>'item_id'=i.id::text and (r->>'total')::numeric=5 and r->'item_characteristics_v2'=canon) then raise exception 'stock shape/balance';end if;
  v:=public.list_stock_movements_page(c,'diámetro 3/8',1,10);
  if (v->>'total')::int<>1 or v#>'{items,0,items,characteristics_v2}' is distinct from canon then raise exception 'movement shape/search';end if;
  insert into qa_audit_results values('Stock / Movimientos','PASS','balance, canonical payload and filter');
 exception when others then insert into qa_audit_results values('Stock / Movimientos','FAIL',sqlstate||':'||sqlerrm);end;
 begin
  v:=public.list_pricing_items_page(c,l,'diámetro 3/8',1,10,'all');
  if (v->>'totalItems')::int<>1 or (v#>>'{items,0,calculated_price}')::numeric<>1597.2 or (v#>>'{items,0,needs_recalculation}')::bool then raise exception 'formula/price state';end if;
  v:=public.get_price_list_metrics(c,l,false,0);
  if (v#>>'{marginSummary,evaluableCount}')::int<>1 then raise exception 'margin coverage';end if;
  perform public.update_item_base_cost(c,i.id,1200);
  v:=public.list_pricing_items_page(c,l,'diámetro 3/8',1,10,'all');
  if (v#>>'{items,0,calculated_price}')::numeric<>1916.64 or (v#>>'{items,0,needs_recalculation}')::bool then raise exception 'auto calculation';end if;
  insert into qa_audit_results values('Precios / recálculo','PASS','formula + updated cost automatic');
 exception when others then insert into qa_audit_results values('Precios / recálculo','FAIL',sqlstate||':'||sqlerrm);end;
 begin
  v:=public.get_stock_purchase_valuation(c); if jsonb_typeof(v)<>'object' then raise exception 'valuation shape';end if;
  v:=public.list_item_purchase_lot_sources(c,i.id);if v is null then raise exception 'lot source empty null';end if;
  v:=public.list_stock_cost_lots(c,i.id);if v is null then raise exception 'lot read null';end if;
  insert into qa_audit_results values('Stock valoración / lotes','PASS','read returns');
 exception when others then insert into qa_audit_results values('Stock valoración / lotes','FAIL',sqlstate||':'||sqlerrm);end;
 begin
  if (select count(*) from public.supplier_purchase_orders where company_id=c and id=pg_temp.qa_id('order'))<>1 or (select count(*) from public.supplier_purchase_order_lines where company_id=c and purchase_order_id=pg_temp.qa_id('order'))<>1 then raise exception 'order rows missing';end if;
  if (select count(*) from public.suppliers where company_id=c and id=pg_temp.qa_id('supplier'))<>1 then raise exception 'supplier rows missing';end if;
  perform public.list_supplier_catalog_originals(c,pg_temp.qa_id('supplier'));
  insert into qa_audit_results values('Proveedores / Compras','PASS','real direct order, lines, supplier and original manifest reads');
 exception when others then insert into qa_audit_results values('Proveedores / Compras','FAIL',sqlstate||':'||sqlerrm);end;
 begin
  if exists(select 1 from public.cash_closures where company_id=c and business_date=day) then raise exception 'unexpected closure';end if;
  cl:=public.open_cash_closure(day,c);
  insert into public.cash_sales(company_id,business_date,payment_method,receipt_kind,status,amount_total,created_by) values(c,day,'EFECTIVO','PENDIENTE','PENDIENTE_COMPROBANTE',120,auth.uid());
  insert into public.cash_expenses(company_id,business_date,expense_kind,category,amount_total,description,created_by) values(c,day,'CAJA','OTROS',20,'QA gasto',auth.uid());
  if (select sum(amount_total) from public.cash_sales where company_id=c and business_date between day and day)<>120 or (select sum(amount_total) from public.cash_expenses where company_id=c and business_date between day and day)<>20 then raise exception 'daily reads';end if;
  if (select count(*) from public.cash_closures where company_id=c and business_date=day)<>1 then raise exception 'closure count';end if;
  insert into qa_audit_results values('Caja / Totales','PASS','explicit open and date/tenant movements reads');
 exception when others then insert into qa_audit_results values('Caja / Totales','FAIL',sqlstate||':'||sqlerrm);end;
 begin
  v:=public.customer_workspace_page(c,'QA cliente','active',1,10);
  if jsonb_typeof(v->'rows')<>'array' or not exists(select 1 from jsonb_array_elements(v->'rows') r where r->>'id'=pg_temp.qa_id('customer')::text) then raise exception 'customer page shape/search';end if;
  v:=public.customer_account_statement_page(c,pg_temp.qa_id('customer'),day-30,day,'all','',1,10);
  if jsonb_typeof(v->'rows')<>'array' or jsonb_typeof(v->'summary')<>'object' then raise exception 'statement shape';end if;
  insert into qa_audit_results values('Clientes / CC','PASS','search and statement shapes');
 exception when others then insert into qa_audit_results values('Clientes / CC','FAIL',sqlstate||':'||sqlerrm);end;
 begin
  v:=public.list_budget_follow_up_agenda(c,'','ALL',null,null,1,10,null);
  if jsonb_typeof(v->'rows')<>'array' or jsonb_typeof(v->'summary')<>'object' then raise exception 'agenda shape';end if;
  insert into qa_audit_results values('Agenda','PASS','empty-state shape');
 exception when others then insert into qa_audit_results values('Agenda','FAIL',sqlstate||':'||sqlerrm);end;
 begin
  v:=public.get_dashboard_operational_overview(c);if jsonb_typeof(v)<>'object' then raise exception 'overview shape';end if;
  v:=public.get_dashboard_business_insights(c);if jsonb_typeof(v)<>'object' then raise exception 'insights shape';end if;
  v:=public.get_dashboard_analysis_products(c,day-30,day,'revenue',null,null,10,0,null,null);
  if (v->>'metricVersion')::int<>3 or jsonb_typeof(v->'rows')<>'array' then raise exception 'ranking payload';end if;
  v:=public.get_dashboard_analysis_product_detail(c,i.id,day-30,day,null,null,null,1,10);
  if (v->>'metricVersion')::int<>3 or jsonb_typeof(v->'documents')<>'array' then raise exception 'detail payload';end if;
  perform public.get_dashboard_timeseries(c,'day',day-5,day);
  perform public.get_dashboard_period_product_insights(c,day-30,day);
  insert into qa_audit_results values('Inicio / Análisis','PASS','operational, insights, ranking, detail, timeseries and period');
 exception when others then insert into qa_audit_results values('Inicio / Análisis','FAIL',sqlstate||':'||sqlerrm);end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qa_id('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qa_id('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare c uuid:=pg_temp.qa_id('company');o uuid:=pg_temp.qa_id('other');v jsonb; denied bool:=false;begin
 begin perform public.get_stock_overview(o);exception when insufficient_privilege then denied:=true;end;
 if not denied then insert into qa_audit_results values('RLS cross-tenant stock','FAIL','unexpected access');
 else insert into qa_audit_results values('RLS cross-tenant stock','PASS','denied');end if;
 v:=public.get_stock_overview(c);if jsonb_typeof(v)='array' then insert into qa_audit_results values('RLS own stock-view','PASS','allowed');else insert into qa_audit_results values('RLS own stock-view','FAIL','wrong shape');end if;
 if not exists(select 1 from public.search_items_v2(c,'diámetro 3/8',20)) then insert into qa_audit_results values('RLS stock-only búsqueda v2','FAIL','search inaccessible');
 else insert into qa_audit_results values('RLS stock-only búsqueda v2','PASS','allowed');end if;
 denied:=false;begin
   if exists(select 1 from public.search_items_v2(o,'990099',20)) then insert into qa_audit_results values('RLS búsqueda v2 cross-tenant','FAIL','foreign item visible');
   else insert into qa_audit_results values('RLS búsqueda v2 cross-tenant','PASS','zero rows for exact foreign SKU');end if;
 exception when insufficient_privilege then insert into qa_audit_results values('RLS búsqueda v2 cross-tenant','PASS','denied');end;
 if exists(select 1 from public.customers where company_id=c and id=pg_temp.qa_id('customer')) then insert into qa_audit_results values('RLS stock-only customers','FAIL','customer visible');else insert into qa_audit_results values('RLS stock-only customers','PASS','not visible');end if;
 if exists(select 1 from public.cash_sales where company_id=c) then insert into qa_audit_results values('RLS stock-only Caja','FAIL','cash visible');else insert into qa_audit_results values('RLS stock-only Caja','PASS','not visible');end if;
end$$;
reset role;
select jsonb_agg(to_jsonb(r) order by path) as audit_results from qa_audit_results r;
rollback;
