-- Run only against a disposable database after migrations. All operations roll back.
begin;
do $$
begin
  if public.account_confirmed_due_date('{"due_date":"2026-02-30"}','2026-01-01') is not null
     or public.account_confirmed_due_date('{"due_date":"2026-04-01"}','2026-04-02') is not null
     or public.account_confirmed_due_date('{"payment_term_days":9999}','2026-04-01') is not null
     or public.account_confirmed_due_date('{}','2026-04-01') is not null then raise exception 'Unconfirmed date accepted'; end if;
  if public.account_confirmed_due_date('{"payment_term_days":15}','2026-04-01') <> '2026-04-16'
     or public.account_confirmed_due_date('{"due_date":"2026-05-01"}','2026-04-01') <> '2026-05-01' then raise exception 'Confirmed date wrong'; end if;
  if has_function_privilege('anon','public.customer_workspace_page(uuid,text,text,integer,integer)','execute')
     or has_function_privilege('anon','public.customer_account_statement_page(uuid,uuid,date,date,text,text,integer,integer)','execute')
     or has_function_privilege('anon','public.register_customer_account_credit_once(uuid,uuid,uuid,numeric,date,text,text)','execute')
     or has_table_privilege('authenticated','public.customers','delete') then raise exception 'Unsafe grants'; end if;
end $$;
rollback;
