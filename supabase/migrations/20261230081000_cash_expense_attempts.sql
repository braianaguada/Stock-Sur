begin;

-- Immutable receipts separate the original intention from mutable expense rows
-- (e.g. later cancellation). No client access to the receipt table itself.
-- Preserve legacy insert grants for the migration-first compatibility window;
-- the new browser flow exclusively uses the atomic RPC. Cached clients should reload.
create table public.cash_expense_attempts (
  operation_id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_id uuid not null,
  expense_id uuid not null unique,
  request_payload jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.cash_expense_attempts enable row level security;
revoke all on table public.cash_expense_attempts from public, anon, authenticated;

-- A verification never creates or changes an expense, even after a closure.
-- Do not expose another actor/company's receipt.
create function public.verify_cash_expense_attempt(p_company_id uuid, p_operation_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare v_actor uuid := auth.uid(); v_result jsonb;
begin
  if v_actor is null
    or not coalesce(public.is_company_operable(p_company_id),false)
    or not coalesce(public.is_company_member(v_actor,p_company_id),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'cash.view'),false)
  then raise exception 'Sin permiso para comprobar gastos en esta empresa' using errcode='42501'; end if;
  if p_operation_id is null then raise exception 'Solicitud invalida' using errcode='22023'; end if;
  select jsonb_build_object(
    'operation_id',a.operation_id,'company_id',a.company_id,'actor_id',a.actor_id,
    'expense_id',a.expense_id,'request_payload',a.request_payload,
    'status',case when e.id is null then 'MISSING' when e.cancelled_at is not null then 'CANCELLED' else 'REGISTERED' end
  ) into v_result
  from public.cash_expense_attempts a
  left join public.cash_expenses e on e.id=a.expense_id and e.company_id=a.company_id
  where a.operation_id=p_operation_id and a.company_id=p_company_id and a.actor_id=v_actor;
  return v_result;
end $$;

create function public.register_cash_expense_atomic(
  p_company_id uuid, p_operation_id uuid, p_business_date date,
  p_expense_kind public.cash_expense_kind, p_category text, p_amount numeric,
  p_description text, p_has_receipt boolean, p_receipt_reference text, p_notes text
)
returns jsonb language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_receipt public.cash_expense_attempts%rowtype;
  v_expense_id uuid;
  v_payload jsonb;
  v_closure_status public.cash_closure_status;
begin
  if v_actor is null
    or not coalesce(public.is_company_operable(p_company_id),false)
    or not coalesce(public.is_company_member(v_actor,p_company_id),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'cash.view'),false)
    or not (coalesce(public.has_company_permission(v_actor,p_company_id,'cash.create'),false)
          or coalesce(public.has_company_permission(v_actor,p_company_id,'cash.edit'),false))
  then raise exception 'Sin permiso para registrar gastos en esta empresa' using errcode='42501'; end if;

  if p_operation_id is null or p_business_date is null or not isfinite(p_business_date)
    or p_expense_kind is null or p_category is null
    or p_category not in ('COMIDA','INSUMOS','ENVIO','LIMPIEZA','MOVILIDAD','OTROS')
    or p_amount is null or p_amount <= 0 or p_amount > 999999999999.99 or p_amount <> round(p_amount,2)
    or nullif(btrim(p_description),'') is null or p_has_receipt is null
  then raise exception 'Datos del gasto invalidos; revisa fecha, categoria, descripcion e importe' using errcode='22023'; end if;
  v_payload := jsonb_build_object(
    'business_date',p_business_date,'expense_kind',p_expense_kind,'category',p_category,
    'amount_total',p_amount,'description',btrim(p_description),'has_receipt',p_has_receipt,
    'receipt_reference',case when p_has_receipt then nullif(btrim(p_receipt_reference),'') else null end,
    'notes',nullif(btrim(p_notes),'')
  );

  -- Serialize a single UUID, then lock the same closure row used by
  -- close_cash_closure. The retry check runs first so a committed request
  -- can be acknowledged even if its day was closed in the meantime.
  perform pg_advisory_xact_lock(hashtextextended(p_operation_id::text,0));
  select * into v_receipt from public.cash_expense_attempts where operation_id=p_operation_id;
  if found then
    if v_receipt.company_id is distinct from p_company_id or v_receipt.actor_id is distinct from v_actor
      or v_receipt.request_payload is distinct from v_payload
    then raise exception 'Identificador de gasto incompatible; requiere revision' using errcode='23505'; end if;
    return public.verify_cash_expense_attempt(p_company_id,p_operation_id);
  end if;

  select status into v_closure_status from public.cash_closures
    where company_id=p_company_id and business_date=p_business_date for update;
  if not found or v_closure_status <> 'ABIERTO'
  then raise exception 'La caja de esta fecha no esta abierta' using errcode='22023'; end if;

  insert into public.cash_expenses(company_id,business_date,spent_at,expense_kind,category,amount_total,
    description,has_receipt,receipt_reference,notes,created_by)
  values(p_company_id,p_business_date,now(),p_expense_kind,p_category,p_amount,
    v_payload->>'description',p_has_receipt,v_payload->>'receipt_reference',v_payload->>'notes',v_actor)
  returning id into v_expense_id;
  insert into public.cash_expense_attempts(operation_id,company_id,actor_id,expense_id,request_payload)
    values(p_operation_id,p_company_id,v_actor,v_expense_id,v_payload);
  return public.verify_cash_expense_attempt(p_company_id,p_operation_id);
end $$;

revoke all on function public.verify_cash_expense_attempt(uuid,uuid) from public,anon,authenticated;
grant execute on function public.verify_cash_expense_attempt(uuid,uuid) to authenticated;
revoke all on function public.register_cash_expense_atomic(uuid,uuid,date,public.cash_expense_kind,text,numeric,text,boolean,text,text) from public,anon,authenticated;
grant execute on function public.register_cash_expense_atomic(uuid,uuid,date,public.cash_expense_kind,text,numeric,text,boolean,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
