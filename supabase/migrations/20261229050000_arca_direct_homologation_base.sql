-- Candidate for staging review only. The direct provider remains disabled.
-- Historical settings, document CAE, lines and events are not deleted or rewritten.
begin;
update public.billing_settings set is_enabled = false where provider = 'AFIPSDK' and is_enabled;
alter table public.billing_settings drop constraint if exists billing_settings_provider_check;
alter table public.billing_settings add constraint billing_settings_provider_check check (provider in ('AFIPSDK','ARCA_DIRECT'));
alter table public.billing_settings add constraint billing_settings_arca_homo_only check (
  (provider <> 'AFIPSDK' or not is_enabled)
  and (provider <> 'ARCA_DIRECT' or environment = 'dev')
);
alter table public.billing_documents drop constraint if exists billing_documents_provider_check;
alter table public.billing_documents add constraint billing_documents_provider_check check (provider in ('AFIPSDK','ARCA_DIRECT'));
alter table public.billing_documents add constraint billing_documents_arca_homo_only check (provider <> 'ARCA_DIRECT' or environment = 'dev');
-- Do not let users edit immutable fiscal snapshots or synthesize direct documents through PostgREST.
-- RPC draft builders remain responsible for authorization checks and using source documents.
revoke insert, update, delete on public.billing_documents from authenticated, anon;
revoke insert, update, delete on public.billing_document_lines from authenticated, anon;
revoke insert, update, delete on public.billing_events from authenticated, anon;
-- Legacy reset is unsafe after an unknown outcome; keep the history, not the action.
revoke execute on function public.reset_stale_billing_authorization(uuid) from public, anon, authenticated;

