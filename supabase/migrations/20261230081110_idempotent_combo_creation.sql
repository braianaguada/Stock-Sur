-- Idempotent creation only; versioned updates remain on v2.
-- A private receipt is reserved under the exact company, actor and attempt.
create table public.product_combo_create_requests (
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_id uuid not null,
  request_id uuid not null,
  fingerprint jsonb not null,
  combo_id uuid references public.product_combos(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key(company_id,actor_id,request_id)
);
alter table public.product_combo_create_requests enable row level security;
revoke all on public.product_combo_create_requests from public,anon,authenticated;

alter function public.upsert_product_combo_with_lines_v2(uuid,uuid,text,text,boolean,jsonb,timestamptz,uuid[])
  rename to _upsert_product_combo_with_lines_impl;
revoke all on function public._upsert_product_combo_with_lines_impl(uuid,uuid,text,text,boolean,jsonb,timestamptz,uuid[]) from public,anon,authenticated;

create function public.upsert_product_combo_with_lines_v2(
  p_company_id uuid,p_combo_id uuid,p_name text,p_description text,p_is_active boolean,p_lines jsonb,
  p_expected_updated_at timestamptz,p_expected_line_ids uuid[]
)
returns uuid language plpgsql security definer set search_path=public,pg_temp
as $$
begin
  if p_combo_id is null then
    raise exception 'Usá la creación identificada para guardar un combo nuevo' using errcode='22023';
  end if;
  return public._upsert_product_combo_with_lines_impl(
    p_company_id,p_combo_id,p_name,p_description,p_is_active,p_lines,p_expected_updated_at,p_expected_line_ids
  );
end;
$$;
revoke all on function public.upsert_product_combo_with_lines_v2(uuid,uuid,text,text,boolean,jsonb,timestamptz,uuid[]) from public,anon;
grant execute on function public.upsert_product_combo_with_lines_v2(uuid,uuid,text,text,boolean,jsonb,timestamptz,uuid[]) to authenticated;

-- Save and verify/retry use the same request. A cancel-if-missing request
-- does not delete a combo: it returns the existing ID when already committed,
-- otherwise reserves a tombstone so delayed requests cannot create duplicates.
create function public.create_product_combo_atomic_v3(
  p_company_id uuid,p_request_id uuid,p_name text,p_description text,p_is_active boolean,p_lines jsonb,
  p_cancel_if_missing boolean
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_fingerprint jsonb;
  v_receipt public.product_combo_create_requests%rowtype;
  v_combo_id uuid;
begin
  if v_actor is null
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.view'),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.edit'),false) then
    raise exception 'No tenés permiso para guardar combos en esta empresa' using errcode='42501';
  end if;
  if p_request_id is null or p_cancel_if_missing is null then
    raise exception 'La creación requiere un identificador de solicitud' using errcode='22023';
  end if;
  v_fingerprint := jsonb_build_object('name',btrim(p_name),'description',nullif(btrim(p_description),''),
    'is_active',p_is_active,'lines',p_lines);
  perform pg_advisory_xact_lock(hashtextextended('product_combo_create:'||p_company_id::text||':'||v_actor::text||':'||p_request_id::text,0));
  select * into v_receipt from public.product_combo_create_requests where company_id=p_company_id and actor_id=v_actor and request_id=p_request_id;
  if found then
    if v_receipt.fingerprint is distinct from v_fingerprint then
      raise exception 'El identificador de solicitud ya existe con datos diferentes' using errcode='23505';
    end if;
    if v_receipt.combo_id is null then
      return jsonb_build_object('state','CANCELLED','comboId',null);
    end if;
    return jsonb_build_object('state','CREATED','comboId',v_receipt.combo_id);
  end if;

  if not p_cancel_if_missing then
    v_combo_id := public._upsert_product_combo_with_lines_impl(p_company_id,null,p_name,p_description,p_is_active,p_lines,null,'{}'::uuid[]);
  end if;
  insert into public.product_combo_create_requests(company_id,actor_id,request_id,fingerprint,combo_id)
    values(p_company_id,v_actor,p_request_id,v_fingerprint,v_combo_id);
  return jsonb_build_object('state',case when v_combo_id is null then 'CANCELLED' else 'CREATED' end,'comboId',v_combo_id);
end;
$$;
revoke all on function public.create_product_combo_atomic_v3(uuid,uuid,text,text,boolean,jsonb,boolean) from public,anon;
grant execute on function public.create_product_combo_atomic_v3(uuid,uuid,text,text,boolean,jsonb,boolean) to authenticated;
