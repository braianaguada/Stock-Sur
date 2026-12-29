-- Read-only, explicitly synthetic staging tenant only. Run as an authorized operator
-- before and after applying 061000; supply -v qa_company=... -v qa_actor=...
-- -v qa_readonly_actor=...; no actual identifiers are printed.
\set ON_ERROR_STOP on
begin read only;
select set_config('qa.company', :'qa_company', true) \gset
select set_config('qa.actor', :'qa_actor', true) \gset
select set_config('qa.viewer', :'qa_readonly_actor', true) \gset
do $$
declare
 c uuid := current_setting('qa.company')::uuid;
 a uuid := current_setting('qa.actor')::uuid;
 v uuid := current_setting('qa.viewer')::uuid;
 perm text;
 sig text;
 installed boolean := to_regprocedure('public.get_remito_workflow_capability(uuid)') is not null;
begin
 if not exists(select 1 from public.companies where id=c and status='ACTIVE'
   and (name||' '||coalesce(slug,'')) ~* '(qa|test|sintet|sandbox)') then
   raise exception 'Preflight: sólo empresa sintética explícita'; end if;
 if a=v or not coalesce(public.is_company_member(a,c),false)
   or not coalesce(public.is_company_member(v,c),false) then
   raise exception 'Preflight: cuentas QA distintas y miembros de la empresa'; end if;
 foreach perm in array array['documents.view','documents.create','documents.edit','documents.issue','documents.cancel','cash.view','cash.create','cash.cancel','customers.view'] loop
   if not coalesce(public.has_company_permission(a,c,perm),false) then
     raise exception 'Actor QA sin permiso %',perm; end if;
   if perm<>'documents.view' and coalesce(public.has_company_permission(v,c,perm),false) then
     raise exception 'Viewer QA tiene permiso inesperado %',perm; end if;
 end loop;
 if not coalesce(public.has_company_permission(v,c,'documents.view'),false) then
   raise exception 'Viewer QA sin documents.view'; end if;
 foreach sig in array array['public.issue_document(uuid)','public.transition_document_status(uuid,document_status)','public.cancel_cash_sale(uuid,text)','public.cancel_cash_adjustment(uuid,text)'] loop
   if to_regprocedure(sig) is null then raise exception 'Falta RPC de base %',sig; end if;
 end loop;
 if installed then
   foreach sig in array array['public.get_remito_workflow_capability(uuid)','public.get_remito_return_context(uuid,uuid,uuid)','public.save_remito_return_atomic(uuid,uuid,uuid,jsonb,text,boolean,uuid,timestamptz)','public.register_remito_return_refund(uuid,uuid,numeric,date,text,uuid)'] loop
     if to_regprocedure(sig) is null then raise exception 'Falta RPC nueva %',sig; end if;
     if has_function_privilege('anon',sig,'EXECUTE') or not has_function_privilege('authenticated',sig,'EXECUTE') then
       raise exception 'ACL RPC inesperada %',sig; end if;
   end loop;
   if has_table_privilege('authenticated','public.remito_workflow_requests','INSERT')
     or has_table_privilege('authenticated','public.cash_adjustments','INSERT') then
     raise exception 'Escritura directa inesperada'; end if;
   if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='document_lines' and column_name='origin_line_id')
      or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='cash_adjustments' and column_name='refund_origin_cash_sale_id') then
     raise exception 'Falta vínculo explícito'; end if;
 end if;
end $$;
select to_regprocedure('public.get_remito_workflow_capability(uuid)') is not null as migration_061000_present,
 true as fixtures_roles_and_acl_pass;
rollback;