create table public.arca_homologation_attempts (
  id uuid primary key default gen_random_uuid(),
  billing_document_id uuid not null references public.billing_documents(id) on delete restrict,
  company_id uuid not null references public.companies(id) on delete restrict,
  issuer_tax_id text not null check (issuer_tax_id ~ '^[0-9]{11}$'),
  point_of_sale integer not null check (point_of_sale between 1 and 99999),
  invoice_type integer not null check (invoice_type in (6,8)),
  voucher_number integer not null check (voucher_number between 1 and 99999999),
  snapshot jsonb not null,
  state text not null check (state in ('RESERVED','IN_FLIGHT','UNCERTAIN','AUTHORIZED','REJECTED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id)
);
alter table public.arca_homologation_attempts enable row level security;
revoke all on public.arca_homologation_attempts from public, anon, authenticated;
grant select on public.arca_homologation_attempts to service_role;
-- A voucher can be reused only after an explicit rejection, not after an uncertain delivery.
create unique index arca_homo_number_active on public.arca_homologation_attempts(issuer_tax_id,point_of_sale,invoice_type,voucher_number)
  where state <> 'REJECTED';
-- A reservation/pending response freezes the entire fiscal sequence, including another company mapped to the same CUIT.
create unique index arca_homo_sequence_active on public.arca_homologation_attempts(issuer_tax_id,point_of_sale,invoice_type)
  where state in ('RESERVED','IN_FLIGHT','UNCERTAIN');
create unique index arca_homo_document_active on public.arca_homologation_attempts(billing_document_id) where state <> 'REJECTED';

-- Durable reservation, from the saved fiscal values (not client-supplied amounts).
-- This RPC is invoked exclusively by trusted backend after FECompUltimoAutorizado.
create function public.arca_homo_reserve(p_actor uuid,p_document uuid,p_point integer,p_number integer)
returns public.arca_homologation_attempts
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d public.billing_documents%rowtype;
  a public.arca_homologation_attempts%rowtype;
  r public.billing_documents%rowtype;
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
  if d.provider <> 'ARCA_DIRECT' or d.environment <> 'dev' or d.fiscal_status not in ('DRAFT','READY_TO_AUTHORIZE','REJECTED')
      or d.voucher_number is not null or d.cae is not null or coalesce(d.issuer_tax_id,'') !~ '^[0-9]{11}$'
      or d.currency <> 'ARS' or d.receiver_tax_condition <> 'CONSUMIDOR_FINAL'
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
  if d.invoice_type='FACTURA_B' and d.document_kind='INVOICE' then
    typ:=6;
    if d.source_type <> 'CASH_SALE_FROM_REMITO' or not exists(
      select 1 from public.cash_sales cs join public.documents rem on rem.id=cs.document_id and rem.company_id=cs.company_id
      where cs.id=d.source_id and cs.company_id=d.company_id and cs.status<>'ANULADA' and cs.receipt_kind='REMITO'
        and rem.id=d.source_remito_id and rem.doc_type='REMITO' and rem.status='EMITIDO' and rem.customer_id is null and rem.customer_kind<>'INTERNO'
        and nullif(trim(coalesce(rem.external_invoice_number,'')),'') is null
        and cs.amount_total=d.total and rem.total=d.total and rem.subtotal=d.subtotal and rem.tax_total=d.tax_total)
      then raise exception 'La venta o el remito ya no coincide con el borrador fiscal'; end if;
  elsif d.invoice_type='NOTA_CREDITO_B' and d.document_kind='CREDIT_NOTE' then
    typ:=8;
    select * into r from public.billing_documents where id=d.related_billing_document_id and company_id=d.company_id;
    if not found or r.provider<>'ARCA_DIRECT' or r.environment<>'dev' or r.document_kind<>'INVOICE' or r.invoice_type<>'FACTURA_B'
      or r.fiscal_status<>'AUTHORIZED' or r.cae is null or r.voucher_number is null or r.point_of_sale is null or r.voucher_date is null
      or r.issuer_tax_id is distinct from d.issuer_tax_id or r.total<>d.total or r.subtotal<>d.subtotal or r.tax_total<>d.tax_total
      or r.receiver_doc_type<>d.receiver_doc_type or r.receiver_doc_number is distinct from d.receiver_doc_number
    then raise exception 'La NC B total exige una factura ARCA de homologación verificable'; end if;
    related:=jsonb_build_object('pointOfSale',r.point_of_sale,'number',r.voucher_number,'issuerTaxId',r.issuer_tax_id,'date',to_char(r.voucher_date,'YYYYMMDD'));
  else raise exception 'Tipo no soportado en homologación'; end if;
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
    'receiverDocType',d.receiver_doc_type::integer,'receiverDocNumber',coalesce(d.receiver_doc_number,'0'),'receiverVatCondition',5,
    'netCents',round(d.subtotal*100)::bigint,'vatCents',round(d.tax_total*100)::bigint,'totalCents',round(d.total*100)::bigint,'vat',vat,'related',related)),
    'RESERVED',p_actor) returning * into a;
  update public.billing_documents set fiscal_status='AUTHORIZING',point_of_sale=p_point,error_message='Reserva creada; todavía no enviada a ARCA.' where id=d.id;
  insert into public.billing_events(company_id,billing_document_id,event_type,payload,created_by)
    values(d.company_id,d.id,'ARCA_RESERVED',jsonb_build_object('attempt_id',a.id,'number',p_number,'environment','dev'),p_actor);
  return a;
end;$$;

