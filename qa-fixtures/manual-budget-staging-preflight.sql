-- Read-only preflight for a PRE-EXISTING synthetic staging company.
-- Supply the UUIDs of the QA company, seller/approver, read-only member, list and
-- active item using psql -v. Do not point this at a business/production company.
-- Example: psql "$STAGING_DATABASE_URL" -v qa_company='...' -v qa_actor='...' \
--   -v qa_readonly_actor='...' -v qa_list='...' -v qa_item='...' \
--   -f qa-fixtures/manual-budget-staging-preflight.sql
-- No fixture is created here. No RPC that mutates a business record is invoked.
\set ON_ERROR_STOP on
begin read only;
select set_config('qa.company', :'qa_company', true) as qa_config_company \gset
select set_config('qa.actor', :'qa_actor', true) as qa_config_actor \gset
select set_config('qa.readonly_actor', :'qa_readonly_actor', true) as qa_config_readonly_actor \gset
select set_config('qa.list', :'qa_list', true) as qa_config_list \gset
select set_config('qa.item', :'qa_item', true) as qa_config_item \gset
do $$
declare
  c uuid := current_setting('qa.company')::uuid;
  a uuid := current_setting('qa.actor')::uuid;
  ro uuid := current_setting('qa.readonly_actor')::uuid;
  pl uuid := current_setting('qa.list')::uuid;
  it uuid := current_setting('qa.item')::uuid;
begin
  if not exists(select 1 from public.companies where id=c and status='ACTIVE'
    and (name || ' ' || coalesce(slug,'')) ~* '(qa|test|sintet|sandbox)') then
    raise exception 'Preflight detuvo: la empresa no parece ser una fixture QA explícita';
  end if;
  if not coalesce(public.is_company_member(a,c),false)
    or not coalesce(public.has_company_permission(a,c,'documents.create'),false)
    or not coalesce(public.has_company_permission(a,c,'documents.edit'),false)
    or not coalesce(public.has_company_permission(a,c,'documents.approve'),false) then
    raise exception 'La cuenta QA no tiene create/edit/approve en la empresa';
  end if;
  if not coalesce(public.is_company_member(ro,c),false)
    or coalesce(public.has_company_permission(ro,c,'documents.create'),false)
    or coalesce(public.has_company_permission(ro,c,'documents.edit'),false)
    or coalesce(public.has_company_permission(ro,c,'documents.approve'),false) then
    raise exception 'La segunda cuenta debe ser miembro QA sin create/edit/approve';
  end if;
  if not exists(select 1 from public.price_lists where id=pl and company_id=c)
    or not exists(select 1 from public.items where id=it and company_id=c and is_active
      and public.normalize_sale_unit(unit) in ('un','kg','g','lt','ml','m','cm'))
    or not exists(select 1 from public.price_list_items where price_list_id=pl and item_id=it and company_id=c and is_active) then
    raise exception 'La lista y el producto activos no forman una fixture válida en la empresa QA';
  end if;
  if to_regprocedure('public.save_document_draft_atomic(uuid,uuid,jsonb,jsonb)') is null
    or to_regprocedure('public.approve_budget_create_remito(uuid)') is null then
    raise exception 'Faltan RPC requeridas para Documentos';
  end if;
  if has_function_privilege('anon','public.save_document_draft_atomic(uuid,uuid,jsonb,jsonb)','EXECUTE')
    or not has_function_privilege('authenticated','public.save_document_draft_atomic(uuid,uuid,jsonb,jsonb)','EXECUTE') then
    raise exception 'Permisos RPC de guardado inesperados';
  end if;
  if to_regprocedure('public.approve_budget_create_remito_with_links(uuid,uuid,uuid,jsonb)') is not null then
    if has_function_privilege('anon','public.approve_budget_create_remito_with_links(uuid,uuid,uuid,jsonb)','EXECUTE')
      or not has_function_privilege('authenticated','public.approve_budget_create_remito_with_links(uuid,uuid,uuid,jsonb)','EXECUTE') then
      raise exception 'Permisos RPC de conversion inesperados';
    end if;
  end if;
end;
$$;
-- Report booleans only, never IDs, names, amounts or personal details.
select
  position('manual_count' in pg_get_functiondef('public.save_document_draft_atomic(uuid,uuid,jsonb,jsonb)'::regprocedure))>0 as manual_line_migration_present,
  position('quoted_total' in pg_get_functiondef('public.save_document_draft_atomic(uuid,uuid,jsonb,jsonb)'::regprocedure))>0 as manual_total_reconciliation_present,
  to_regprocedure('public.approve_budget_create_remito_with_links(uuid,uuid,uuid,jsonb)') is not null as conversion_wizard_present,
  true as fixtures_and_roles_pass;
rollback;
