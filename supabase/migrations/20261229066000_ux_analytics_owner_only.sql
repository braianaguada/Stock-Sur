-- Restrict UX analytics administration and aggregate reads to the designated owner.
-- No account is assigned automatically; staging must remain off until the real owner is verified.
begin;
create table public.ux_analytics_owner (
  singleton boolean primary key check (singleton),
  user_id uuid not null references auth.users(id) on delete cascade
);
alter table public.ux_analytics_owner enable row level security;
revoke all on public.ux_analytics_owner from public, anon, authenticated;

create function public.ux_analytics_can_manage(p_company_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public
as $$
  select coalesce(public.ux_analytics_actor_ok(p_company_id)
    and coalesce(public.is_superadmin(auth.uid()),false)
    and exists(select 1 from public.ux_analytics_owner where singleton and user_id=auth.uid()),false);
$$;
revoke all on function public.ux_analytics_can_manage(uuid) from public, anon, authenticated;
grant execute on function public.ux_analytics_can_manage(uuid) to authenticated;

create or replace function public.ux_analytics_set_enabled(p_company_id uuid,p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare r public.ux_analytics_companies%rowtype; available boolean;
begin
  if not public.ux_analytics_can_manage(p_company_id)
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

create or replace function public.ux_analytics_summary(p_company_id uuid,p_route text,p_viewport text,p_days integer) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare today date := (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if not public.ux_analytics_can_manage(p_company_id)
    then raise exception 'Acceso denegado' using errcode='42501'; end if;
  if not public.ux_analytics_route_ok(p_route) or p_viewport is null or p_viewport not in ('compact','wide')
    or p_days is null or p_days not between 1 and 30 then raise exception 'Filtro inválido' using errcode='22023'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.control,t.kind,t.cell)
    from (select control,kind,cell,sum(count)::bigint as count from public.ux_analytics_daily
      where company_id=p_company_id and day between today-(p_days-1) and today
      and route=p_route and viewport=p_viewport group by control,kind,cell) t),'[]'::jsonb);
end $$;

-- Preserve only the original RPC grants; no direct access to data or owner table.
revoke all on function public.ux_analytics_set_enabled(uuid,boolean),public.ux_analytics_summary(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.ux_analytics_set_enabled(uuid,boolean),public.ux_analytics_summary(uuid,text,text,integer) to authenticated;
commit;
