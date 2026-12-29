-- Supplement: standard A/NC A for verified RI only. Empty release table and server flag off by default.
begin;
create table public.arca_homo_standard_a_release(
  company_id uuid primary key references public.companies(id) on delete restrict,
  issuer_tax_id text not null check(issuer_tax_id ~ '^[0-9]{11}$'),
  confirmed_by uuid not null references auth.users(id),
  confirmed_at timestamptz not null default now(),
  expires_at timestamptz not null check(expires_at>confirmed_at),
  evidence_reference text not null check(length(trim(evidence_reference)) between 1 and 200)
);
alter table public.arca_homo_standard_a_release enable row level security;
revoke all on public.arca_homo_standard_a_release from public,anon,authenticated;
grant select,insert,update,delete on public.arca_homo_standard_a_release to service_role;
alter table public.billing_documents drop constraint if exists billing_documents_invoice_type_check;
alter table public.billing_documents add constraint billing_documents_invoice_type_check check(invoice_type in ('FACTURA_B','NOTA_CREDITO_B','FACTURA_A','NOTA_CREDITO_A'));
alter table public.billing_documents drop constraint if exists billing_documents_invoice_a_draft_only_check;
alter table public.billing_documents add constraint billing_documents_invoice_a_legacy_draft_only_check check(
  (invoice_type<>'FACTURA_A' or provider='ARCA_DIRECT' or
    (document_kind='INVOICE' and fiscal_status in ('DRAFT','BLOCKED','CANCELLED_INTERNAL') and cae is null and cae_expires_at is null and voucher_number is null
      and voucher_full_number is null and voucher_date is null and authorized_at is null and authorized_by is null))
  and (invoice_type<>'NOTA_CREDITO_A' or (provider='ARCA_DIRECT' and environment='dev' and document_kind='CREDIT_NOTE'))
);
create unique index billing_documents_unique_active_total_credit_note_a_idx on public.billing_documents(company_id,related_billing_document_id)
where document_kind='CREDIT_NOTE' and invoice_type='NOTA_CREDITO_A' and fiscal_status<>'CANCELLED_INTERNAL';
alter table public.arca_homologation_attempts drop constraint if exists arca_homologation_attempts_invoice_type_check;
alter table public.arca_homologation_attempts add constraint arca_homologation_attempts_invoice_type_check check(invoice_type in (1,3,6,8));
alter table public.arca_homo_preflight add column standard_a_checked_at timestamptz;

-- Return current official profile for exact saved customer CUIT only; old SDK or stale data NEVER qualifies.
create function public.arca_homo_current_ri_profile(p_company uuid,p_customer uuid)
returns public.customer_fiscal_profiles language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.customer_fiscal_profiles%rowtype;
begin
  select f.* into p from public.customer_fiscal_profiles f join public.customers c on c.id=f.customer_id and c.company_id=f.company_id
  where f.company_id=p_company and f.customer_id=p_customer and not c.is_occasional
    and regexp_replace(coalesce(c.cuit,''),'[^0-9]','','g')=f.tax_id and f.taxpayer_status='ACTIVO'
    and f.validation_status='VALIDATED_AUTO' and f.validation_source='ARCA_DIRECT_HOMO_WSCI'
    and f.legal_name_source='OFFICIAL' and f.tax_condition_source='OFFICIAL_DERIVED'
    and f.tax_condition='RESPONSABLE_INSCRIPTO' and f.validation_snapshot->>'lookupEnvironment'='dev'
    and f.validation_snapshot->>'ivaCode'='30' and f.validation_snapshot->>'ivaState'='AC'
    and f.validated_at>=now()-interval '24 hours' and nullif(trim(f.legal_name),'') is not null and nullif(trim(f.fiscal_address),'') is not null;
  if not found then raise exception 'Receptor RI no verificado en padrón de homologación vigente'; end if;
  return p;
end;$$;
revoke all on function public.arca_homo_current_ri_profile(uuid,uuid) from public,anon,authenticated;
grant execute on function public.arca_homo_current_ri_profile(uuid,uuid) to service_role;

create or replace function public.arca_homo_reserve(p_actor uuid,p_document uuid,p_point integer,p_number integer)
returns public.arca_homologation_attempts
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d public.billing_documents%rowtype;
  a public.arca_homologation_attempts%rowtype;
  r public.billing_documents%rowtype;
  profile public.customer_fiscal_profiles%rowtype;
  is_a boolean;
  customer_id uuid;
  vat jsonb;
  related jsonb;
  typ integer;
  date_text text;
  line_count integer;
  sum_net numeric;
  sum_tax numeric;
  sum_total numeric;
