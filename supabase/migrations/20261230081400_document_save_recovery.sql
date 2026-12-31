-- Durable, private, actor-scoped receipt for commercial and service draft saves.
-- The invoker wrapper preserves all existing canonical RLS and validation.
create schema if not exists stock_sur_private;
revoke all on schema stock_sur_private from public, anon;
grant usage on schema stock_sur_private to authenticated;

create table stock_sur_private.document_save_attempts (
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_id uuid not null,
  kind text not null check (kind in ('commercial','service')),
  request_id uuid not null,
  signature text,
  document_id uuid,
  created_at timestamptz not null default now(),
  primary key (company_id, actor_id, kind, request_id),
  check ((signature is null) = (document_id is null))
);
alter table stock_sur_private.document_save_attempts enable row level security;
revoke all on stock_sur_private.document_save_attempts from public, anon, authenticated;
grant select, insert on stock_sur_private.document_save_attempts to authenticated;
create policy document_save_attempt_scope_read on stock_sur_private.document_save_attempts for select to authenticated
using (actor_id=auth.uid() and public.is_company_member(auth.uid(),company_id));
create policy document_save_attempt_scope_insert on stock_sur_private.document_save_attempts for insert to authenticated
with check (actor_id=auth.uid() and public.is_company_member(auth.uid(),company_id));

create or replace function public.save_document_attempt_v1(p_company_id uuid,p_request_id uuid,p_kind text,p_payload jsonb)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  actor uuid:=auth.uid();
  scope_key text;
  existing stock_sur_private.document_save_attempts%rowtype;
  signature text;
  result_id uuid;
  target_id uuid;
  source_id uuid;
  operation text:=coalesce(p_payload->>'p_operation','save');
begin
  if actor is null or p_request_id is null or p_kind is null or p_kind not in ('commercial','service')
    or jsonb_typeof(p_payload) is distinct from 'object'
    or not coalesce(public.is_company_member(actor,p_company_id),false)
    or not exists(select 1 from public.companies where id=p_company_id and status='ACTIVE')
  then raise exception 'Operación no disponible' using errcode='42501'; end if;
  target_id:=(p_payload->>'p_document_id')::uuid;
  if operation not in ('save','copy') or (operation='copy' and target_id is not null) then raise exception 'Operación inválida' using errcode='22023';end if;
  if not coalesce(public.has_company_permission(actor,p_company_id,case when target_id is null then 'documents.create' else 'documents.edit' end),false)
    then raise exception 'Sin permiso para guardar documentos' using errcode='42501';end if;
  scope_key:=p_company_id::text||':'||actor::text||':'||p_kind||':'||p_request_id::text;
  perform pg_advisory_xact_lock(hashtextextended(scope_key,0));
  signature:=encode(sha256(convert_to(p_payload::text,'UTF8')),'hex');
  select * into existing from stock_sur_private.document_save_attempts a
    where a.company_id=p_company_id and a.actor_id=actor and a.kind=p_kind and a.request_id=p_request_id;
  if found then
    if existing.signature is null or existing.signature<>signature then
      raise exception 'El intento ya se cerró o tiene datos diferentes' using errcode='22023';
    end if;
    -- A receipt is not authority to access a document. Check the exact target
    -- through the caller's normal RLS, including current documents.view.
    -- P0002 is intentionally not a definite rollback classification in the
    -- client: preserve the pending UUID rather than minting another save.
    if (p_kind='commercial' and not exists(select 1 from public.documents d where d.id=existing.document_id and d.company_id=p_company_id))
      or (p_kind='service' and not exists(select 1 from public.service_documents d where d.id=existing.document_id and d.company_id=p_company_id))
    then raise exception 'El documento registrado no está disponible para recuperar. No se creó otro documento.' using errcode='P0002';end if;
    return existing.document_id;
  end if;
  if operation='copy' then
    source_id:=(p_payload->>'p_source_document_id')::uuid;
    if p_kind='commercial' then
      if not exists(select 1 from public.documents where id=source_id and company_id=p_company_id) then raise exception 'Documento no disponible' using errcode='42501';end if;
      select d.id into result_id from public.duplicate_document(source_id) d;
    else
      if not exists(select 1 from public.service_documents where id=source_id and company_id=p_company_id) then raise exception 'Documento de servicio no disponible' using errcode='42501';end if;
      select d.id into result_id from public.create_service_document_copy_with_sections(source_id,(p_payload->>'p_target_type')::public.service_document_type) d;
    end if;
  elsif p_kind='commercial' then
    result_id:=public.save_document_draft_atomic(p_company_id,target_id,p_payload->'p_header',p_payload->'p_lines');
  else
    select s.id into result_id from public.save_service_document_with_sections(
      target_id,p_company_id,(p_payload->>'p_customer_id')::uuid,
      (p_payload->>'p_status')::public.service_document_status,
      p_payload->>'p_reference',(p_payload->>'p_issue_date')::date,(p_payload->>'p_valid_until')::date,
      p_payload->>'p_delivery_time',p_payload->>'p_payment_terms',p_payload->>'p_delivery_location',
      p_payload->>'p_intro_text',p_payload->>'p_closing_text',p_payload->>'p_currency',p_payload->'p_lines',
      p_payload->>'p_exchange_rate_source',(p_payload->>'p_exchange_rate')::numeric,(p_payload->>'p_exchange_rate_date')::date,
      (p_payload->>'p_exchange_rate_fetched_at')::timestamptz,p_payload->>'p_exchange_rate_snapshot_label',
      (p_payload->>'p_show_exchange_rate_note')::boolean,p_payload->>'p_pricing_mode',(p_payload->>'p_global_total')::numeric,
      (p_payload->>'p_hide_line_prices')::boolean,(p_payload->>'p_include_tax')::boolean,(p_payload->>'p_tax_rate')::numeric
    ) s;
  end if;
  if result_id is null then raise exception 'No se confirmó el guardado' using errcode='22023';end if;
  insert into stock_sur_private.document_save_attempts(company_id,actor_id,kind,request_id,signature,document_id)
    values(p_company_id,actor,p_kind,p_request_id,signature,result_id);
  return result_id;