create function public.arca_homo_claim(p_attempt uuid,p_actor uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare claimed public.arca_homologation_attempts%rowtype;
begin
  update public.arca_homologation_attempts a set state='IN_FLIGHT',updated_at=now()
  where a.id=p_attempt and a.state='RESERVED'
    and public.is_company_member(p_actor,a.company_id)
    and public.has_company_permission(p_actor,a.company_id,case when a.invoice_type=8 then 'billing.credit_note' else 'billing.authorize' end)
    and exists(select 1 from public.companies where id=a.company_id and status='ACTIVE')
    and exists(select 1 from public.billing_settings s join public.billing_points_of_sale p on p.billing_settings_id=s.id and p.company_id=s.company_id
      where s.company_id=a.company_id and s.issuer_tax_id=a.issuer_tax_id and s.provider='ARCA_DIRECT' and s.environment='dev' and s.is_enabled
        and p.point_of_sale=a.point_of_sale and p.is_enabled)
  returning * into claimed;
  if not found then return false; end if;
  update public.billing_documents set error_message='Solicitud en curso; resultado pendiente de confirmación.' where id=claimed.billing_document_id;
  return true;
end;$$;

create function public.arca_homo_reclaim(p_attempt uuid,p_actor uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare claimed public.arca_homologation_attempts%rowtype;
begin
  update public.arca_homologation_attempts a set state='IN_FLIGHT',updated_at=now()
  where a.id=p_attempt and (a.state='UNCERTAIN' or (a.state='IN_FLIGHT' and a.updated_at<now()-interval '60 seconds'))
    and public.is_company_member(p_actor,a.company_id)
    and public.has_company_permission(p_actor,a.company_id,case when a.invoice_type=8 then 'billing.credit_note' else 'billing.authorize' end)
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

create function public.arca_homo_uncertain(p_attempt uuid,p_actor uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.arca_homologation_attempts%rowtype;
begin
  update public.arca_homologation_attempts x set state='UNCERTAIN',updated_at=now() where x.id=p_attempt and x.state='IN_FLIGHT'
    and public.is_company_member(p_actor,x.company_id)
    and public.has_company_permission(p_actor,x.company_id,case when x.invoice_type=8 then 'billing.credit_note' else 'billing.authorize' end)
  returning * into a;
  if found then
    update public.billing_documents set error_message='Resultado sin confirmar. Consultar ARCA; no emitir de nuevo.' where id=a.billing_document_id and fiscal_status='AUTHORIZING';
    insert into public.billing_events(company_id,billing_document_id,event_type,payload,created_by)
      values(a.company_id,a.billing_document_id,'ARCA_UNCERTAIN',jsonb_build_object('attempt_id',a.id),p_actor);
  end if;
end;$$;

-- The backend only passes a validated CAE or explicit rejection. Atomic state/CAE/event transition.
create function public.arca_homo_finish(p_attempt uuid,p_actor uuid,p_result text,p_cae text,p_expiry date,p_codes jsonb)
returns public.billing_documents language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.arca_homologation_attempts%rowtype; d public.billing_documents%rowtype;
begin
  select * into a from public.arca_homologation_attempts where id=p_attempt for update;
  if not found or public.is_company_member(p_actor,a.company_id) is not true
    or public.has_company_permission(p_actor,a.company_id,case when a.invoice_type=8 then 'billing.credit_note' else 'billing.authorize' end) is not true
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

revoke all on function public.arca_homo_reserve(uuid,uuid,integer,integer), public.arca_homo_claim(uuid,uuid), public.arca_homo_reclaim(uuid,uuid), public.arca_homo_uncertain(uuid,uuid), public.arca_homo_finish(uuid,uuid,text,text,date,jsonb) from public,anon,authenticated;
grant execute on function public.arca_homo_reserve(uuid,uuid,integer,integer), public.arca_homo_claim(uuid,uuid), public.arca_homo_reclaim(uuid,uuid), public.arca_homo_uncertain(uuid,uuid), public.arca_homo_finish(uuid,uuid,text,text,date,jsonb) to service_role;

create table public.arca_homo_preflight (
  company_id uuid not null references public.companies(id) on delete cascade,
  issuer_tax_id text not null check (issuer_tax_id ~ '^[0-9]{11}$'),
  certificate_fingerprint text not null check (certificate_fingerprint ~ '^[a-f0-9]{64}$'),
  point_of_sale integer not null check(point_of_sale between 1 and 99999),
  checked_at timestamptz not null default now(),
  checked_by uuid not null references auth.users(id),
  primary key(company_id,issuer_tax_id,certificate_fingerprint,point_of_sale)
);
alter table public.arca_homo_preflight enable row level security;
revoke all on public.arca_homo_preflight from public,anon,authenticated;
grant select,insert,update on public.arca_homo_preflight to service_role;
-- Ticket cache stores only AES-256-GCM ciphertext, never raw token/sign/private key.
create table public.arca_homo_ticket_cache (
  company_id uuid not null references public.companies(id) on delete restrict,
  issuer_tax_id text not null check (issuer_tax_id ~ '^[0-9]{11}$'),
  certificate_fingerprint text not null check (certificate_fingerprint ~ '^[a-f0-9]{64}$'),
  encryption_key_id text null,
  ciphertext text null,
  iv text null,
  auth_tag text null,
  expires_at timestamptz null,
  lease_id uuid null,
  lease_until timestamptz null,
  primary key(company_id,issuer_tax_id,certificate_fingerprint),
  check ((ciphertext is null and iv is null and auth_tag is null and encryption_key_id is null and expires_at is null)
      or (ciphertext is not null and iv is not null and auth_tag is not null and encryption_key_id is not null and expires_at is not null))
);
alter table public.arca_homo_ticket_cache enable row level security;
revoke all on public.arca_homo_ticket_cache from public,anon,authenticated;
grant select on public.arca_homo_ticket_cache to service_role;
create function public.arca_homo_ticket_claim(p_company uuid,p_issuer text,p_certificate text,p_lease uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_lease is null or not exists(select 1 from public.companies where id=p_company and status='ACTIVE') then return false;end if;
  insert into public.arca_homo_ticket_cache(company_id,issuer_tax_id,certificate_fingerprint,lease_id,lease_until)
  values(p_company,p_issuer,p_certificate,p_lease,now()+interval '45 seconds')
  on conflict(company_id,issuer_tax_id,certificate_fingerprint) do update
    set lease_id=excluded.lease_id,lease_until=excluded.lease_until,ciphertext=null,iv=null,auth_tag=null,encryption_key_id=null,expires_at=null
    where (arca_homo_ticket_cache.lease_until is null or arca_homo_ticket_cache.lease_until<now())
      and (arca_homo_ticket_cache.expires_at is null or arca_homo_ticket_cache.expires_at<=now());
  return found;
end;
$$;
create function public.arca_homo_ticket_save(p_company uuid,p_issuer text,p_certificate text,p_lease uuid,p_key text,p_cipher text,p_iv text,p_tag text,p_expiry timestamptz)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_expiry is null or p_expiry<=now()+interval '1 minute' or p_expiry>now()+interval '25 hours'
    or length(p_key) not between 1 and 64 or length(p_cipher) not between 1 and 65536
    or length(p_iv)<>16 or length(p_tag)<>24 then return false; end if;
  update public.arca_homo_ticket_cache set ciphertext=p_cipher,iv=p_iv,auth_tag=p_tag,encryption_key_id=p_key,expires_at=p_expiry,lease_id=null,lease_until=null
    where company_id=p_company and issuer_tax_id=p_issuer and certificate_fingerprint=p_certificate and lease_id=p_lease and lease_until>now();
  return found;
end;
$$;
create function public.arca_homo_ticket_purge(p_company uuid)
returns void language sql security definer set search_path=public,pg_temp as $$
  delete from public.arca_homo_ticket_cache where company_id=p_company
    and expires_at<=now() and (lease_until is null or lease_until<=now());
$$;
revoke all on function public.arca_homo_ticket_purge(uuid) from public,anon,authenticated;
grant execute on function public.arca_homo_ticket_purge(uuid) to service_role;
create function public.arca_homo_ticket_release(p_company uuid,p_issuer text,p_certificate text,p_lease uuid)
returns void language sql security definer set search_path=public,pg_temp as $$
  update public.arca_homo_ticket_cache set lease_id=null,lease_until=null
    where company_id=p_company and issuer_tax_id=p_issuer and certificate_fingerprint=p_certificate and lease_id=p_lease;
$$;
revoke all on function public.arca_homo_ticket_claim(uuid,text,text,uuid),public.arca_homo_ticket_save(uuid,text,text,uuid,text,text,text,text,timestamptz),public.arca_homo_ticket_release(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.arca_homo_ticket_claim(uuid,text,text,uuid),public.arca_homo_ticket_save(uuid,text,text,uuid,text,text,text,text,timestamptz),public.arca_homo_ticket_release(uuid,text,text,uuid) to service_role;

-- Direct draft creators: replacing the former provider logic; no existing rows are relabelled.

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

  if v_invoice_type <> 'FACTURA_B' then
    raise exception 'ARCA homologación: Factura A todavía no habilitada';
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
  if v_remito.customer_id is not null or v_remito.customer_kind='INTERNO' then
    raise exception 'ARCA homologación: solo consumidor final ocasional; receptor identificado requiere validación fiscal';
  end if;
  if coalesce(v_remito.total,0)>=10000000 then
    raise exception 'La operación requiere identificar al receptor; no se emite como anónimo';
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


create or replace function public.create_billing_credit_note_b_from_invoice(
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
begin
  if v_actor is null or coalesce((auth.jwt()->>'is_impersonation')::boolean,false) then
    raise exception 'Debes iniciar sesion para crear una Nota de Credito B';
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
    raise exception 'La Nota de Credito B solo puede nacer desde una factura';
  end if;

  if v_invoice.invoice_type <> 'FACTURA_B' or v_invoice.provider<>'ARCA_DIRECT' or v_invoice.environment<>'dev' then
    raise exception 'Solo se admite Nota de Credito B desde Factura B';
  end if;

  if v_invoice.fiscal_status <> 'AUTHORIZED' or v_invoice.cae is null or v_invoice.voucher_number is null then
    raise exception 'La Factura B debe estar autorizada para crear una Nota de Credito B';
  end if;

  select id
  into v_existing_id
  from public.billing_documents
  where company_id = v_invoice.company_id
    and related_billing_document_id = v_invoice.id
    and document_kind = 'CREDIT_NOTE'
    and invoice_type = 'NOTA_CREDITO_B'
    and fiscal_status <> 'CANCELLED_INTERNAL'
  limit 1;

  if v_existing_id is not null then
    raise exception 'Ya existe una Nota de Credito B activa para esta factura';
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
    'NOTA_CREDITO_B',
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

revoke all on function public.create_billing_draft_from_cash_sale(uuid,text),public.create_billing_credit_note_b_from_invoice(uuid) from public,anon,authenticated;
grant execute on function public.create_billing_draft_from_cash_sale(uuid,text),public.create_billing_credit_note_b_from_invoice(uuid) to authenticated;
create function public.arca_homo_set_point_of_sale(p_document uuid,p_point integer)
returns public.billing_documents language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.billing_documents%rowtype; actor uuid:=auth.uid();
begin
  select * into d from public.billing_documents where id=p_document for update;
  if not found or actor is null or coalesce((auth.jwt()->>'is_impersonation')::boolean,false) or public.is_company_member(actor,d.company_id) is not true
    or public.has_company_permission(actor,d.company_id,case when d.document_kind='CREDIT_NOTE' then 'billing.credit_note' else 'billing.authorize' end) is not true
    then raise exception 'Sin autorización fiscal' using errcode='42501'; end if;
  if d.provider<>'ARCA_DIRECT' or d.environment<>'dev' or d.fiscal_status not in ('DRAFT','READY_TO_AUTHORIZE','REJECTED') or d.cae is not null
    or not exists(select 1 from public.billing_settings s join public.billing_points_of_sale p on p.billing_settings_id=s.id and p.company_id=s.company_id
      where s.company_id=d.company_id and s.provider='ARCA_DIRECT' and s.environment='dev' and s.is_enabled and s.issuer_tax_id=d.issuer_tax_id and p.point_of_sale=p_point and p.is_enabled)
      then raise exception 'Punto de venta no habilitado'; end if;
  update public.billing_documents set point_of_sale=p_point where id=d.id returning * into d;
  return d;
end;$$;
revoke all on function public.arca_homo_set_point_of_sale(uuid,integer) from public,anon,authenticated;
grant execute on function public.arca_homo_set_point_of_sale(uuid,integer) to authenticated;
commit;