begin
  select * into d from public.billing_documents where id=p_document for update;
  if not found or public.is_company_member(p_actor,d.company_id) is not true
    or public.has_company_permission(p_actor,d.company_id,case when d.document_kind='CREDIT_NOTE' then 'billing.credit_note' else 'billing.authorize' end) is not true
    or not exists(select 1 from public.companies where id=d.company_id and status='ACTIVE') then
    raise exception 'Sin autorización fiscal' using errcode='42501';
  end if;
  is_a:=d.invoice_type in ('FACTURA_A','NOTA_CREDITO_A');
  if d.provider <> 'ARCA_DIRECT' or d.environment <> 'dev' or d.fiscal_status not in ('DRAFT','READY_TO_AUTHORIZE','REJECTED')
      or d.voucher_number is not null or d.cae is not null or coalesce(d.issuer_tax_id,'') !~ '^[0-9]{11}$'
      or d.currency <> 'ARS' or (not is_a and d.receiver_tax_condition <> 'CONSUMIDOR_FINAL') or (is_a and (d.receiver_tax_condition <> 'RESPONSABLE_INSCRIPTO' or d.receiver_doc_type <> '80'))
      or d.receiver_doc_type not in ('99','96','80') or d.total <= 0 or d.total <> d.subtotal+d.tax_total
      or (d.receiver_doc_type='99' and (coalesce(d.receiver_doc_number,'0')<>'0' or d.total>=10000000))
      or (d.receiver_doc_type<>'99' and coalesce(d.receiver_doc_number,'') !~ '^[0-9]{1,11}$')
      or p_point is null or p_point not between 1 and 99999 or p_number is null or p_number not between 1 and 99999999
      or d.point_of_sale is not null and d.point_of_sale <> p_point then
    raise exception 'Comprobante no habilitado para ARCA homologación';
  end if;
  if not exists(select 1 from public.billing_settings s join public.billing_points_of_sale p on p.billing_settings_id=s.id and p.company_id=s.company_id
    where s.company_id=d.company_id and s.provider='ARCA_DIRECT' and s.environment='dev' and s.is_enabled
      and s.issuer_tax_id=d.issuer_tax_id and p.point_of_sale=p_point and p.is_enabled) then
    raise exception 'Configuración/PDV de homologación no habilitado';
  end if;
  if is_a and not exists(select 1 from public.arca_homo_standard_a_release release_row where release_row.company_id=d.company_id and release_row.issuer_tax_id=d.issuer_tax_id and release_row.expires_at>now()) then raise exception 'Factura A estándar no habilitada por responsable'; end if;
  if d.invoice_type in ('FACTURA_B','FACTURA_A') and d.document_kind='INVOICE' then
    typ:=case when is_a then 1 else 6 end;
    if d.source_type <> 'CASH_SALE_FROM_REMITO' or not exists(
      select 1 from public.cash_sales cs join public.documents rem on rem.id=cs.document_id and rem.company_id=cs.company_id
      where cs.id=d.source_id and cs.company_id=d.company_id and cs.status<>'ANULADA' and cs.receipt_kind='REMITO'
        and rem.id=d.source_remito_id and rem.doc_type='REMITO' and rem.status='EMITIDO' and ((not is_a and rem.customer_id is null) or (is_a and rem.customer_id is not null)) and rem.customer_kind<>'INTERNO'
        and nullif(trim(coalesce(rem.external_invoice_number,'')),'') is null
        and cs.amount_total=d.total and rem.total=d.total and rem.subtotal=d.subtotal and rem.tax_total=d.tax_total)
      then raise exception 'La venta o el remito ya no coincide con el borrador fiscal'; end if;
    if is_a then select rem.customer_id into customer_id from public.documents rem where rem.id=d.source_remito_id and rem.company_id=d.company_id; end if;
  elsif d.invoice_type in ('NOTA_CREDITO_B','NOTA_CREDITO_A') and d.document_kind='CREDIT_NOTE' then
    typ:=case when is_a then 3 else 8 end;
    select * into r from public.billing_documents where id=d.related_billing_document_id and company_id=d.company_id;
    if not found or r.provider<>'ARCA_DIRECT' or r.environment<>'dev' or r.document_kind<>'INVOICE' or r.invoice_type IS DISTINCT FROM (case when is_a then 'FACTURA_A' else 'FACTURA_B' end)
      or r.fiscal_status<>'AUTHORIZED' or r.cae is null or r.voucher_number is null or r.point_of_sale is null or r.voucher_date is null
      or r.issuer_tax_id is distinct from d.issuer_tax_id or r.total<>d.total or r.subtotal<>d.subtotal or r.tax_total<>d.tax_total
      or r.receiver_doc_type<>d.receiver_doc_type or r.receiver_doc_number is distinct from d.receiver_doc_number
    then raise exception 'La NC total exige una factura ARCA de homologación verificable'; end if;
    if is_a then customer_id:=(r.receiver_fiscal_snapshot->>'customer_id')::uuid; end if;
    related:=jsonb_build_object('pointOfSale',r.point_of_sale,'number',r.voucher_number,'issuerTaxId',r.issuer_tax_id,'date',to_char(r.voucher_date,'YYYYMMDD'));
  else raise exception 'Tipo no soportado en homologación'; end if;
  if is_a then
    profile:=public.arca_homo_current_ri_profile(d.company_id,customer_id);
    if d.receiver_doc_number is distinct from profile.tax_id or d.receiver_name is distinct from profile.legal_name
      or d.receiver_fiscal_snapshot->>'customer_id' is distinct from customer_id::text
      or d.receiver_fiscal_snapshot->>'fiscal_address' is distinct from profile.fiscal_address
      then raise exception 'El receptor fiscal cambió; revisar borrador antes de emitir'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(d.issuer_tax_id||':'||p_point||':'||typ,0));
  if exists(select 1 from public.arca_homologation_attempts x where x.issuer_tax_id=d.issuer_tax_id and x.point_of_sale=p_point and x.invoice_type=typ and x.state='AUTHORIZED' and x.voucher_number>=p_number) then
    raise exception 'Numeración desactualizada; consultar ARCA nuevamente';
  end if;
  if exists(select 1 from public.billing_document_lines l where l.billing_document_id=d.id
      and (l.vat_rate not in (10.5,21,27) or l.net_amount<0 or l.vat_amount<0 or l.total<>l.net_amount+l.vat_amount)) then
    raise exception 'Alícuota o importes de línea no admitidos';
  end if;
  select count(*),sum(net_amount),sum(vat_amount),sum(total) into line_count,sum_net,sum_tax,sum_total from public.billing_document_lines where billing_document_id=d.id;
  if line_count=0 or sum_net<>d.subtotal or sum_tax<>d.tax_total or sum_total<>d.total then raise exception 'Totales de líneas no coinciden'; end if;
  select jsonb_agg(jsonb_build_object('id',case rate when 10.5 then 4 when 21 then 5 else 6 end,
    'baseCents',round(net*100)::bigint,'taxCents',round(tax*100)::bigint) order by rate) into vat
  from (select vat_rate rate,sum(net_amount) net,sum(vat_amount) tax from public.billing_document_lines where billing_document_id=d.id group by vat_rate) x;
  if exists(select 1 from (select vat_rate rate,sum(net_amount) net,sum(vat_amount) tax from public.billing_document_lines where billing_document_id=d.id group by vat_rate) x
    where abs(round(net*rate/100,2)-tax)>0.01) then raise exception 'IVA no coincide con la alícuota'; end if;
  date_text:=to_char(now() at time zone 'America/Argentina/Buenos_Aires','YYYYMMDD');
  insert into public.arca_homologation_attempts(billing_document_id,company_id,issuer_tax_id,point_of_sale,invoice_type,voucher_number,snapshot,state,created_by)
  values(d.id,d.company_id,d.issuer_tax_id,p_point,typ,p_number,
    jsonb_strip_nulls(jsonb_build_object('pointOfSale',p_point,'invoiceType',typ,'number',p_number,'date',date_text,
    'receiverDocType',d.receiver_doc_type::integer,'receiverDocNumber',coalesce(d.receiver_doc_number,'0'),'receiverVatCondition',case when is_a then 1 else 5 end,
    'netCents',round(d.subtotal*100)::bigint,'vatCents',round(d.tax_total*100)::bigint,'totalCents',round(d.total*100)::bigint,'vat',vat,'related',related)),
    'RESERVED',p_actor) returning * into a;
  update public.billing_documents set fiscal_status='AUTHORIZING',point_of_sale=p_point,error_message='Reserva creada; todavía no enviada a ARCA.' where id=d.id;
  insert into public.billing_events(company_id,billing_document_id,event_type,payload,created_by)
    values(d.company_id,d.id,'ARCA_RESERVED',jsonb_build_object('attempt_id',a.id,'number',p_number,'environment','dev'),p_actor);
  return a;
