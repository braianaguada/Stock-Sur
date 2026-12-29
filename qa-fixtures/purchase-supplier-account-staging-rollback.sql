
select set_config('request.jwt.claim.sub',pg_temp.qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('actor'),'role','authenticated')::text,true);
insert into qa_purchase_ids(k) values('pay1'),('pay2'),('pay3'),('pay4'),('pay_ext'),('credit1'),('existing_expense');
set local role authenticated;
do $$declare c uuid:=pg_temp.qid('company'); s uuid:=pg_temp.qid('supplier'); i uuid; i2 uuid; a jsonb; result jsonb; replay jsonb; account jsonb; cashid uuid; v numeric; blocked bool;
begin
 account:=public.get_supplier_purchase_account(c,s,1,20);
 select (x->>'invoice_id')::uuid into i from jsonb_array_elements(account->'invoices') x where x->>'invoice_number'='QA-F901';
 select (x->>'invoice_id')::uuid into i2 from jsonb_array_elements(account->'invoices') x where x->>'invoice_number'='QA-F902';
 if i is null or i2 is null or (account->>'external_due_ars')::numeric<>10000 then raise exception 'QA opening supplier balances';end if;
 a:=jsonb_build_array(jsonb_build_object('invoice_id',i2,'amount',100000,'revision',1));
 result:=public.register_purchase_payment(c,s,pg_temp.qid('pay1'),current_date,'TRANSFERENCIA','ARS',100000,1,'TRANSF-QA-1',a);
 replay:=public.register_purchase_payment(c,s,pg_temp.qid('pay1'),current_date,'TRANSFERENCIA','ARS',100000,1,'TRANSF-QA-1',a);
 if not (replay->>'replayed')::bool or (select count(*) from public.cash_expenses where company_id=c)<>0 then raise exception 'QA noncash duplicated or hit physical cash';end if;

 blocked:=false;begin perform public.register_purchase_payment(c,s,gen_random_uuid(),current_date,'TRANSFERENCIA','ARS',100000,1,'TRANSF-QA-1',a);exception when unique_violation then blocked:=true;end;
 if not blocked then raise exception 'QA duplicate manual payment reference';end if;
 a:=jsonb_build_array(jsonb_build_object('invoice_id',i,'amount',1000,'revision',2),jsonb_build_object('invoice_id',i2,'amount',1000,'revision',1));
 result:=public.register_purchase_payment(c,s,gen_random_uuid(),current_date,'TRANSFERENCIA','ARS',2000,1,'TRANSF-MULTI-QA',a);
 if (result#>>'{payment,balance_amount}')::numeric<>2000 then raise exception 'QA payment multi invoice';end if;
 perform public.cancel_purchase_payment(c,(result#>>'{payment,id}')::uuid,'QA revert multiallocation');

 a:=jsonb_build_array(jsonb_build_object('invoice_id',i2,'amount',50000,'revision',1));
 result:=public.register_purchase_payment(c,s,pg_temp.qid('pay2'),current_date,'EFECTIVO_CAJA','ARS',50000,1,'CASH-QA-2',a);
 cashid:=(result#>>'{payment,cash_expense_id}')::uuid;
 if cashid is null or (select count(*) from public.cash_expenses where company_id=c and cancelled_at is null)<>1 then raise exception 'QA cash payment not exactly once';end if;
 blocked:=false;begin perform public.cancel_cash_expense(cashid,'QA independent cancel');exception when others then blocked:=true;end;if not blocked then raise exception 'QA direct cancel bypassed linked payment';end if;
 insert into public.cash_expenses(id,company_id,business_date,expense_kind,amount_total,category,description,created_by)
 values(pg_temp.qid('existing_expense'),c,current_date,'CAJA',20000,'INSUMOS','QA existing payment',pg_temp.qid('actor'));
 if jsonb_array_length(public.list_purchase_cash_payment_candidates(c,current_date,20000))<>1 then raise exception 'QA existing cash match';end if;
 a:=jsonb_build_array(jsonb_build_object('invoice_id',i2,'amount',20000,'revision',1));
 result:=public.register_purchase_payment(c,s,pg_temp.qid('pay3'),current_date,'EFECTIVO_CAJA','ARS',20000,1,'CASH-QA-3',a,'SUPPLIER',null,pg_temp.qid('existing_expense'));
 if (select count(*) from public.cash_expenses where company_id=c)<>2 then raise exception 'QA duplicated existing cash expense';end if;
 perform public.cancel_purchase_payment(c,pg_temp.qid('pay3'),'Retiro de imputación errónea');
 if exists(select 1 from public.cash_expenses where id=pg_temp.qid('existing_expense') and cancelled_at is not null) then raise exception 'QA independent real expense was cancelled';end if;
 perform public.register_purchase_payment(c,s,pg_temp.qid('pay4'),current_date,'EFECTIVO_CAJA','ARS',20000,1,'CASH-QA-4',a,'SUPPLIER',null,pg_temp.qid('existing_expense'));
 perform public.cancel_purchase_payment(c,pg_temp.qid('pay2'),'Registro de pago equivocado');
 if not exists(select 1 from public.cash_expenses where id=cashid and cancelled_at is not null) then raise exception 'QA created cash expense not annulled atomically';end if;
 a:=jsonb_build_array(jsonb_build_object('invoice_id',i,'amount',10000,'revision',2));
 perform public.register_purchase_payment(c,s,pg_temp.qid('pay_ext'),current_date,'TRANSFERENCIA','ARS',10000,1,'EXT-QA-5',a,'EXTERNAL_EXPENSE','qa transporte:flete-901',null);
 account:=public.get_supplier_purchase_account(c,s,1,20);
 if (account->>'external_due_ars')::numeric<>0 then raise exception 'QA external expense remains due';end if;
 select (x->>'paid')::numeric into v from jsonb_array_elements(account->'invoices') x where x->>'invoice_number'='QA-F901';
 if v<>0 then raise exception 'QA external payment counted as supplier';end if;
 perform public.register_purchase_credit_note(c,s,pg_temp.qid('credit1'),i2,'NC-QA-01',current_date,10000,1,'Nota comercial sin movimiento');
 account:=public.get_supplier_purchase_account(c,s,1,20);
 select (x->>'balance')::numeric into v from jsonb_array_elements(account->'invoices') x where x->>'invoice_number'='QA-F902';
 if v<>458800 then raise exception 'QA supplier gross - paid - credit balance=%',v;end if;
 perform public.cancel_purchase_credit_note(c,pg_temp.qid('credit1'),'Nota mal imputada');
 account:=public.get_supplier_purchase_account(c,s,1,20);
 select (x->>'balance')::numeric into v from jsonb_array_elements(account->'invoices') x where x->>'invoice_number'='QA-F902';
 if v<>468800 then raise exception 'QA credit cancellation balance=%',v;end if;
 if (select count(*) from public.stock_movements where company_id=c)<>4 then raise exception 'QA payment modified stock';end if;
 blocked:=false;begin
  perform public.register_purchase_payment(c,s,gen_random_uuid(),current_date,'TRANSFERENCIA','ARS',99999999,1,'QA excess',jsonb_build_array(jsonb_build_object('invoice_id',i2,'amount',99999999,'revision',1)));
 exception when others then blocked:=true;end;if not blocked then raise exception 'QA accepted excessive payment';end if;
end $$;
reset role;
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qid('view_member'),id,'ALLOW' from public.permissions where code='suppliers.account.view';
select set_config('request.jwt.claim.sub',pg_temp.qid('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
 perform public.get_supplier_purchase_account(pg_temp.qid('company'),pg_temp.qid('supplier'),1,20);
 begin perform public.cancel_purchase_payment(pg_temp.qid('company'),pg_temp.qid('pay1'),'QA read only');raise exception 'QA view payment write';exception when insufficient_privilege then null;end;
 begin perform public.get_supplier_purchase_account(pg_temp.qid('other'),pg_temp.qid('supplier'),1,20);raise exception 'QA other tenant';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: supplier and expense balances separated, native cash link, payment idempotency, existing expense preservation, credit notes, RLS and stock unchanged' as result;
