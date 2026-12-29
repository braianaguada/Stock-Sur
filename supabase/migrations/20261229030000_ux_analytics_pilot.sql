-- First-party, coarse, company/day aggregate only. No raw events, actor IDs, session IDs, forms or coordinates.
-- Rollout stays locked until staging migration/permissions/retention job are verified by the database owner.
begin;
create table public.ux_analytics_rollout (
  singleton boolean primary key check (singleton),
  ready boolean not null default false
);
insert into public.ux_analytics_rollout (singleton) values (true);
create table public.ux_analytics_companies (
  company_id uuid primary key references public.companies(id) on delete cascade,
  enabled boolean not null default false,
  generation integer not null default 0 check (generation >= 0)
);
create table public.ux_analytics_daily (
  company_id uuid not null references public.companies(id) on delete cascade,
  day date not null,
  route text not null,
  control text not null,
  kind text not null check (kind in ('view','click','start','success','error')),
  viewport text not null check (viewport in ('compact','wide')),
  cell smallint not null check (cell between -1 and 35 and ((kind='click')=(cell>=0))),
  count integer not null check (count between 1 and 1000000),
  primary key (company_id, day, route, control, kind, viewport, cell)
);
create index ux_analytics_daily_purge_idx on public.ux_analytics_daily(day);
alter table public.ux_analytics_rollout enable row level security;
alter table public.ux_analytics_companies enable row level security;
alter table public.ux_analytics_daily enable row level security;
-- No direct table privileges/policies: even authenticated users use restricted RPCs only.
revoke all on public.ux_analytics_rollout, public.ux_analytics_companies, public.ux_analytics_daily from public, anon, authenticated;

