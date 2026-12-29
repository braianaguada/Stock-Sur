begin;
-- The agenda is separate from document workflow and never writes documents, stock,
-- cash, or customer balances. Existing follow-up rows and contact counts are kept.
create table public.budget_follow_up_requests (
  company_id uuid not null references public.companies(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  request_id uuid not null,
  actor_id uuid not null references auth.users(id),
  payload_hash text not null,
  created_at timestamptz not null default now(),
  primary key (company_id, request_id)
);
alter table public.budget_follow_up_requests enable row level security;
revoke all on public.budget_follow_up_requests from public, anon, authenticated;
-- All changes go through the checked, serialized RPC. No active frontend consumer
-- of the old direct write policies exists; retaining reads preserves history.
revoke insert, update, delete on public.budget_follow_ups from public, anon, authenticated;

create function public.list_budget_follow_up_agenda(
  p_company_id uuid, p_search text default '', p_state text default 'PENDING',
  p_date_from date default null, p_date_to date default null,
  p_page integer default 1, p_page_size integer default 10,
  p_selected_id uuid default null
) returns jsonb language plpgsql stable security invoker
set search_path = public, pg_temp as $$
declare
  actor uuid := auth.uid();
  today date := timezone('America/Argentina/Buenos_Aires', now())::date;
  search_term text := public.normalize_document_search(p_search);
  result jsonb;
begin
  if actor is null or not coalesce(public.is_company_member(actor,p_company_id),false)
    or not coalesce(public.is_company_operable(p_company_id),false)
    or not coalesce(public.has_company_permission(actor,p_company_id,'documents.view'),false) then
    raise exception 'Sin permiso para consultar el seguimiento de presupuestos' using errcode='42501';
  end if;
  if p_state is null or p_state not in ('PENDING','ALL','OVERDUE','DUE_TODAY','DUE','EXPIRED','UPCOMING','UNSCHEDULED','RESOLVED','DRAFT')
    or p_page is null or p_page < 1 or p_page_size is null or p_page_size not between 1 and 100
    or (p_date_from is not null and p_date_to is not null and p_date_from > p_date_to)
    or length(coalesce(p_search,'')) > 150 then
    raise exception 'Filtros de seguimiento inválidos' using errcode='22023';
  end if;

  with base as (
    select d.id, d.status::text as status, d.point_of_sale, d.document_number,
      d.issue_date, d.valid_until, d.customer_id, d.customer_name, d.customer_kind::text as customer_kind,
      d.total, d.price_list_id,
      case when d.price_list_id is null then null
        when pl.id is null then null
        else greatest(pl.updated_at, pl.last_recalculated_at) > d.created_at end as price_list_activity_after_quote,
      case when f.id is null then null else to_jsonb(f) end as "followUp",
      case
        when d.status = 'BORRADOR' then 'DRAFT'
        when d.status <> 'ENVIADO' then 'RESOLVED'
        when f.next_contact_on < today then 'OVERDUE'
        when f.next_contact_on = today then 'DUE_TODAY'
        when d.valid_until < today then 'EXPIRED'
        when f.next_contact_on is not null then 'UPCOMING'
        else 'UNSCHEDULED'
      end as "trackingState",
      f.next_contact_on as sort_contact,
      case f.priority when 'HIGH' then 0 when 'LOW' then 2 else 1 end as sort_priority,
      d.created_at
    from public.documents d
    left join public.budget_follow_ups f on f.document_id=d.id and f.company_id=d.company_id
    left join public.price_lists pl on pl.id=d.price_list_id and pl.company_id=d.company_id
    where d.company_id=p_company_id and d.doc_type='PRESUPUESTO'
      and d.customer_kind <> 'INTERNO'
  ), matching as (
    select * from base b
    where (p_date_from is null or b.issue_date >= p_date_from)
      and (p_date_to is null or b.issue_date <= p_date_to)
      and (search_term = '' or strpos(public.normalize_document_search(concat_ws(' ',
        b.customer_name, b.document_number::text,
        lpad(b.point_of_sale::text,4,'0')||'-'||lpad(b.document_number::text,8,'0')
      )),search_term)>0)
  ), filtered as (
    select *,case "trackingState"
      when 'OVERDUE' then 0 when 'DUE_TODAY' then 1 when 'EXPIRED' then 2
      when 'UPCOMING' then 3 when 'UNSCHEDULED' then 4 when 'DRAFT' then 5 else 6 end as sort_state
    from matching
    where p_state='ALL' or "trackingState"=p_state
      or (p_state='PENDING' and "trackingState" not in ('RESOLVED','DRAFT'))
      or (p_state='DUE' and "trackingState" in ('OVERDUE','DUE_TODAY'))
  ), counts as (
    select count(*) as total,
      least(p_page::bigint,greatest(1::bigint,(count(*)+p_page_size-1)/p_page_size)) as page
    from filtered
  ), summary as (
    select count(*) filter (where "trackingState"='OVERDUE') as overdue,
      count(*) filter (where "trackingState"='DUE_TODAY') as due_today,
      count(*) filter (where "trackingState"='EXPIRED') as expired,
      count(*) filter (where "trackingState"='UPCOMING') as upcoming,
      count(*) filter (where "trackingState"='UNSCHEDULED') as unscheduled,
      coalesce(sum(total) filter (where "trackingState" not in ('RESOLVED','DRAFT')),0) as pending_amount
    from matching
  )
  select jsonb_build_object('today',today,'total',counts.total,'page',counts.page,
    'can_edit',coalesce(public.has_company_permission(actor,p_company_id,'documents.edit'),false),
    'summary',to_jsonb(summary),
    'selected', (select to_jsonb(s) - 'sort_contact' - 'sort_priority' - 'created_at' from base s where s.id=p_selected_id),
    'rows',coalesce((
      select jsonb_agg(to_jsonb(r) - 'sort_contact' - 'sort_priority' - 'sort_state' - 'created_at'
        order by r.sort_state,r.sort_priority,r.sort_contact nulls last,r.created_at desc,r.id)
      from (select * from filtered order by sort_state,sort_priority,sort_contact nulls last,created_at desc,id
        limit p_page_size offset ((counts.page-1)*p_page_size)) r
    ),'[]'::jsonb))
  into result from counts cross join summary;
  return result;
end; $$;

create function public.save_budget_follow_up(
  p_company_id uuid, p_document_id uuid, p_request_id uuid,
  p_expected_updated_at timestamptz, p_priority text, p_next_contact_on date,
  p_notes text, p_record_contact boolean
) returns jsonb language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  actor uuid := auth.uid();
  d public.documents%rowtype;
  f public.budget_follow_ups%rowtype;
  previous_request public.budget_follow_up_requests%rowtype;
  fingerprint text;
  clean_notes text := nullif(btrim(p_notes),'');
begin
  if actor is null or not coalesce(public.is_company_member(actor,p_company_id),false)
    or not coalesce(public.is_company_operable(p_company_id),false)
    or not coalesce(public.has_company_permission(actor,p_company_id,'documents.view'),false)
    or not coalesce(public.has_company_permission(actor,p_company_id,'documents.edit'),false) then
    raise exception 'Sin permiso para modificar el seguimiento de presupuestos' using errcode='42501';
  end if;
  if p_request_id is null or p_priority is null or p_priority not in ('HIGH','NORMAL','LOW')
    or p_record_contact is null or length(coalesce(clean_notes,''))>2000 then
    raise exception 'Datos de seguimiento inválidos' using errcode='22023';
  end if;
  -- Explicit company + document type guards, including internal documents.
  -- The document lock serializes updates with both follow-up changes and status transitions.
  select * into d from public.documents
    where id=p_document_id and company_id=p_company_id and doc_type='PRESUPUESTO'
      and customer_kind <> 'INTERNO' for update;
  if not found then raise exception 'Presupuesto no disponible' using errcode='42501'; end if;
  fingerprint := encode(sha256(convert_to(jsonb_build_array(
    p_document_id,p_expected_updated_at,p_priority,p_next_contact_on,clean_notes,p_record_contact
  )::text,'UTF8')),'hex');
  select * into previous_request from public.budget_follow_up_requests
    where company_id=p_company_id and request_id=p_request_id;
  if found then
    if previous_request.actor_id is distinct from actor
      or previous_request.document_id is distinct from p_document_id
      or previous_request.payload_hash is distinct from fingerprint then
      raise exception 'Identificador de operación ya utilizado' using errcode='22023';
    end if;
    select * into f from public.budget_follow_ups
      where company_id=p_company_id and document_id=p_document_id;
    return jsonb_build_object('followUp',to_jsonb(f),'replayed',true);
  end if;
  if d.status <> 'ENVIADO' then
    raise exception 'Solo los presupuestos enviados admiten seguimiento operativo' using errcode='55000';
  end if;
  select * into f from public.budget_follow_ups
    where company_id=p_company_id and document_id=p_document_id for update;
  if p_expected_updated_at is distinct from f.updated_at then
    raise exception 'El seguimiento cambió. Volvé a abrirlo antes de guardar' using errcode='40001';
  end if;
  -- A request for another document using the same ID can race; unique-key rollback
  -- guarantees no follow-up write survives that collision.
  insert into public.budget_follow_up_requests(company_id,document_id,request_id,actor_id,payload_hash)
    values(p_company_id,p_document_id,p_request_id,actor,fingerprint);
  insert into public.budget_follow_ups as b(company_id,document_id,priority,next_contact_on,notes,
    last_contacted_at,contact_count,created_by,updated_by)
  values(p_company_id,p_document_id,p_priority,p_next_contact_on,clean_notes,
    case when p_record_contact then clock_timestamp() else null end,
    case when p_record_contact then 1 else 0 end,actor,actor)
  on conflict(company_id,document_id) do update set
    priority=excluded.priority,next_contact_on=excluded.next_contact_on,notes=excluded.notes,
    last_contacted_at=case when p_record_contact then excluded.last_contacted_at else b.last_contacted_at end,
    contact_count=b.contact_count + case when p_record_contact then 1 else 0 end
  returning * into f;
  return jsonb_build_object('followUp',to_jsonb(f),'replayed',false);
end; $$;

create function public.budget_follow_up_request_applied(
  p_company_id uuid, p_document_id uuid, p_request_id uuid
) returns boolean language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
    or not coalesce(public.is_company_operable(p_company_id),false)
    or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'documents.view'),false)
    or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'documents.edit'),false) then
    raise exception 'Sin permiso para consultar la operación de seguimiento' using errcode='42501';
  end if;
  -- Wait for an in-flight operation on the same document before checking the receipt.
  perform 1 from public.documents where id=p_document_id and company_id=p_company_id and doc_type='PRESUPUESTO' and customer_kind<>'INTERNO' for share;
  if not found then raise exception 'Presupuesto no disponible' using errcode='42501'; end if;
  return exists(select 1 from public.budget_follow_up_requests
    where company_id=p_company_id and document_id=p_document_id and request_id=p_request_id and actor_id=auth.uid());
end; $$;
revoke all on function public.list_budget_follow_up_agenda(uuid,text,text,date,date,integer,integer,uuid) from public,anon;
revoke all on function public.save_budget_follow_up(uuid,uuid,uuid,timestamptz,text,date,text,boolean) from public,anon;
revoke all on function public.budget_follow_up_request_applied(uuid,uuid,uuid) from public,anon;
grant execute on function public.list_budget_follow_up_agenda(uuid,text,text,date,date,integer,integer,uuid) to authenticated;
grant execute on function public.save_budget_follow_up(uuid,uuid,uuid,timestamptz,text,date,text,boolean) to authenticated;
grant execute on function public.budget_follow_up_request_applied(uuid,uuid,uuid) to authenticated;

commit;