end;$$;
create or replace function public.arca_homo_claim(p_attempt uuid,p_actor uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare claimed public.arca_homologation_attempts%rowtype;
begin
  update public.arca_homologation_attempts a set state='IN_FLIGHT',updated_at=now()
  where a.id=p_attempt and a.state='RESERVED'
    and public.is_company_member(p_actor,a.company_id)
    and public.has_company_permission(p_actor,a.company_id,case when a.invoice_type in (3,8) then 'billing.credit_note' else 'billing.authorize' end)
    and (a.invoice_type in (6,8) or exists(select 1 from public.arca_homo_standard_a_release k where k.company_id=a.company_id and k.issuer_tax_id=a.issuer_tax_id and k.expires_at>now()))
    and (a.invoice_type in (6,8) or exists (
      select 1 from public.billing_documents doc
      join public.customer_fiscal_profiles f on f.company_id=doc.company_id and f.customer_id::text=doc.receiver_fiscal_snapshot->>'customer_id'
      join public.customers c on c.id=f.customer_id and c.company_id=f.company_id
      where doc.id=a.billing_document_id and doc.company_id=a.company_id and not c.is_occasional
        and regexp_replace(coalesce(c.cuit,''),'[^0-9]','','g')=f.tax_id
        and f.tax_id=doc.receiver_doc_number and f.legal_name=doc.receiver_name
        and f.fiscal_address=doc.receiver_fiscal_snapshot->>'fiscal_address'
        and f.validation_source='ARCA_DIRECT_HOMO_WSCI' and f.validation_status='VALIDATED_AUTO'
        and f.tax_condition='RESPONSABLE_INSCRIPTO' and f.taxpayer_status='ACTIVO'
        and f.legal_name_source='OFFICIAL' and f.tax_condition_source='OFFICIAL_DERIVED' and f.validation_snapshot->>'lookupEnvironment'='dev'
        and f.validation_snapshot->>'ivaCode'='30' and f.validation_snapshot->>'ivaState'='AC'
        and f.validated_at>=now()-interval '24 hours'
    ))
    and exists(select 1 from public.companies where id=a.company_id and status='ACTIVE')
    and exists(select 1 from public.billing_settings s join public.billing_points_of_sale p on p.billing_settings_id=s.id and p.company_id=s.company_id
      where s.company_id=a.company_id and s.issuer_tax_id=a.issuer_tax_id and s.provider='ARCA_DIRECT' and s.environment='dev' and s.is_enabled
        and p.point_of_sale=a.point_of_sale and p.is_enabled)
  returning * into claimed;
  if not found then return false; end if;
  update public.billing_documents set error_message='Solicitud en curso; resultado pendiente de confirmación.' where id=claimed.billing_document_id;
  return true;
end;$$;
create or replace function public.arca_homo_reclaim(p_attempt uuid,p_actor uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare claimed public.arca_homologation_attempts%rowtype;
begin
  update public.arca_homologation_attempts a set state='IN_FLIGHT',updated_at=now()
  where a.id=p_attempt and (a.state='UNCERTAIN' or (a.state='IN_FLIGHT' and a.updated_at<now()-interval '60 seconds'))
    and public.is_company_member(p_actor,a.company_id)
    and public.has_company_permission(p_actor,a.company_id,case when a.invoice_type in (3,8) then 'billing.credit_note' else 'billing.authorize' end)
    and (a.invoice_type in (6,8) or exists(select 1 from public.arca_homo_standard_a_release k where k.company_id=a.company_id and k.issuer_tax_id=a.issuer_tax_id and k.expires_at>now()))
    and (a.invoice_type in (6,8) or exists (
      select 1 from public.billing_documents doc
      join public.customer_fiscal_profiles f on f.company_id=doc.company_id and f.customer_id::text=doc.receiver_fiscal_snapshot->>'customer_id'
      join public.customers c on c.id=f.customer_id and c.company_id=f.company_id
      where doc.id=a.billing_document_id and doc.company_id=a.company_id and not c.is_occasional
        and regexp_replace(coalesce(c.cuit,''),'[^0-9]','','g')=f.tax_id
        and f.tax_id=doc.receiver_doc_number and f.legal_name=doc.receiver_name
        and f.fiscal_address=doc.receiver_fiscal_snapshot->>'fiscal_address'
        and f.validation_source='ARCA_DIRECT_HOMO_WSCI' and f.validation_status='VALIDATED_AUTO'
        and f.tax_condition='RESPONSABLE_INSCRIPTO' and f.taxpayer_status='ACTIVO'
        and f.legal_name_source='OFFICIAL' and f.tax_condition_source='OFFICIAL_DERIVED' and f.validation_snapshot->>'lookupEnvironment'='dev'
        and f.validation_snapshot->>'ivaCode'='30' and f.validation_snapshot->>'ivaState'='AC'
        and f.validated_at>=now()-interval '24 hours'
    ))
    and exists(select 1 from public.companies where id=a.company_id and status='ACTIVE')
    and exists(select 1 from public.billing_settings s join public.billing_points_of_sale p on p.billing_settings_id=s.id and p.company_id=s.company_id
      where s.company_id=a.company_id and s.issuer_tax_id=a.issuer_tax_id and s.provider='ARCA_DIRECT' and s.environment='dev' and s.is_enabled
        and p.point_of_sale=a.point_of_sale and p.is_enabled)
  returning * into claimed;
  if not found then return false; end if;
  update public.billing_documents set error_message='Reintento del mismo número; resultado pendiente de confirmación.' where id=claimed.billing_document_id;
  insert into public.billing_events(company_id,billing_document_id,event_type,payload,created_by)
    values(claimed.company_id,claimed.billing_document_id,'ARCA_RETRY_RESERVED',jsonb_build_object('attempt_id',claimed.id,'number',claimed.voucher_number),p_actor);
  return true;
end;$$;
create or replace function public.arca_homo_uncertain(p_attempt uuid,p_actor uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.arca_homologation_attempts%rowtype;
begin
  update public.arca_homologation_attempts x set state='UNCERTAIN',updated_at=now() where x.id=p_attempt and x.state='IN_FLIGHT'
    and public.is_company_member(p_actor,x.company_id)
    and public.has_company_permission(p_actor,x.company_id,case when x.invoice_type in (3,8) then 'billing.credit_note' else 'billing.authorize' end)
  returning * into a;
  if found then
    update public.billing_documents set error_message='Resultado sin confirmar. Consultar ARCA; no emitir de nuevo.' where id=a.billing_document_id and fiscal_status='AUTHORIZING';
    insert into public.billing_events(company_id,billing_document_id,event_type,payload,created_by)
      values(a.company_id,a.billing_document_id,'ARCA_UNCERTAIN',jsonb_build_object('attempt_id',a.id),p_actor);
  end if;
end;$$;
create or replace function public.arca_homo_finish(p_attempt uuid,p_actor uuid,p_result text,p_cae text,p_expiry date,p_codes jsonb)
returns public.billing_documents language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.arca_homologation_attempts%rowtype; d public.billing_documents%rowtype;
begin
  select * into a from public.arca_homologation_attempts where id=p_attempt for update;
  if not found or public.is_company_member(p_actor,a.company_id) is not true
    or public.has_company_permission(p_actor,a.company_id,case when a.invoice_type in (3,8) then 'billing.credit_note' else 'billing.authorize' end) is not true
    then raise exception 'Sin autorización fiscal' using errcode='42501'; end if;
  select * into d from public.billing_documents where id=a.billing_document_id and company_id=a.company_id for update;
  if a.state='AUTHORIZED' and p_result='AUTHORIZED' and d.cae=p_cae and d.voucher_number=a.voucher_number then return d; end if;
  if not found or a.state not in ('IN_FLIGHT','UNCERTAIN') or d.fiscal_status<>'AUTHORIZING' or d.cae is not null or d.voucher_number is not null
    or d.provider<>'ARCA_DIRECT' or d.environment<>'dev' or jsonb_typeof(p_codes) is distinct from 'array' then raise exception 'Estado fiscal no finalizable'; end if;
  if p_result='AUTHORIZED' and p_cae ~ '^[0-9]{14}$' and p_cae<>'00000000000000' and p_expiry is not null then
    update public.billing_documents set fiscal_status='AUTHORIZED',voucher_number=a.voucher_number,
      voucher_full_number=lpad(a.point_of_sale::text,5,'0')||'-'||lpad(a.voucher_number::text,8,'0'),
      voucher_date=to_date(a.snapshot->>'date','YYYYMMDD'),cae=p_cae,cae_expires_at=p_expiry,authorized_by=p_actor,authorized_at=now(),
      provider_request=a.snapshot,provider_observations=p_codes,error_message=null where id=d.id returning * into d;
    update public.arca_homologation_attempts set state='AUTHORIZED',updated_at=now() where id=a.id;
  elsif p_result='REJECTED' and a.state='IN_FLIGHT' and p_cae is null and p_expiry is null then
    update public.billing_documents set fiscal_status='REJECTED',provider_request=a.snapshot,provider_errors=p_codes,error_message='Comprobante rechazado por ARCA.' where id=d.id returning * into d;
    update public.arca_homologation_attempts set state='REJECTED',updated_at=now() where id=a.id;
  else raise exception 'Resultado no verificable; conservar reserva'; end if;
  insert into public.billing_events(company_id,billing_document_id,event_type,payload,created_by)
    values(d.company_id,d.id,'ARCA_'||p_result,jsonb_build_object('attempt_id',a.id,'number',a.voucher_number,'environment','dev','codes',p_codes),p_actor);
  return d;
end;$$;
create or replace function public.create_billing_draft_from_cash_sale(
  p_cash_sale_id uuid,
  p_invoice_type text default 'FACTURA_B'
)
returns public.billing_documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_sale public.cash_sales%rowtype;
  v_remito public.documents%rowtype;
  v_settings public.billing_settings%rowtype;
  v_profile public.customer_fiscal_profiles%rowtype;
  v_existing_id uuid;
  v_doc public.billing_documents%rowtype;
  v_line_count integer;
  v_invoice_type text := upper(trim(coalesce(p_invoice_type, 'FACTURA_B')));
  v_receiver_name text := 'Consumidor Final';
  v_receiver_doc_type text := '99';
  v_receiver_doc_number text := null;
  v_receiver_tax_condition text := 'CONSUMIDOR_FINAL';
  v_receiver_snapshot jsonb := null;
begin
  if v_actor is null or coalesce((auth.jwt()->>'is_impersonation')::boolean,false) then
    raise exception 'Debes iniciar sesion para crear un borrador fiscal';
  end if;

  if v_invoice_type not in ('FACTURA_B','FACTURA_A') then
    raise exception 'Tipo de factura no habilitado';
  end if;

  select *
  into v_sale
  from public.cash_sales
  where id = p_cash_sale_id
  for update;

  if not found then
    raise exception 'Venta de caja no encontrada';
  end if;

  if not exists(select 1 from public.companies where id=v_sale.company_id and status='ACTIVE') or not public.is_company_member(v_actor, v_sale.company_id)
     or not public.has_company_permission(v_actor, v_sale.company_id, 'billing.create') then
    raise exception 'No tienes permisos para crear borradores fiscales';
  end if;

  if v_sale.status = 'ANULADA' then
    raise exception 'No se puede facturar una venta anulada';
  end if;

  if v_sale.receipt_kind <> 'REMITO' or v_sale.document_id is null then
    raise exception 'La venta debe estar asociada a un remito';
  end if;

  select *
  into v_remito
  from public.documents
  where id = v_sale.document_id;

  if not found then
    raise exception 'Remito asociado no encontrado';
  end if;

  if v_remito.company_id <> v_sale.company_id then
    raise exception 'La venta y el remito deben pertenecer a la misma empresa';
  end if;

  if v_remito.doc_type <> 'REMITO' or v_remito.status <> 'EMITIDO' then
    raise exception 'Solo se puede crear borrador fiscal desde un REMITO EMITIDO';
  end if;

  select id
  into v_existing_id
  from public.billing_documents
  where company_id = v_sale.company_id
    and source_type = 'CASH_SALE_FROM_REMITO'
    and source_id = v_sale.id
    and document_kind = 'INVOICE'
    and fiscal_status <> 'CANCELLED_INTERNAL'
  limit 1;

  if v_existing_id is not null then
    raise exception 'Ya existe un borrador o comprobante fiscal activo para esta venta';
  end if;

  select count(*)
  into v_line_count
  from public.document_lines
  where document_id = v_remito.id;

  if v_line_count = 0 then
    raise exception 'El remito no tiene lineas para copiar';
  end if;

  select *
  into v_settings
  from public.billing_settings
  where company_id = v_sale.company_id
    and provider = 'ARCA_DIRECT'
    and environment = 'dev'
    and is_enabled = true
  order by case when environment = 'dev' then 0 else 1 end
  limit 1;

  if not found or v_settings.issuer_tax_condition is distinct from 'RESPONSABLE_INSCRIPTO' then
    raise exception 'Facturación B ARCA no habilitada o condición fiscal emisor incompatible';
  end if;

  if nullif(trim(coalesce(v_remito.external_invoice_number,'')),'') is not null then
    raise exception 'El remito ya tiene referencia de factura externa; comprobar antes de emitir otra';
  end if;
  if v_remito.total is null or v_remito.total <= 0 or v_remito.total is distinct from v_sale.amount_total then
    raise exception 'Importe del remito no coincide con la venta registrada; revisar antes de facturar';
  end if;
  if v_invoice_type='FACTURA_A' then
    if v_remito.customer_id is null or v_remito.customer_kind='INTERNO' then raise exception 'Factura A exige cliente registrado'; end if;
    if not exists(select 1 from public.arca_homo_standard_a_release a where a.company_id=v_sale.company_id and a.issuer_tax_id=v_settings.issuer_tax_id and a.expires_at>now()) then raise exception 'Factura A estándar pendiente de habilitación'; end if;
    v_profile:=public.arca_homo_current_ri_profile(v_sale.company_id,v_remito.customer_id);
    v_receiver_name:=v_profile.legal_name;v_receiver_doc_type:='80';v_receiver_doc_number:=v_profile.tax_id;v_receiver_tax_condition:='RESPONSABLE_INSCRIPTO';
    v_receiver_snapshot:=jsonb_build_object('customer_id',v_remito.customer_id,'tax_id',v_profile.tax_id,'legal_name',v_profile.legal_name,'tax_condition',v_profile.tax_condition,'fiscal_address',v_profile.fiscal_address,'validation_source',v_profile.validation_source,'validated_at',v_profile.validated_at,'lookupEnvironment','dev');
  else
    if v_remito.customer_id is not null or v_remito.customer_kind='INTERNO' then raise exception 'Factura B de esta fase solo consumidor final ocasional'; end if;
    if coalesce(v_remito.total,0)>=10000000 then raise exception 'Operación requiere identificación del receptor'; end if;
  end if;
  insert into public.billing_documents (
    company_id,
    source_type,
    source_id,
    source_remito_id,
    document_kind,
    invoice_type,
    fiscal_status,
    provider,
    environment,
    issuer_tax_id,
    issuer_name,
    issuer_tax_condition,
    receiver_name,
    receiver_doc_type,
    receiver_doc_number,
    receiver_tax_condition,
    receiver_fiscal_snapshot,
    subtotal,
    discount_total,
    tax_total,
    total,
    created_by
  )
  values (
    v_sale.company_id,
    'CASH_SALE_FROM_REMITO',
    v_sale.id,
    v_remito.id,
    'INVOICE',
    v_invoice_type,
    'DRAFT',
    'ARCA_DIRECT',
    v_settings.environment,
    v_settings.issuer_tax_id,
    v_settings.issuer_name,
    v_settings.issuer_tax_condition,
    v_receiver_name,
    v_receiver_doc_type,
    v_receiver_doc_number,
    v_receiver_tax_condition,
    v_receiver_snapshot,
    coalesce(v_remito.subtotal, 0),
    coalesce(v_remito.discount_total, 0),
    coalesce(v_remito.tax_total, 0),
    coalesce(v_remito.total, v_sale.amount_total, 0),
    v_actor
  )
  returning * into v_doc;

  insert into public.billing_document_lines (
    billing_document_id,
    source_document_line_id,
    line_order,
    item_id,
    sku_snapshot,
    description,
    unit,
    quantity,
    unit_price,
    discount_pct,
    discount_total,
    vat_rate,
    net_amount,
    vat_amount,
    total,
    created_by
  )
  select
    v_doc.id,
    dl.id,
    dl.line_order,
    dl.item_id,
    dl.sku_snapshot,
    dl.description,
    dl.unit,
    dl.quantity,
    dl.unit_price,
    dl.discount_pct,
    greatest(round((dl.quantity * dl.unit_price) - dl.line_total, 2), 0),
    coalesce(dl.tax_pct, 0),
    case when v_remito.tax_total > 0 and dl.tax_pct > 0 then round(dl.line_total / (1 + dl.tax_pct / 100), 2) else dl.line_total end,
    case when v_remito.tax_total > 0 and dl.tax_pct > 0 then dl.line_total - round(dl.line_total / (1 + dl.tax_pct / 100), 2) else 0 end,
    dl.line_total,
    v_actor
  from public.document_lines dl
  where dl.document_id = v_remito.id
  order by dl.line_order;

  if v_doc.tax_total > 0 then
  update public.billing_document_lines l
  set net_amount = l.net_amount + v_doc.subtotal - (
        select sum(x.net_amount) from public.billing_document_lines x where x.billing_document_id = v_doc.id
      ),
      vat_amount = l.vat_amount + v_doc.tax_total - (
        select sum(x.vat_amount) from public.billing_document_lines x where x.billing_document_id = v_doc.id
      )
  where l.id = (
    select x.id from public.billing_document_lines x where x.billing_document_id = v_doc.id
    order by x.line_order desc, x.id desc limit 1
  );

  end if;

  insert into public.billing_events (
    company_id,
    billing_document_id,
    event_type,
    payload,
    created_by
  )
  values (
    v_doc.company_id,
    v_doc.id,
    'DRAFT_CREATED',
    jsonb_build_object(
      'source_type', v_doc.source_type,
      'cash_sale_id', v_sale.id,
      'remito_id', v_remito.id,
      'invoice_type', v_doc.invoice_type,
      'fiscal_status', v_doc.fiscal_status,
      'provider_call', false,
      'cae', null,
      'receiver_fiscal_snapshot_present', v_receiver_snapshot is not null
    ),
    v_actor
  );

  return v_doc;
end;
$$;
create or replace function public.create_billing_credit_note_a_from_invoice(
  p_billing_document_id uuid
)
returns public.billing_documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_invoice public.billing_documents%rowtype;
  v_settings public.billing_settings%rowtype;
  v_existing_id uuid;
  v_doc public.billing_documents%rowtype;
  v_line_count integer;
  v_profile public.customer_fiscal_profiles%rowtype;
begin
  if v_actor is null or coalesce((auth.jwt()->>'is_impersonation')::boolean,false) then
    raise exception 'Debes iniciar sesion para crear una Nota de Crédito A';
  end if;

  select *
  into v_invoice
  from public.billing_documents
  where id = p_billing_document_id
  for update;

  if not found then
    raise exception 'Factura fiscal original no encontrada';
  end if;

  if not exists(select 1 from public.companies where id=v_invoice.company_id and status='ACTIVE') or not public.is_company_member(v_actor, v_invoice.company_id)
     or not public.has_company_permission(v_actor, v_invoice.company_id, 'billing.credit_note') then
    raise exception 'No tienes permisos para crear notas de credito fiscales';
  end if;

  if v_invoice.document_kind <> 'INVOICE' then
    raise exception 'La Nota de Crédito A solo puede nacer desde una factura';
  end if;

  if v_invoice.invoice_type <> 'FACTURA_A' or v_invoice.provider<>'ARCA_DIRECT' or v_invoice.environment<>'dev' then
    raise exception 'Solo se admite Nota de Crédito A desde Factura A';
  end if;

  if v_invoice.fiscal_status <> 'AUTHORIZED' or v_invoice.cae is null or v_invoice.voucher_number is null then
    raise exception 'La Factura A debe estar autorizada para crear una Nota de Crédito A';
  end if;

  select id
  into v_existing_id
  from public.billing_documents
  where company_id = v_invoice.company_id
    and related_billing_document_id = v_invoice.id
    and document_kind = 'CREDIT_NOTE'
    and invoice_type = 'NOTA_CREDITO_A'
    and fiscal_status <> 'CANCELLED_INTERNAL'
  limit 1;

  if v_existing_id is not null then
    raise exception 'Ya existe una Nota de Crédito A activa para esta factura';
  end if;

  select count(*)
  into v_line_count
  from public.billing_document_lines
  where billing_document_id = v_invoice.id;

  if v_line_count = 0 then
    raise exception 'La factura original no tiene lineas para copiar';
  end if;

  select *
  into v_settings
  from public.billing_settings
  where company_id = v_invoice.company_id
    and provider = 'ARCA_DIRECT'
    and environment = 'dev'
    and is_enabled = true
  limit 1;

  if not found then
    raise exception 'Facturación ARCA homologación no esta habilitada para esta empresa';
  end if;

  if not exists(select 1 from public.arca_homo_standard_a_release a where a.company_id=v_invoice.company_id and a.issuer_tax_id=v_invoice.issuer_tax_id and a.expires_at>now()) then raise exception 'Factura A estándar pendiente de habilitación'; end if;
  v_profile:=public.arca_homo_current_ri_profile(v_invoice.company_id,(v_invoice.receiver_fiscal_snapshot->>'customer_id')::uuid);
  if v_profile.tax_id is distinct from v_invoice.receiver_doc_number or v_profile.legal_name is distinct from v_invoice.receiver_name or v_profile.fiscal_address is distinct from v_invoice.receiver_fiscal_snapshot->>'fiscal_address' then raise exception 'Receptor fiscal cambió: requiere revisión'; end if;
  insert into public.billing_documents (
    company_id,
    source_type,
    source_id,
    source_remito_id,
    related_billing_document_id,
    document_kind,
    invoice_type,
    fiscal_status,
    provider,
    environment,
    issuer_tax_id,
    issuer_name,
    issuer_tax_condition,
    receiver_name,
    receiver_doc_type,
    receiver_doc_number,
    receiver_tax_condition,
    receiver_fiscal_snapshot,
    currency,
    currency_rate,
    subtotal,
    discount_total,
    tax_total,
    total,
    point_of_sale,
    created_by
  )
  values (
    v_invoice.company_id,
    'CREDIT_NOTE_FROM_INVOICE',
    v_invoice.id,
    v_invoice.source_remito_id,
    v_invoice.id,
    'CREDIT_NOTE',
    'NOTA_CREDITO_A',
    'DRAFT',
    'ARCA_DIRECT',
    'dev',
    coalesce(v_invoice.issuer_tax_id, v_settings.issuer_tax_id),
    coalesce(v_invoice.issuer_name, v_settings.issuer_name),
    coalesce(v_invoice.issuer_tax_condition, v_settings.issuer_tax_condition),
    v_invoice.receiver_name,
    v_invoice.receiver_doc_type,
    v_invoice.receiver_doc_number,
    v_invoice.receiver_tax_condition,
    v_invoice.receiver_fiscal_snapshot,
    v_invoice.currency,
    v_invoice.currency_rate,
    v_invoice.subtotal,
    v_invoice.discount_total,
    v_invoice.tax_total,
    v_invoice.total,
    v_invoice.point_of_sale,
    v_actor
  )
  returning * into v_doc;

  insert into public.billing_document_lines (
    billing_document_id,
    source_document_line_id,
    line_order,
    item_id,
    sku_snapshot,
    description,
    unit,
    quantity,
    unit_price,
    discount_pct,
    discount_total,
    vat_rate,
    net_amount,
    vat_amount,
    total,
    created_by
  )
  select
    v_doc.id,
    source_document_line_id,
    line_order,
    item_id,
    sku_snapshot,
    description,
    unit,
    quantity,
    unit_price,
    discount_pct,
    discount_total,
    vat_rate,
    net_amount,
    vat_amount,
    total,
    v_actor
  from public.billing_document_lines
  where billing_document_id = v_invoice.id
  order by line_order;

  insert into public.billing_events (
    company_id,
    billing_document_id,
    event_type,
    payload,
    created_by
  )
  values (
    v_doc.company_id,
    v_doc.id,
    'CREDIT_NOTE_DRAFT_CREATED',
    jsonb_build_object(
      'source_type', v_doc.source_type,
      'related_billing_document_id', v_invoice.id,
      'related_voucher_full_number', v_invoice.voucher_full_number,
      'invoice_type', v_doc.invoice_type,
      'fiscal_status', v_doc.fiscal_status,
      'total_credit_note', true,
      'provider_call', false,
      'stock_mutation', false,
      'cash_mutation', false,
      'customer_account_mutation', false
    ),
    v_actor
  );

  return v_doc;
end;
$$;
revoke all on function public.create_billing_credit_note_a_from_invoice(uuid) from public,anon,authenticated;
grant execute on function public.create_billing_credit_note_a_from_invoice(uuid) to authenticated;
commit;
