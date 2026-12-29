
-- Extend the 070 receipt fixture. Initial stocks 500 unknown + 400 @1200 and 2 un @1000.
select set_config('request.jwt.claim.sub',pg_temp.qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('actor'),'role','authenticated')::text,true);
insert into qa_purchase_ids(k) values('ev1'),('ev2'),('inv_req1'),('inv_req2'),('inv_req3');
set local role authenticated;
do $$declare c uuid:=pg_temp.qid('company'); s uuid:=pg_temp.qid('supplier'); i uuid:=pg_temp.qid('item');
 x jsonb; p jsonb; result jsonb; replay jsonb; r1 uuid; r2 uuid; v numeric; q numeric; old_qty numeric; exp jsonb; lines jsonb; blocked bool; orig numeric;
begin
 select pl.id into r1 from public.purchase_order_receipt_lines pl where pl.company_id=c and pl.item_id=i and pl.stock_quantity=500;
 select pl.id into r2 from public.purchase_order_receipt_lines pl where pl.company_id=c and pl.item_id=i and pl.stock_quantity=400;
 if r1 is null or r2 is null then raise exception 'QA phase2 lines missing';end if;
 x:=public.create_purchase_cost_evidence(c,pg_temp.qid('ev1'),s,'Factura-QA-901.pdf','application/pdf',150,repeat('a',64));
 insert into storage.objects(bucket_id,name,metadata) values('purchase-evidence',x#>>'{evidence,source_path}','{"size":150,"mimetype":"application/pdf"}');
 perform public.confirm_purchase_cost_evidence(c,pg_temp.qid('ev1'));
 exp:=jsonb_build_array(jsonb_build_object('reference','FLETE-901','payee','QA Transporte','category','Flete','amount_ars',10000));
 lines:=jsonb_build_array(jsonb_build_object('receipt_line_id',r1,'net_ars',500000,'supplier_charges_ars',0,'outside_charges_ars',10000));
 result:=public.post_purchase_cost_invoice(c,s,pg_temp.qid('inv_req1'),null,pg_temp.qid('ev1'),'QA-F901',current_date,'ARS',1,500000,105000,0,exp,lines,0,null);
 replay:=public.post_purchase_cost_invoice(c,s,pg_temp.qid('inv_req1'),null,pg_temp.qid('ev1'),'QA-F901',current_date,'ARS',1,500000,105000,0,exp,lines,0,null);
 if not (replay->>'replayed')::bool then raise exception 'QA invoice retry';end if;
 select (j.value->>'unit_cost_ars')::numeric,(j.value->>'remaining_value_ars')::numeric,(j.value->>'original_unit_cost_ars')::numeric into q,v,orig
 from jsonb_array_elements(public.list_stock_cost_lots(c,i)) j(value) where (j.value->>'received_quantity')::numeric=500;
 if q is distinct from 1020 or v is distinct from 510000 or orig is not null then raise exception 'QA landed first lot % % %',q,v,orig;end if;
 if (public.get_stock_purchase_valuation(c)->>'known_value')::numeric<>992000 then raise exception 'QA capital confirmed';end if;
 if (select count(*) from public.stock_movements where company_id=c)<>3 then raise exception 'QA invoice made stock movement';end if;
 blocked:=false;begin perform public.apply_confirmed_purchase_base_cost(c,i,pg_temp.qid('inv_req1'),null);exception when others then blocked:=true;end;if not blocked then raise exception 'QA older invoice overwritten cost';end if;
 insert into public.stock_movements(company_id,item_id,type,quantity,created_by) values(c,i,'OUT',600,pg_temp.qid('actor'));
 if (public.get_stock_purchase_valuation(c)->>'known_value')::numeric<>362000 then raise exception 'QA FIFO after invoice';end if;
 -- Cost revision preserves historical quantities, event and document, changes valuation only for its lot.
 lines:=jsonb_build_array(jsonb_build_object('receipt_line_id',r1,'net_ars',510000,'supplier_charges_ars',0,'outside_charges_ars',10000));
 result:=public.post_purchase_cost_invoice(c,s,pg_temp.qid('inv_req2'),null,pg_temp.qid('ev1'),'QA-F901',current_date,'ARS',1,510000,107100,0,exp,lines,1,'Importe neto corregido');
 p:=public.get_purchase_cost_invoice(c,(result->>'invoice_id')::uuid);
 if jsonb_array_length(p->'events')<>2 or (p#>>'{events,0,lines,0,balance_at_confirmation}')::numeric<>0 then raise exception 'QA immutable price revisions';end if;
 if (public.get_stock_purchase_valuation(c)->>'known_value')::numeric<>362000 then raise exception 'QA depleted cost altered remaining other lot';end if;
 x:=public.create_purchase_cost_evidence(c,pg_temp.qid('ev2'),s,'Factura-QA-902.pdf','application/pdf',160,repeat('b',64));
 insert into storage.objects(bucket_id,name,metadata) values('purchase-evidence',x#>>'{evidence,source_path}','{"size":160,"mimetype":"application/pdf"}');
 perform public.confirm_purchase_cost_evidence(c,pg_temp.qid('ev2'));
 blocked:=false;begin
  lines:=jsonb_build_array(jsonb_build_object('receipt_line_id',r2,'net_ars',480000,'supplier_charges_ars',8000,'outside_charges_ars',10000));
  perform public.post_purchase_cost_invoice(c,s,gen_random_uuid(),null,pg_temp.qid('ev2'),'QA-F902',current_date,'ARS',1,480000,100800,8000,exp,lines,0,null);
 exception when others then blocked:=true;end;if not blocked then raise exception 'QA duplicated freight';end if;
 lines:=jsonb_build_array(jsonb_build_object('receipt_line_id',r2,'net_ars',480000,'supplier_charges_ars',8000,'outside_charges_ars',0));
 result:=public.post_purchase_cost_invoice(c,s,pg_temp.qid('inv_req3'),null,pg_temp.qid('ev2'),'QA-F902',current_date,'ARS',1,480000,100800,8000,'[]',lines,0,null);
 if (public.get_stock_purchase_valuation(c)->>'known_value')::numeric<>368000 then raise exception 'QA landed current inventory incorrect';end if;
 select base_cost into orig from public.item_pricing_base where company_id=c and item_id=i;
 perform public.apply_confirmed_purchase_base_cost(c,i,pg_temp.qid('inv_req3'),orig);
 if (select base_cost from public.item_pricing_base where company_id=c and item_id=i) is distinct from 1200 then raise exception 'QA current base should be net, not freight duplicated';end if;
 if (select count(*) from public.stock_movements where company_id=c)<>4 then raise exception 'QA valuation generated stock';end if;
 if (select count(*) from public.cash_sales where company_id=c)<>0 or (select count(*) from public.cash_expenses where company_id=c)<>0 then raise exception 'QA invoice created cash';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qid('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare c uuid:=pg_temp.qid('company'); s uuid:=pg_temp.qid('supplier'); i uuid:=pg_temp.qid('item'); q jsonb;
begin
 q:=public.list_purchase_cost_candidates(c,s,1,20);if (q->>'total')::int<>3 then raise exception 'QA receipt cost read';end if;
 begin perform public.apply_confirmed_purchase_base_cost(c,i,pg_temp.qid('inv_req3'),1200);raise exception 'QA viewer changed base';exception when insufficient_privilege then null;end;
 begin perform public.list_purchase_cost_candidates(pg_temp.qid('other'),s,1,20);raise exception 'QA cross tenant';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: landed costs, no new stock/payment, unknown confirmed, FIFO, oldest cost guard, invoice revision, real expense dedupe, base-price update permissions' as result;
