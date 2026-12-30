-- Explicit daily cash opening. Consultation must not insert or recalculate.
-- Preserve legacy callers used by already-authorized cash refunds.
create or replace function public.get_or_create_cash_closure(
  p_business_date date, p_company_id uuid
)
returns public.cash_closures
language plpgsql security definer set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_closure public.cash_closures%rowtype;
  v_can_open boolean;
  v_can_recalculate boolean;
begin
  if v_actor is null or p_company_id is null or p_business_date is null
     or not coalesce(public.has_company_permission(v_actor,p_company_id,'cash.view'),false) then
    raise exception 'No tienes permisos para operar caja' using errcode='42501';
  end if;
  v_can_open := coalesce(public.has_company_permission(v_actor,p_company_id,'cash.create'),false)
                  or coalesce(public.has_company_permission(v_actor,p_company_id,'cash.edit'),false);
  v_can_recalculate := v_can_open or coalesce(public.has_company_permission(v_actor,p_company_id,'cash.close'),false)
                                 or coalesce(public.has_company_permission(v_actor,p_company_id,'cash.cancel'),false);
  select * into v_closure from public.cash_closures
  where company_id=p_company_id and business_date=p_business_date;
  if found then
    if not v_can_recalculate or v_closure.status='CERRADO' then return v_closure; end if;
    return public.recalculate_cash_closure_totals(v_closure.id);
  end if;
  if not v_can_open then
    raise exception 'No tienes permisos para abrir caja' using errcode='42501';
  end if;
  insert into public.cash_closures(company_id,business_date,responsible_id,created_by)
  values(p_company_id,p_business_date,v_actor,v_actor)
  on conflict(company_id,business_date) do nothing;
  -- Unique company/date handles concurrent opens and lost-response retries.
  select * into strict v_closure from public.cash_closures
  where company_id=p_company_id and business_date=p_business_date;
  if v_closure.status='CERRADO' then return v_closure; end if;
  return public.recalculate_cash_closure_totals(v_closure.id);
end;
$$;

create or replace function public.open_cash_closure(p_business_date date,p_company_id uuid)
returns public.cash_closures
language plpgsql security definer set search_path = public
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null or p_company_id is null or p_business_date is null
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'cash.view'),false)
    or not (coalesce(public.has_company_permission(v_actor,p_company_id,'cash.create'),false)
            or coalesce(public.has_company_permission(v_actor,p_company_id,'cash.edit'),false)) then
    raise exception 'No tienes permisos para abrir caja' using errcode='42501';
  end if;
  return public.get_or_create_cash_closure(p_business_date,p_company_id);
end;
$$;

revoke all on function public.get_or_create_cash_closure(date,uuid) from public,anon;
grant execute on function public.get_or_create_cash_closure(date,uuid) to authenticated;
revoke all on function public.open_cash_closure(date,uuid) from public,anon;
grant execute on function public.open_cash_closure(date,uuid) to authenticated;
