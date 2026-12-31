-- Execute after catalog-validation-before-staging-rollback.sql and 076700, same outer rollback.
set local role authenticated;
do $$
declare c uuid:=pg_temp.qdc('company'); p uuid:=pg_temp.qdc('positive'); l uuid:=pg_temp.qdc('list'); legacy uuid:=current_setting('qa.catalog.legacy')::uuid; q uuid; target uuid; blocked boolean; bad jsonb;
 h jsonb:=jsonb_build_object('doc_type','PRESUPUESTO','point_of_sale',1,'customer_kind','GENERAL','customer_id',pg_temp.qdc('customer'),'customer_name','QA Cliente','payment_terms','Contado','price_list_id',l,'subtotal',100,'tax_total',21,'total',121);
 line jsonb:=jsonb_build_object('item_id',p,'sku_snapshot','77003','description','QA catalog','unit','m','quantity',1,'unit_price',121,'line_total',121,'tax_pct',21,'pricing_mode','MANUAL_PRICE','suggested_unit_price',121);
begin
 foreach bad in array array[
   line||jsonb_build_object('line_total',122),
   line||jsonb_build_object('tax_pct',10.5),
   line||jsonb_build_object('discount_pct',10),
   line||jsonb_build_object('unit','kg')
 ] loop
   blocked:=false;begin perform public.save_document_draft_atomic(c,null,h,jsonb_build_array(bad));
   exception when invalid_parameter_value or check_violation then blocked:=true;end;
   if not blocked then raise exception 'QA accepted invalid new catalog payload %',bad;end if;
 end loop;
 blocked:=false;begin perform public.save_document_draft_atomic(c,null,h||jsonb_build_object('subtotal',200,'tax_total',42,'total',242),jsonb_build_array(line||jsonb_build_object('line_total',122),line||jsonb_build_object('line_total',120)));
 exception when invalid_parameter_value then blocked:=true;end;
 if not blocked then raise exception 'QA accepted offsetting line mismatch';end if;
 perform public.save_document_draft_atomic(c,legacy,h||jsonb_build_object('notes','metadata only'),jsonb_build_array(line||jsonb_build_object('line_total',122)));
 if not exists(select 1 from public.document_lines where document_id=legacy and line_total=122) then raise exception 'QA altered exact legacy amount';end if;
 blocked:=false;begin perform public.save_document_draft_atomic(c,legacy,h,jsonb_build_array(line||jsonb_build_object('line_total',123)));
 exception when invalid_parameter_value then blocked:=true;end;
 if not blocked then raise exception 'QA changed legacy amount under exception';end if;
 perform public.transition_document_status(legacy,'ENVIADO');
 blocked:=false;begin perform public.approve_budget_create_remito(legacy);exception when invalid_parameter_value then blocked:=true;end;
 if not blocked or (select status from public.documents where id=legacy)<>'ENVIADO' then raise exception 'QA converted mismatched historical source';end if;
 q:=public.save_document_draft_atomic(c,null,h,jsonb_build_array(line));
 perform public.transition_document_status(q,'ENVIADO');
 update public.price_list_items set is_active=false where company_id=c and item_id=p and price_list_id=l;
 blocked:=false;begin perform public.approve_budget_create_remito(q);exception when check_violation then blocked:=true;end;
 if not blocked then raise exception 'QA converted inactive list row';end if;
 blocked:=false;begin perform public.save_document_draft_atomic(c,null,h,jsonb_build_array(line));exception when check_violation then blocked:=true;end;
 if not blocked then raise exception 'QA saved inactive list row';end if;
 update public.price_list_items set is_active=true where company_id=c and item_id=p and price_list_id=l;
 update public.items set unit='kg' where company_id=c and id=p;
 blocked:=false;begin perform public.approve_budget_create_remito(q);exception when check_violation then blocked:=true;end;
 if not blocked then raise exception 'QA converted changed unit';end if;
 update public.items set unit='m' where company_id=c and id=p;
 target:=public.approve_budget_create_remito(q);
 if target is null or public.approve_budget_create_remito(q)<>target or (select total from public.documents where id=target)<>121 then raise exception 'QA valid conversion/replay';end if;
 if not exists(select 1 from public.document_lines where document_id=target and line_total=121 and unit='m' and sku_snapshot='77003') then raise exception 'QA converted identity changed';end if;
end $$;
reset role;
select 'PASS 076700 catalog totals, offsetting mismatch, unit/list eligibility, exact legacy draft, safe conversion and replay' as result;