create function public.ux_analytics_actor_ok(p_company_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public
as $$
  select coalesce(auth.uid() is not null
    and coalesce(auth.jwt()->>'is_impersonation','false') <> 'true'
    and coalesce(public.is_company_operable(p_company_id),false)
    and coalesce(public.is_company_member(auth.uid(), p_company_id),false), false);
$$;
create function public.ux_analytics_route_ok(p_route text) returns boolean
language sql immutable set search_path = pg_catalog, public
as $$
  select coalesce(p_route in ('home','items','stock','prices','documents','services','cash','cash-totals','settings','combos','suppliers','purchases','imports','quotes','jobs','technicians','customers','accounts','settlements','billing'),false);
$$;
create function public.ux_analytics_event_ok(p_route text, p_control text, p_kind text, p_viewport text, p_cell integer) returns boolean
language sql immutable set search_path = pg_catalog, public
as $$
  select coalesce(public.ux_analytics_route_ok(p_route)
    and p_viewport in ('compact','wide')
    and case
      when p_kind='view' then p_control='page' and p_cell=-1
      when p_kind='click' then p_cell between 0 and 35
        and (p_control='nav.modules' or (left(p_control,4)='nav.' and public.ux_analytics_route_ok(substr(p_control,5)))
          or case p_route
          when 'items' then p_control in ('items.new','items.save','items.cost','items.price','items.stock')
          when 'stock' then p_control in ('stock.new','stock.save')
          when 'prices' then p_control in ('prices.quick','prices.list','prices.cost','prices.override','prices.recalculate')
          when 'documents' then p_control in ('documents.new-budget','documents.new-remito','documents.save','documents.submit')
          when 'services' then p_control in ('services.new','services.save')
          when 'cash' then p_control in ('cash.new-sale','cash.sale','cash.new-expense','cash.expense','cash.close')
          when 'settings' then p_control='settings.save' else false end)
      when p_kind in ('start','success','error') then p_cell=-1 and case p_route
          when 'items' then p_control='items.save'
          when 'stock' then p_control='stock.save'
          when 'prices' then p_control in ('prices.cost','prices.override','prices.recalculate')
          when 'documents' then p_control='documents.save'
          when 'services' then p_control='services.save'
          when 'cash' then p_control in ('cash.sale','cash.expense')
          when 'settings' then p_control='settings.save' else false end
      else false end, false);
$$;
create function public.ux_analytics_state(p_company_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare r public.ux_analytics_companies%rowtype; available boolean;
begin
  if not public.ux_analytics_actor_ok(p_company_id) then raise exception 'Acceso denegado' using errcode='42501'; end if;
  select ready into available from public.ux_analytics_rollout where singleton;
  select * into r from public.ux_analytics_companies where company_id=p_company_id;
  return jsonb_build_object('available',coalesce(available,false),'enabled',coalesce(available and r.enabled,false),'generation',coalesce(r.generation,0));
end $$;

create function public.ux_analytics_set_enabled(p_company_id uuid,p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare r public.ux_analytics_companies%rowtype; available boolean;
begin
  if not public.ux_analytics_actor_ok(p_company_id)
    or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'settings.manage'),false)
    then raise exception 'Acceso denegado' using errcode='42501'; end if;
  if p_enabled is null then raise exception 'Opción inválida' using errcode='22023'; end if;
  select ready into available from public.ux_analytics_rollout where singleton for share;
  if p_enabled and not coalesce(available,false) then raise exception 'Piloto no habilitado' using errcode='55000'; end if;
  insert into public.ux_analytics_companies as existing (company_id,enabled,generation)
    values (p_company_id,p_enabled,1)
    on conflict (company_id) do update set enabled=excluded.enabled,
    generation=existing.generation+1 returning * into r;
  if not p_enabled then
    delete from public.ux_analytics_daily where company_id=p_company_id;
  end if;
  return jsonb_build_object('available',coalesce(available,false),'enabled',coalesce(available and r.enabled,false),'generation',r.generation);
end $$;

create function public.ux_analytics_record(p_company_id uuid,p_generation integer,p_events jsonb) returns boolean
language plpgsql security definer set search_path = pg_catalog, public as $$
declare r public.ux_analytics_companies%rowtype; available boolean; event jsonb;
  v_route text; v_control text; v_kind text; v_viewport text; v_cell integer;
  today date := (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if not public.ux_analytics_actor_ok(p_company_id) then raise exception 'Acceso denegado' using errcode='42501'; end if;
  select ready into available from public.ux_analytics_rollout where singleton for share;
  if not coalesce(available,false) then return false; end if;
  select * into r from public.ux_analytics_companies where company_id=p_company_id for share;
  if not coalesce(r.enabled,false) or p_generation is distinct from r.generation then return false; end if;
  if jsonb_typeof(p_events) is distinct from 'array' then raise exception 'Medición inválida' using errcode='22023'; end if;
  if jsonb_array_length(p_events) not between 1 and 20 then raise exception 'Medición inválida' using errcode='22023'; end if;
  -- Validate every event shape first. Never persist JSON, user-supplied timestamp or unidentified fields.
  for event in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(event) <> 'object' then raise exception 'Medición inválida' using errcode='22023'; end if;
    if not event ?& array['route','control','kind','viewport','cell']
      or (select count(*) from jsonb_object_keys(event)) <> 5
      or jsonb_typeof(event->'route') <> 'string' or jsonb_typeof(event->'control') <> 'string'
      or jsonb_typeof(event->'kind') <> 'string' or jsonb_typeof(event->'viewport') <> 'string'
      or jsonb_typeof(event->'cell') <> 'number' or (event->>'cell') !~ '^(-1|[0-9]{1,2})$' then
      raise exception 'Medición inválida' using errcode='22023';
    end if;
    v_route := event->>'route'; v_control := event->>'control'; v_kind := event->>'kind';
    v_viewport := event->>'viewport'; v_cell := (event->>'cell')::integer;
    if not public.ux_analytics_event_ok(v_route,v_control,v_kind,v_viewport,v_cell)
      then raise exception 'Medición inválida' using errcode='22023'; end if;
  end loop;
  insert into public.ux_analytics_daily as d (company_id,day,route,control,kind,viewport,cell,count)
    select p_company_id,today,value->>'route',value->>'control',value->>'kind',value->>'viewport',(value->>'cell')::smallint,count(*)::integer
    from jsonb_array_elements(p_events)
    group by value->>'route',value->>'control',value->>'kind',value->>'viewport',(value->>'cell')::smallint
    order by value->>'route',value->>'control',value->>'kind',value->>'viewport',(value->>'cell')::smallint
    on conflict (company_id,day,route,control,kind,viewport,cell)
    do update set count=least(1000000,d.count+excluded.count);
  return true;
end $$;

create function public.ux_analytics_summary(p_company_id uuid,p_route text,p_viewport text,p_days integer) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare today date := (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if not public.ux_analytics_actor_ok(p_company_id)
    or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'settings.manage'),false)
    then raise exception 'Acceso denegado' using errcode='42501'; end if;
  if not public.ux_analytics_route_ok(p_route) or p_viewport is null or p_viewport not in ('compact','wide')
    or p_days is null or p_days not between 1 and 30 then raise exception 'Filtro inválido' using errcode='22023'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.control,t.kind,t.cell)
    from (select control,kind,cell,sum(count)::bigint as count from public.ux_analytics_daily
      where company_id=p_company_id and day between today-(p_days-1) and today
      and route=p_route and viewport=p_viewport group by control,kind,cell) t),'[]'::jsonb);
end $$;

-- Database owner schedules daily via approved pg_cron configuration before unlocking rollout.
create function public.ux_analytics_purge_expired() returns void
language sql security definer set search_path = pg_catalog, public as $$
  delete from public.ux_analytics_daily where day < (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date-29;
$$;
revoke all on function public.ux_analytics_actor_ok(uuid),public.ux_analytics_route_ok(text),
  public.ux_analytics_event_ok(text,text,text,text,integer),public.ux_analytics_purge_expired()
  from public,anon,authenticated;
revoke all on function public.ux_analytics_state(uuid),public.ux_analytics_set_enabled(uuid,boolean),
  public.ux_analytics_record(uuid,integer,jsonb),public.ux_analytics_summary(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.ux_analytics_state(uuid),public.ux_analytics_set_enabled(uuid,boolean),
  public.ux_analytics_record(uuid,integer,jsonb),public.ux_analytics_summary(uuid,text,text,integer) to authenticated;
commit;
