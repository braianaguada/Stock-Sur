-- Restrict the legacy recalculation RPC to an authenticated actor with effective
-- editing permission on the list company. Preserve the signature for current clients.
begin;

create or replace function public.recalculate_price_list(
  p_price_list_id uuid,
  p_actor uuid default auth.uid()
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_company_id uuid;
  v_affected_count integer := 0;
begin
  if v_actor is null or (p_actor is not null and p_actor is distinct from v_actor) then
    raise exception 'No tenés permiso para recalcular esta lista' using errcode = '42501';
  end if;

  select company_id
  into v_company_id
  from public.price_lists
  where id = p_price_list_id
  for update;

  if v_company_id is null
     or not coalesce(public.is_company_operable(v_company_id), false)
     or not coalesce(public.has_company_permission(v_actor, v_company_id, 'price_lists.edit'), false) then
    raise exception 'No tenés permiso para recalcular esta lista' using errcode = '42501';
  end if;

  insert into public.price_list_items as existing (
    company_id,
    price_list_id,
    item_id,
    is_active,
    base_cost,
    flete_pct,
    utilidad_pct,
    impuesto_pct,
    calculated_price,
    needs_recalculation
  )
  select
    pl.company_id,
    pl.id,
    i.id,
    i.is_active,
    0,
    pl.flete_pct,
    pl.utilidad_pct,
    pl.impuesto_pct,
    0,
    true
  from public.price_lists pl
  join public.items i
    on i.company_id = pl.company_id
   and i.is_active = true
  where pl.id = p_price_list_id
  on conflict (price_list_id, item_id) do update
    set is_active = excluded.is_active,
        needs_recalculation = (
          existing.needs_recalculation
          or existing.is_active is distinct from excluded.is_active
        );

  update public.price_list_items pli
    set base_cost = ipb.base_cost,
        flete_pct = pl.flete_pct,
        utilidad_pct = pl.utilidad_pct,
        impuesto_pct = pl.impuesto_pct,
        calculated_price = public.compute_price_list_value(
          ipb.base_cost,
          pl.flete_pct,
          pl.utilidad_pct,
          pl.impuesto_pct
        ),
        needs_recalculation = false,
        last_calculated_at = now(),
        last_calculated_by = v_actor,
        is_active = true
  from public.price_lists pl
  join public.item_pricing_base ipb
    on ipb.company_id = pl.company_id
  where pli.price_list_id = pl.id
    and pli.company_id = pl.company_id
    and pli.item_id = ipb.item_id
    and pl.id = p_price_list_id
    and pli.needs_recalculation = true
    and pli.is_active = true;

  get diagnostics v_affected_count = row_count;

  update public.price_list_items pli
    set is_active = false
  where pli.price_list_id = p_price_list_id
    and pli.company_id = v_company_id
    and not exists (
      select 1
      from public.items i
      where i.company_id = pli.company_id
        and i.id = pli.item_id
        and i.is_active = true
    );

  update public.price_lists
    set status = 'UPDATED',
        last_recalculated_at = now(),
        last_recalculated_by = v_actor,
        updated_at = now(),
        updated_by = v_actor
  where id = p_price_list_id
    and company_id = v_company_id;

  insert into public.price_list_history (
    company_id,
    price_list_id,
    event_type,
    affected_items_count,
    created_by,
    details
  )
  values (
    v_company_id,
    p_price_list_id,
    'RECALCULATED',
    v_affected_count,
    v_actor,
    jsonb_build_object('scope', 'affected_active_items_only')
  );

  return v_affected_count;
end;
$$;

-- Trigger-only helpers are not public mutation entry points.
revoke all on function public.ensure_price_list_items_for_company_item(uuid, uuid) from public, anon, authenticated;
revoke all on function public.seed_price_list_items_on_create() from public, anon, authenticated;
revoke all on function public.sync_item_pricing_base_with_items() from public, anon, authenticated;
revoke all on function public.mark_price_lists_pending_for_item_base_change() from public, anon, authenticated;
revoke all on function public.mark_price_list_pending_on_config_change() from public, anon, authenticated;
revoke all on function public.recalculate_price_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.recalculate_price_list(uuid, uuid) to authenticated;
commit;
