
-- Complete company-scoped read snapshots and optimistic settlement edits.
-- No data backfill; historical rows retain their original identifiers.
create or replace function public.list_settlement_history_v2(p_company_id uuid, p_offset integer, p_limit integer)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.can_operate_settlement_company(auth.uid(),p_company_id,'settlements.view') then
    raise exception 'No tienes permisos para consultar rendiciones';
  end if;
  if p_offset is null or p_offset < 0 or p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'Paginacion invalida';
  end if;
  return (
    with page as (
      select * from public.settlements s
      where s.company_id=p_company_id
      order by s.settlement_date desc, s.created_at desc, s.id desc
      limit p_limit offset p_offset
    ), summarized as (
      select p.*, jsonb_build_object(
        'income_cash_total',i.cash,'income_other_total',i.other,'income_total',i.cash+i.other,
        'expense_cash_total',e.cash,'expense_other_total',e.other,'expense_total',e.cash+e.other,
        'settlement_total',i.cash+i.other-e.cash-e.other
      ) as totals
      from page p
      cross join lateral (select coalesce(sum(cash_amount),0) cash, coalesce(sum(other_amount),0) other
        from public.settlement_income_lines l where l.company_id=p_company_id and l.settlement_id=p.id) i
      cross join lateral (select coalesce(sum(cash_amount),0) cash, coalesce(sum(other_amount),0) other
        from public.settlement_expense_lines l where l.company_id=p_company_id and l.settlement_id=p.id) e
    )
    select jsonb_build_object(
      'rows',coalesce((select jsonb_agg(to_jsonb(s) order by s.settlement_date desc,s.created_at desc,s.id desc) from summarized s),'[]'::jsonb),
      'total',(select count(*) from public.settlements s where s.company_id=p_company_id)
    )
  );
end; $$;

