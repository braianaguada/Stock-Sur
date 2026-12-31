-- Run immediately after manual-stock-lot-costs-staging-rollback.sql in same rollback-only transaction.
-- Transform only the just-created synthetic legacy item into a fixture matching the installed legacy OPENING shape.
select set_config('request.jwt.claim.sub',pg_temp.qlot('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qlot('actor'),'role','authenticated')::text,true);
update public.stock_cost_lots l set kind='OPENING',movement_id=null
from public.items i where i.company_id=pg_temp.qlot('company') and i.sku='001238' and l.company_id=i.company_id and l.item_id=i.id;
insert into qa_lot_ids(k) values('tech'),('old_work'),('future_work'),('estimate_work'),('work_return'),('open_event1'),('open_event2'),('open_event3');
insert into public.technicians(id,company_id,name,created_by) values(pg_temp.qlot('tech'),pg_temp.qlot('company'),'QA técnico costos',pg_temp.qlot('actor'));
set local role authenticated;
do $$declare c uuid:=pg_temp.qlot('company'); i uuid; l uuid; d uuid; line uuid; p jsonb; base numeric; val jsonb;
begin
 select id into strict i from public.items where company_id=c and sku='001238';
 select id into strict l from public.stock_cost_lots where company_id=c and item_id=i and kind='OPENING' and unit_cost_ars is null;
 select base_cost into base from public.item_pricing_base where company_id=c and item_id=i;
 -- Legacy opening item unit is un, so withdraw integral qty only.
 p:=jsonb_build_array(jsonb_build_object('item_id',i,'quantity',1,'unit','un'));
 d:=public.create_internal_material_withdrawal(c,pg_temp.qlot('old_work'),pg_temp.qlot('tech'),'QA consumo histórico',null,1,p);
 perform public.issue_document(d);
 if not exists(select 1 from public.work_material_rows(c,null,null,null,500) where document_id=d and unit_cost is null and delivered=1) then raise exception 'QA prior work not unknown';end if;
 perform public.correct_stock_lot_unit_cost(c,l,700,'Saldo histórico documentado','QA inventario 201', 'DOCUMENTED',null,pg_temp.qlot('open_event1'),1);
 if not exists(select 1 from public.work_material_rows(c,null,null,null,500) where document_id=d and unit_cost is null) then raise exception 'QA corrected historical work cost';end if;
 d:=public.create_internal_material_withdrawal(c,pg_temp.qlot('future_work'),pg_temp.qlot('tech'),'QA consumo posterior',null,1,p);
 perform public.issue_document(d);
 if not exists(select 1 from public.work_material_rows(c,null,null,null,500) where document_id=d and unit_cost=700 and delivered=1) then raise exception 'QA future work cost not snapshotted';end if;
 select id into strict line from public.document_lines where document_id=d;
 perform public.save_remito_return_atomic(c,d,null,jsonb_build_array(jsonb_build_object('origin_line_id',line,'quantity',1)),'QA reingreso',true,pg_temp.qlot('work_return'),null);
 if not exists(select 1 from public.stock_cost_allocations a where a.lot_id=l and a.quantity=1 and a.manual_cost_revision_id=pg_temp.qlot('open_event1') and a.manual_unit_cost_snapshot=700 and a.source_allocation_id is not null)
 then raise exception 'QA return cost provenance';end if;
 perform public.correct_stock_lot_unit_cost(c,l,710,'Estimación de cierre','QA sin respaldo', 'ESTIMATED',pg_temp.qlot('open_event1'),pg_temp.qlot('open_event2'),1);
 if not exists(select 1 from public.work_material_rows(c,null,null,null,500) where document_id=d and unit_cost=700 and returned=1) then raise exception 'QA second revision rewrote historical future work';end if;
 d:=public.create_internal_material_withdrawal(c,pg_temp.qlot('estimate_work'),pg_temp.qlot('tech'),'QA costo no documentado',null,1,p);
 perform public.issue_document(d);
 if not exists(select 1 from public.work_material_rows(c,null,null,null,500) where document_id=d and unit_cost is null) then raise exception 'QA estimated work false known';end if;
 begin perform public.correct_stock_lot_unit_cost(c,l,800,'Correction','QA', 'DOCUMENTED',pg_temp.qlot('open_event2'),pg_temp.qlot('open_event3'),1);raise exception 'QA depleted lot editable';exception when serialization_failure then null;end;
 if (select base_cost from public.item_pricing_base where company_id=c and item_id=i) is distinct from base
 or exists(select 1 from public.cash_sales where company_id=c)
 or exists(select 1 from public.cash_expenses where company_id=c)
 or exists(select 1 from public.customer_account_entries where company_id=c)
 then raise exception 'QA correction/work caused financial/base effects';end if;
end $$;
reset role;
select 'PASS: opening documented valuation; before/after work allocations, return provenance and estimated consumption; no financial/base side effects' result;
