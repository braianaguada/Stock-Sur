-- Execute inside a BEGIN/ROLLBACK wrapper AFTER applying 075000 in that same transaction.
-- Only random synthetic tenants/users; no persistent change. Sequential duplicate open tests
-- idempotency; true multi-session concurrency is covered structurally by UNIQUE(company,date)+ON CONFLICT.
create temporary table qa_cash_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_cash_ids(k) values ('company'),('other'),('creator'),('viewer'),('closer'),('editor'),('create_member'),('view_member'),('close_member'),('edit_member');
create function pg_temp.qcash(p text) returns uuid language sql stable as $$select id from qa_cash_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-cash-'||id||'@example.invalid','{"full_name":"QA caja"}','authenticated','authenticated'
 from qa_cash_ids where k in ('creator','viewer','closer','editor');
select set_config('request.jwt.claim.sub',pg_temp.qcash('creator')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qcash('creator'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by)
 select id,'QA caja explícita','qa-cash-'||id,'ACTIVE',pg_temp.qcash('creator') from qa_cash_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values
 (pg_temp.qcash('create_member'),pg_temp.qcash('creator'),pg_temp.qcash('company'),'ACTIVE'),
 (pg_temp.qcash('view_member'),pg_temp.qcash('viewer'),pg_temp.qcash('company'),'ACTIVE'),
 (pg_temp.qcash('close_member'),pg_temp.qcash('closer'),pg_temp.qcash('company'),'ACTIVE'),
 (pg_temp.qcash('edit_member'),pg_temp.qcash('editor'),pg_temp.qcash('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qcash('create_member'),id,'ALLOW' from public.permissions where code in ('cash.view','cash.create','cash.close','cash.edit');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qcash('view_member'),id,'ALLOW' from public.permissions where code='cash.view';
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qcash('close_member'),id,'ALLOW' from public.permissions where code in ('cash.view','cash.close');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qcash('edit_member'),id,'ALLOW' from public.permissions where code in ('cash.view','cash.edit');
grant select on qa_cash_ids to authenticated;
grant execute on function pg_temp.qcash(text) to authenticated;
create function pg_temp.qcash_actor(p text) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claim.sub',pg_temp.qcash(p)::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qcash(p),'role','authenticated')::text,true);
end$$;
grant execute on function pg_temp.qcash_actor(text) to authenticated;
set local role authenticated;
do $$declare d date:=(now() at time zone 'America/Argentina/Buenos_Aires')::date; c uuid:=pg_temp.qcash('company'); first public.cash_closures; second public.cash_closures; denied bool;begin
 perform pg_temp.qcash_actor('viewer');
 if exists(select 1 from public.cash_closures where company_id=c and business_date=d) then raise exception 'QA viewer read unexpectedly created closure';end if;
 denied:=false;begin perform public.get_or_create_cash_closure(d,c);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA legacy viewer created closure';end if;
 denied:=false;begin perform public.open_cash_closure(d,c);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA viewer opened closure';end if;
 denied:=false;begin insert into public.cash_closures(company_id,business_date,responsible_id,created_by) values(c,d,auth.uid(),auth.uid());exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA viewer direct insert';end if;
 perform pg_temp.qcash_actor('closer');
 denied:=false;begin perform public.open_cash_closure(d,c);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA close-only opened closure';end if;
 denied:=false;begin perform public.get_or_create_cash_closure(d,c);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA close-only legacy opened closure';end if;
 perform pg_temp.qcash_actor('creator');
 if exists(select 1 from public.cash_closures where company_id=c and business_date=d) then raise exception 'QA closure created before explicit action';end if;
 denied:=false;begin perform public.open_cash_closure(d,pg_temp.qcash('other'));exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA cross-tenant opened closure';end if;
 first:=public.open_cash_closure(d,c); second:=public.open_cash_closure(d,c);
 if first.id is distinct from second.id or first.status<>'ABIERTO' then raise exception 'QA opening retry not idempotent';end if;
 if (select count(*) from public.cash_closures where company_id=c and business_date=d)<>1 then raise exception 'QA duplicate closure';end if;
 insert into public.cash_sales(company_id,business_date,payment_method,receipt_kind,status,amount_total,created_by)
 values(c,d,'EFECTIVO','PENDIENTE','PENDIENTE_COMPROBANTE',120,auth.uid());
 insert into public.cash_expenses(company_id,business_date,expense_kind,category,amount_total,description,created_by)
 values(c,d,'CAJA','OTROS',20,'QA gasto ficticio',auth.uid());
 first:=public.open_cash_closure(d,c);
 if first.expected_sales_total<>120 or first.expected_cash_to_render<>100 then raise exception 'QA sale/expense totals % %',first.expected_sales_total,first.expected_cash_to_render;end if;
 perform pg_temp.qcash_actor('viewer'); second:=public.get_or_create_cash_closure(d,c);
 if second.id is distinct from first.id or second.expected_cash_to_render<>100 then raise exception 'QA existing viewer read';end if;
 perform pg_temp.qcash_actor('closer');
 first:=public.close_cash_closure(first.id,100,null,null,'QA cierre');
 if first.status<>'CERRADO' or first.cash_difference<>0 then raise exception 'QA close mismatch';end if;
 perform pg_temp.qcash_actor('creator'); second:=public.open_cash_closure(d,c);
 if second.id is distinct from first.id or second.status<>'CERRADO' or second.expected_cash_to_render<>100 then raise exception 'QA opened closed snapshot';end if;
 perform pg_temp.qcash_actor('editor'); second:=public.open_cash_closure(d-1,c);
 if second.status<>'ABIERTO' then raise exception 'QA edit role could not open';end if;
end$$;
reset role;
do $$begin
 if exists(select 1 from public.cash_closures where company_id=pg_temp.qcash('other')) then raise exception 'QA unrelated tenant changed';end if;
 if (select count(*) from public.cash_closures where company_id=pg_temp.qcash('company'))<>2 then raise exception 'QA closure count';end if;
end$$;
select 'PASS read-only, explicit opening permissions, retry, movements, close, tenant isolation' as qa_cash_open_result;