create or replace function public.get_settlement_snapshot_v2(p_company_id uuid,p_settlement_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare v_snapshot jsonb;
begin
  if auth.uid() is null or not public.can_operate_settlement_company(auth.uid(),p_company_id,'settlements.view') then
    raise exception 'No tienes permisos para consultar rendiciones';
  end if;
  -- A single statement/visibility snapshot, not independently truncated child queries.
  select jsonb_build_object('settlement',to_jsonb(s),
    'incomeLines',coalesce((select jsonb_agg(to_jsonb(l) order by l.display_order,l.created_at,l.id)
      from public.settlement_income_lines l where l.company_id=p_company_id and l.settlement_id=s.id),'[]'::jsonb),
    'expenseLines',coalesce((select jsonb_agg(to_jsonb(l) order by l.display_order,l.created_at,l.id)
      from public.settlement_expense_lines l where l.company_id=p_company_id and l.settlement_id=s.id),'[]'::jsonb)
  ) into v_snapshot
  from public.settlements s where s.company_id=p_company_id and s.id=p_settlement_id;
  if v_snapshot is null then raise exception 'Rendicion no encontrada'; end if;
  return v_snapshot || jsonb_build_object('revision',md5(v_snapshot::text));
end; $$;

-- Serialize all line changes with their header, including older direct table clients.
create or replace function public.lock_settlement_line_parent()
returns trigger language plpgsql set search_path=public as $$
begin
  perform 1 from public.settlements
    where id=case when tg_op='DELETE' then old.settlement_id else new.settlement_id end
    for update;
  if tg_op='DELETE' then return old; end if;
  if new.cash_amount::text in ('NaN','Infinity','-Infinity') or new.other_amount::text in ('NaN','Infinity','-Infinity') then
    raise exception 'Importe invalido';
  end if;
  return new;
end; $$;
drop trigger if exists lock_settlement_income_parent on public.settlement_income_lines;
create trigger lock_settlement_income_parent before insert or update or delete
  on public.settlement_income_lines for each row execute function public.lock_settlement_line_parent();
drop trigger if exists lock_settlement_expense_parent on public.settlement_expense_lines;
create trigger lock_settlement_expense_parent before insert or update or delete
  on public.settlement_expense_lines for each row execute function public.lock_settlement_line_parent();

create or replace function public.save_settlement_draft_v2(
  p_company_id uuid,p_settlement_id uuid,p_revision text,p_header jsonb,
  p_income_lines jsonb,p_expense_lines jsonb,p_deleted_income_ids uuid[],p_deleted_expense_ids uuid[]
)
returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  v_actor uuid:=auth.uid();
  v_snapshot jsonb;
  v_status public.settlement_status;
  v_line jsonb;
  v_id uuid;
  v_seen uuid[];
  v_expected uuid[];
begin
  if v_actor is null or not public.can_operate_settlement_company(v_actor,p_company_id,'settlements.view')
      or not public.can_operate_settlement_company(v_actor,p_company_id,'settlements.edit') then
    raise exception 'No tienes permisos para editar rendiciones';
  end if;
  select status into v_status from public.settlements
    where company_id=p_company_id and id=p_settlement_id for update;
  if not found then raise exception 'Rendicion no encontrada'; end if;
  if v_status<>'DRAFT' then raise exception 'Solo los borradores se pueden modificar'; end if;
  v_snapshot:=public.get_settlement_snapshot_v2(p_company_id,p_settlement_id);
  if p_revision is null or p_revision<>v_snapshot->>'revision' then
    raise exception 'La rendicion cambio desde la ultima lectura. Revisa los cambios antes de guardar.';
  end if;
  if jsonb_typeof(p_header) is distinct from 'object'
    or jsonb_typeof(p_income_lines) is distinct from 'array'
    or jsonb_typeof(p_expense_lines) is distinct from 'array'
    or p_deleted_income_ids is null or p_deleted_expense_ids is null then
    raise exception 'Se requiere el detalle completo de la rendicion';
  end if;
  if nullif(trim(p_header->>'prepared_by_name'),'') is null
    or nullif(p_header->>'settlement_date','') is null then
    raise exception 'La fecha y el responsable son obligatorios';
  end if;
  -- Reject absent/malformed amounts, precision loss, negative values, and overflow before any mutation.
  for v_line in select value from jsonb_array_elements(p_income_lines||p_expense_lines)
  loop
    if jsonb_typeof(v_line) is distinct from 'object'
      or jsonb_typeof(v_line->'cash_amount') is distinct from 'number'
      or jsonb_typeof(v_line->'other_amount') is distinct from 'number'
      or (v_line->>'cash_amount')::numeric not between 0 and 999999999999.99
      or (v_line->>'other_amount')::numeric not between 0 and 999999999999.99
      or round((v_line->>'cash_amount')::numeric,2)<>(v_line->>'cash_amount')::numeric
      or round((v_line->>'other_amount')::numeric,2)<>(v_line->>'other_amount')::numeric then
      raise exception 'Importe invalido: usa valores no negativos de hasta dos decimales';
    end if;
  end loop;
  -- Every existing ID must be kept or explicitly deleted; missing rows cannot be mistaken for deletions.
  v_seen:=p_deleted_income_ids||array(
    select (value->>'id')::uuid from jsonb_array_elements(p_income_lines) where value->>'id' is not null
  );
  select coalesce(array_agg(id order by id),'{}'::uuid[]) into v_expected
    from public.settlement_income_lines where company_id=p_company_id and settlement_id=p_settlement_id;
  if array(select id from unnest(v_seen) id order by id) is distinct from v_expected then
    raise exception 'La lista de ingresos no esta completa o tiene identificadores duplicados';
  end if;
  v_seen:=p_deleted_expense_ids||array(
    select (value->>'id')::uuid from jsonb_array_elements(p_expense_lines) where value->>'id' is not null
  );
  select coalesce(array_agg(id order by id),'{}'::uuid[]) into v_expected
    from public.settlement_expense_lines where company_id=p_company_id and settlement_id=p_settlement_id;
  if array(select id from unnest(v_seen) id order by id) is distinct from v_expected then
    raise exception 'La lista de egresos no esta completa o tiene identificadores duplicados';
  end if;

  update public.settlements set settlement_date=(p_header->>'settlement_date')::date,
    period_from=nullif(p_header->>'period_from','')::date,period_to=nullif(p_header->>'period_to','')::date,
    prepared_by_name=trim(p_header->>'prepared_by_name'),notes=nullif(trim(p_header->>'notes'),'')
  where company_id=p_company_id and id=p_settlement_id;

  delete from public.settlement_income_lines where company_id=p_company_id
    and settlement_id=p_settlement_id and id=any(p_deleted_income_ids);
  delete from public.settlement_expense_lines where company_id=p_company_id
    and settlement_id=p_settlement_id and id=any(p_deleted_expense_ids);

  for v_line in select value from jsonb_array_elements(p_income_lines)
  loop
    v_id:=(v_line->>'id')::uuid;
    if v_id is null then
      insert into public.settlement_income_lines(company_id,settlement_id,line_date,work_order,receipt,quote,customer_name,concept,cash_amount,other_amount,income_type,display_order,created_by)
      values(p_company_id,p_settlement_id,(v_line->>'line_date')::date,v_line->>'work_order',v_line->>'receipt',v_line->>'quote',v_line->>'customer_name',
        v_line->>'concept',(v_line->>'cash_amount')::numeric,(v_line->>'other_amount')::numeric,v_line->>'income_type',(v_line->>'display_order')::integer,v_actor);
    else
      update public.settlement_income_lines set line_date=(v_line->>'line_date')::date,
        work_order=v_line->>'work_order',receipt=v_line->>'receipt',quote=v_line->>'quote',customer_name=v_line->>'customer_name',
        concept=v_line->>'concept',cash_amount=(v_line->>'cash_amount')::numeric,other_amount=(v_line->>'other_amount')::numeric,
        income_type=v_line->>'income_type',display_order=(v_line->>'display_order')::integer
      where company_id=p_company_id and settlement_id=p_settlement_id and id=v_id;
    end if;
  end loop;
  for v_line in select value from jsonb_array_elements(p_expense_lines)
  loop
    v_id:=(v_line->>'id')::uuid;
    if v_id is null then
      insert into public.settlement_expense_lines(company_id,settlement_id,line_date,receipt,supplier_name,detail,purchase_order,cash_amount,other_amount,display_order,created_by)
      values(p_company_id,p_settlement_id,(v_line->>'line_date')::date,v_line->>'receipt',v_line->>'supplier_name',v_line->>'detail',v_line->>'purchase_order',
        (v_line->>'cash_amount')::numeric,(v_line->>'other_amount')::numeric,(v_line->>'display_order')::integer,v_actor);
    else
      update public.settlement_expense_lines set line_date=(v_line->>'line_date')::date,
       receipt=v_line->>'receipt',supplier_name=v_line->>'supplier_name',detail=v_line->>'detail',purchase_order=v_line->>'purchase_order',
       cash_amount=(v_line->>'cash_amount')::numeric,other_amount=(v_line->>'other_amount')::numeric,display_order=(v_line->>'display_order')::integer
      where company_id=p_company_id and settlement_id=p_settlement_id and id=v_id;
    end if;
  end loop;
  return public.get_settlement_snapshot_v2(p_company_id,p_settlement_id);
end; $$;

-- A cached legacy browser cannot safely replace a whole settlement with an incomplete list.
revoke execute on function public.save_settlement_draft(uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.list_settlement_history_v2(uuid,integer,integer) from public,anon;
revoke all on function public.get_settlement_snapshot_v2(uuid,uuid) from public,anon;
revoke all on function public.save_settlement_draft_v2(uuid,uuid,text,jsonb,jsonb,jsonb,uuid[],uuid[]) from public,anon;
grant execute on function public.list_settlement_history_v2(uuid,integer,integer) to authenticated;
grant execute on function public.get_settlement_snapshot_v2(uuid,uuid) to authenticated;
grant execute on function public.save_settlement_draft_v2(uuid,uuid,text,jsonb,jsonb,jsonb,uuid[],uuid[]) to authenticated;
notify pgrst,'reload schema';

create or replace function public.transition_settlement_v2(
  p_company_id uuid,p_settlement_id uuid,p_revision text,p_action text,p_received_by_name text
)
returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_snapshot jsonb;
begin
  if auth.uid() is null or not public.can_operate_settlement_company(auth.uid(),p_company_id,'settlements.view') then
    raise exception 'No tienes permisos para consultar rendiciones';
  end if;
  perform 1 from public.settlements where company_id=p_company_id and id=p_settlement_id for update;
  if not found then raise exception 'Rendicion no encontrada'; end if;
  v_snapshot:=public.get_settlement_snapshot_v2(p_company_id,p_settlement_id);
  if p_revision is null or p_revision<>v_snapshot->>'revision' then
    raise exception 'La rendicion cambio desde la ultima lectura. Revisa el detalle antes de confirmar.';
  end if;
  case p_action
    when 'submit' then perform public.submit_settlement(p_settlement_id);
    when 'receive' then perform public.receive_settlement(p_settlement_id,p_received_by_name);
    when 'cancel' then perform public.cancel_settlement(p_settlement_id);
    else raise exception 'Accion invalida';
  end case;
  return public.get_settlement_snapshot_v2(p_company_id,p_settlement_id);
end; $$;
revoke all on function public.transition_settlement_v2(uuid,uuid,text,text,text) from public,anon;
grant execute on function public.transition_settlement_v2(uuid,uuid,text,text,text) to authenticated;
notify pgrst,'reload schema';