end; $$;

-- Lock shares the same key as save. Explicitly closing an absent attempt writes
-- a tombstone: a late network request for the old UUID can never create a draft.
create or replace function public.recover_document_save_attempt_v1(p_company_id uuid,p_request_id uuid,p_kind text,p_close_if_absent boolean default false)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare actor uuid:=auth.uid(); existing stock_sur_private.document_save_attempts%rowtype;
begin
  if actor is null or p_request_id is null or p_kind is null or p_kind not in ('commercial','service')
    or not coalesce(public.is_company_member(actor,p_company_id),false)
    or not exists(select 1 from public.companies where id=p_company_id and status='ACTIVE')
    or not (coalesce(public.has_company_permission(actor,p_company_id,'documents.create'),false)
      or coalesce(public.has_company_permission(actor,p_company_id,'documents.edit'),false))
  then raise exception 'Operación no disponible' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||actor::text||':'||p_kind||':'||p_request_id::text,0));
  select * into existing from stock_sur_private.document_save_attempts a
    where a.company_id=p_company_id and a.actor_id=actor and a.kind=p_kind and a.request_id=p_request_id;
  if found then
    if existing.document_id is not null then
    -- A receipt is not authority to access a document. Check the exact target
    -- through the caller's normal RLS, including current documents.view.
    -- P0002 is intentionally not a definite rollback classification in the
    -- client: preserve the pending UUID rather than minting another save.
    if (p_kind='commercial' and not exists(select 1 from public.documents d where d.id=existing.document_id and d.company_id=p_company_id))
      or (p_kind='service' and not exists(select 1 from public.service_documents d where d.id=existing.document_id and d.company_id=p_company_id))
    then raise exception 'El documento registrado no está disponible para recuperar. No se creó otro documento.' using errcode='P0002';end if;
    end if;
    return jsonb_build_object('status',case when existing.document_id is null then 'CLOSED' else 'SAVED' end,'documentId',existing.document_id);
  end if;
  if not p_close_if_absent then return jsonb_build_object('status','NOT_FOUND');end if;
  insert into stock_sur_private.document_save_attempts(company_id,actor_id,kind,request_id)
    values(p_company_id,actor,p_kind,p_request_id);
  return jsonb_build_object('status','CLOSED');
end; $$;
revoke all on function public.save_document_attempt_v1(uuid,uuid,text,jsonb) from public,anon;
revoke all on function public.recover_document_save_attempt_v1(uuid,uuid,text,boolean) from public,anon;
grant execute on function public.save_document_attempt_v1(uuid,uuid,text,jsonb) to authenticated;
grant execute on function public.recover_document_save_attempt_v1(uuid,uuid,text,boolean) to authenticated;

-- Legacy quote creation is retired; previous records remain consultable by RLS.
drop policy if exists quotes_insert_company_member on public.quotes;
drop policy if exists quotes_update_company_member on public.quotes;
drop policy if exists quotes_delete_company_member on public.quotes;
drop policy if exists quote_lines_insert_company_member on public.quote_lines;
drop policy if exists quote_lines_update_company_member on public.quote_lines;
drop policy if exists quote_lines_delete_company_member on public.quote_lines;
notify pgrst,'reload schema';
