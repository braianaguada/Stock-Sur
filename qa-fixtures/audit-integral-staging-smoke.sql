-- Synthetic tenant/actors only. Never execute standalone; generator encloses DDL + fixture in a single ROLLBACK-only transaction.
create temporary table qa_integral_release_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_integral_release_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('viewer_member'),('tech'),('cust'),('settlement');
create function pg_temp.qir(p text) returns uuid language sql stable as $$select id from qa_integral_release_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-integral-release-'||id||'@example.invalid','{"full_name":"QA Integral Release"}','authenticated','authenticated'
 from qa_integral_release_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',pg_temp.qir('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qir('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by)
 select id,'QA Integral Release '||k,'qa-integral-release-'||id,'ACTIVE',pg_temp.qir('actor') from qa_integral_release_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values
 (pg_temp.qir('member'),pg_temp.qir('actor'),pg_temp.qir('company'),'ACTIVE'),
 (pg_temp.qir('viewer_member'),pg_temp.qir('viewer'),pg_temp.qir('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qir('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qir('viewer_member'),id,'ALLOW' from public.permissions where code in ('stock.view','documents.view','cash.view','settlements.view','customers.view');
insert into public.technicians(id,company_id,name,created_by) values(pg_temp.qir('tech'),pg_temp.qir('company'),'QA Integral Técnico',pg_temp.qir('actor'));
insert into public.customers(id,company_id,name,is_occasional,created_by) values(pg_temp.qir('cust'),pg_temp.qir('company'),'QA Integral Cliente',false,pg_temp.qir('actor'));
grant select on qa_integral_release_ids to authenticated;
grant execute on function pg_temp.qir(text) to authenticated;
set local role authenticated;
do $$
declare c uuid:=pg_temp.qir('company'); actor uuid:=auth.uid(); i public.items; m public.stock_movements; d uuid; r uuid; line_id uuid;
 purchase jsonb; cov jsonb; retcov jsonb; netcov jsonb; p jsonb; attempt uuid; cancelled uuid; combo uuid; combo_rev timestamptz; line_ids uuid[];
 day date:=(now() at time zone 'America/Argentina/Buenos_Aires')::date; exp jsonb; receipt uuid:=gen_random_uuid();
 sh jsonb; saved jsonb; head jsonb; b uuid; svc uuid; payload jsonb; service_payload jsonb; doc_attempt uuid:=gen_random_uuid(); svc_attempt uuid:=gen_random_uuid();
 copy_attempt uuid:=gen_random_uuid(); copy_doc uuid; closed uuid:=gen_random_uuid(); share1 public.document_share_links; share2 public.document_share_links;
 blocked boolean;
begin
 if not exists(select 1 from public.companies where id=c and slug like 'qa-integral-release-%') or actor is distinct from pg_temp.qir('actor') then raise exception 'QA scope not synthetic';end if;
 if public.stock_entry_capabilities(c) is distinct from '{"legacy":true,"v2":true,"manual":true}'::jsonb then raise exception 'QA schema capability mismatch';end if;
 i:=public.create_item_complete(c,gen_random_uuid(),jsonb_build_object('name','QA Manguera integral','sku','880001','unit','m','initial_unit_cost_ars',1000,'initial_cost_unknown_confirmed',false),1450,500,'[]','{}');
 m:=public.register_item_stock_entry_atomic_v2(c,i.id,gen_random_uuid(),400,1200,null,false);
 purchase:=public.get_stock_purchase_valuation(c);
 if (purchase->>'known_value')::numeric<>980000 then raise exception 'QA real purchase valuation %',purchase;end if;
 -- Receipts and amount coverage are evaluated against actual FIFO allocations.
 d:=public.create_internal_material_withdrawal(c,gen_random_uuid(),pg_temp.qir('tech'),'QA servicio ficticio',null,1,jsonb_build_array(jsonb_build_object('item_id',i.id,'quantity',550,'unit','m')));
 perform public.issue_document(d);
 cov:=public.get_document_material_cost_coverage(c,array[d],false);
 if (cov->0->>'known_cost')::numeric<>560000 or (cov->0->>'known_groups')::integer<>1 then raise exception 'QA actual FIFO issue %',cov;end if;
 select id into strict line_id from public.document_lines where document_id=d;
 perform public.save_remito_return_atomic(c,d,null,jsonb_build_array(jsonb_build_object('origin_line_id',line_id,'quantity',50)),'QA retorno ficticio',true,gen_random_uuid(),null);
 select id into strict r from public.documents where company_id=c and origin_document_id=d and status='EMITIDO' and doc_type='REMITO_DEVOLUCION';
 retcov:=public.get_document_material_cost_coverage(c,array[r],false);
 netcov:=public.get_document_material_cost_coverage(c,array[d],true);
 if (retcov->0->>'known_cost')::numeric not between 50000 and 60000 or
    (netcov->0->>'known_cost')::numeric<>560000-(retcov->0->>'known_cost')::numeric
    or (netcov->0->>'known_groups')::integer<>2 then raise exception 'QA return provenance % %',retcov,netcov;end if;
 if exists(select 1 from public.cash_sales where company_id=c) or exists(select 1 from public.customer_account_entries where company_id=c) then raise exception 'QA internal material financial side effect';end if;
 -- Versioned combo, replay and explicit cancelled tombstone.
 p:=jsonb_build_array(jsonb_build_object('item_id',i.id,'quantity',2,'line_order',1,'notes','QA nota'));
 attempt:=gen_random_uuid();cancelled:=gen_random_uuid();
 cov:=public.create_product_combo_atomic_v3(c,attempt,'QA kit','QA descripcion',true,p,false);
 combo:=(cov->>'comboId')::uuid;
 if public.create_product_combo_atomic_v3(c,attempt,'QA kit','QA descripcion',true,p,false) is distinct from cov then raise exception 'QA combo replay';end if;
 if (public.create_product_combo_atomic_v3(c,cancelled,'QA kit 2',null,true,p,true)->>'state')<>'CANCELLED' or
    (public.create_product_combo_atomic_v3(c,cancelled,'QA kit 2',null,true,p,false)->>'state')<>'CANCELLED' then raise exception 'QA combo tombstone';end if;
 select updated_at into strict combo_rev from public.product_combos where id=combo and company_id=c;
 select array_agg(id) into line_ids from public.product_combo_lines where combo_id=combo;
 if public.upsert_product_combo_with_lines_v2(c,combo,'QA kit renombrado','QA descripcion',true,p,combo_rev,line_ids)<>combo
 or (select count(*) from public.product_combos where company_id=c)<>1 then raise exception 'QA combo count/revision';end if;
 blocked:=false;begin perform public.upsert_product_combo_with_lines_v2(c,combo,'QA cambio','QA descripcion',true,p,combo_rev,line_ids);exception when serialization_failure then blocked:=true;end;
 if not blocked then raise exception 'QA stale combo accepted';end if;
 -- Cash expense: actual closure, exact request replay, no duplicate.
 perform public.open_cash_closure(day,c);
 exp:=public.register_cash_expense_atomic(c,receipt,day,'CAJA','OTROS',1250,'QA expense',false,null,null);
 if public.register_cash_expense_atomic(c,receipt,day,'CAJA','OTROS',1250,'QA expense',false,null,null) is distinct from exp
 or public.verify_cash_expense_attempt(c,receipt) is distinct from exp or (select count(*) from public.cash_expenses where company_id=c)<>1
 then raise exception 'QA expense replay %',exp;end if;
 blocked:=false;begin perform public.register_cash_expense_atomic(c,receipt,day,'CAJA','OTROS',1300,'QA expense',false,null,null);exception when unique_violation then blocked:=true;end;
 if not blocked then raise exception 'QA changed cash fingerprint';end if;
 -- Explicit settlement creation -> revisioned complete save -> stale rejection.
 if (public.list_settlement_history_v2(c,0,10)->>'total')::int<>0 then raise exception 'QA settlement query side effect';end if;
 insert into public.settlements(id,company_id,prepared_by_name) values(pg_temp.qir('settlement'),c,'QA responsable');
 sh:=public.get_settlement_snapshot_v2(c,pg_temp.qir('settlement'));
 head:=jsonb_build_object('settlement_date',day,'prepared_by_name','QA responsable');
 p:=jsonb_build_array(jsonb_build_object('line_date',day,'detail','QA gasto','cash_amount',1234.56,'other_amount',12,'display_order',1));
 saved:=public.save_settlement_draft_v2(c,pg_temp.qir('settlement'),sh->>'revision',head,'[]',p,'{}','{}');
 if jsonb_array_length(saved->'expenseLines')<>1 then raise exception 'QA settlement snapshot %',saved;end if;
 blocked:=false;begin perform public.save_settlement_draft_v2(c,pg_temp.qir('settlement'),sh->>'revision',head,'[]',p,'{}','{}');exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'QA stale settlement accepted';end if;
 -- Commercial and service save wrappers call the real canonical routines.
 payload:=jsonb_build_object('p_document_id',null,'p_header',jsonb_build_object('doc_type','PRESUPUESTO','point_of_sale',1,'customer_kind','GENERAL','customer_name','QA Integral Cliente','customer_id',pg_temp.qir('cust'),'payment_terms','Contado','subtotal',100,'tax_total',21,'total',121),'p_lines',jsonb_build_array(jsonb_build_object('description','QA producto manual','item_id',null,'quantity',1,'unit','un','unit_price',121,'line_total',121,'tax_pct',21,'pricing_mode','MANUAL_PRICE','suggested_unit_price',121)));
 b:=public.save_document_attempt_v1(c,doc_attempt,'commercial',payload);
 if public.save_document_attempt_v1(c,doc_attempt,'commercial',payload)<>b or (public.recover_document_save_attempt_v1(c,doc_attempt,'commercial',false)->>'documentId')::uuid<>b then raise exception 'QA commercial receipt';end if;
 copy_doc:=public.save_document_attempt_v1(c,copy_attempt,'commercial',jsonb_build_object('p_operation','copy','p_source_document_id',b));
 if copy_doc=b or public.save_document_attempt_v1(c,copy_attempt,'commercial',jsonb_build_object('p_operation','copy','p_source_document_id',b))<>copy_doc then raise exception 'QA document copy';end if;
 perform public.recover_document_save_attempt_v1(c,closed,'commercial',true);
 blocked:=false;begin perform public.save_document_attempt_v1(c,closed,'commercial',payload);exception when invalid_parameter_value then blocked:=true;end;
 if not blocked then raise exception 'QA document tombstone';end if;
 share1:=public.create_document_share_link(b,null);share2:=public.create_document_share_link(b,null);
 if share1.id<>share2.id then raise exception 'QA share idempotency';end if;
 service_payload:=jsonb_build_object('p_document_id',null,'p_customer_id',pg_temp.qir('cust'),'p_status','DRAFT','p_reference','QA servicio','p_issue_date',day,'p_currency','ARS','p_lines',jsonb_build_array(jsonb_build_object('description','QA Trabajo','line_type','ITEM','quantity',1,'unit','un','unit_price',10,'line_total',10)),'p_pricing_mode','DETAILED','p_show_exchange_rate_note',false,'p_hide_line_prices',false,'p_include_tax',true,'p_tax_rate',21);
 svc:=public.save_document_attempt_v1(c,svc_attempt,'service',service_payload);
 if public.save_document_attempt_v1(c,svc_attempt,'service',service_payload)<>svc or (select count(*) from public.service_documents where company_id=c)<>1 then raise exception 'QA service receipt';end if;
 -- Cross-tenant functions must not allow reads or writes.
 blocked:=false;begin perform public.get_document_material_cost_coverage(pg_temp.qir('other'),array[d],false);exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'QA cross-tenant cost read';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qir('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qir('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare c uuid:=pg_temp.qir('company'); blocked boolean; i uuid; begin
 select id into strict i from public.items where company_id=c and sku='880001';
 blocked:=false;begin perform public.create_product_combo_atomic_v3(c,gen_random_uuid(),'QA viewer',null,true,jsonb_build_array(jsonb_build_object('item_id',i,'quantity',1)),false);exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'QA viewer write combo';end if;
 blocked:=false;begin perform public.register_cash_expense_atomic(c,gen_random_uuid(),current_date,'CAJA','OTROS',1,'QA viewer',false,null,null);exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'QA viewer write cash';end if;
 blocked:=false;begin perform public.stock_entry_capabilities(c);exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'QA viewer write stock capability';end if;
end $$;
reset role;
select 'PASS: actual-schema synthetic FIFO, returns, combo version+receipt, expense receipt, settlement revision, commercial+service receipt, copy/share, and role gates' as verification;
