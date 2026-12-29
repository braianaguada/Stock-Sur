-- Candidate supplement. No live Padrón queries or fiscal writes until separate flags/approval.
begin;
alter table public.customer_fiscal_profiles drop constraint if exists customer_fiscal_profiles_validation_source_check;
alter table public.customer_fiscal_profiles add constraint customer_fiscal_profiles_validation_source_check check (
  validation_source is null or validation_source in ('AFIPSDK_WS_SR_CONSTANCIA_INSCRIPCION','ARCA_DIRECT_HOMO_WSCI')
);
-- The official fiscal profile cannot be forged by a browser. Commercial CUIT remains editable in customers.
revoke insert,update,delete on public.customer_fiscal_profiles from public,anon,authenticated;
grant select,insert,update on public.customer_fiscal_profiles to service_role;
create table public.arca_homo_padron_ticket_cache (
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
alter table public.arca_homo_padron_ticket_cache enable row level security;
revoke all on public.arca_homo_padron_ticket_cache from public,anon,authenticated;
grant select on public.arca_homo_padron_ticket_cache to service_role;
create function public.arca_homo_padron_ticket_claim(p_company uuid,p_issuer text,p_certificate text,p_lease uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_lease is null or not exists(select 1 from public.companies where id=p_company and status='ACTIVE') then return false;end if;
  insert into public.arca_homo_padron_ticket_cache(company_id,issuer_tax_id,certificate_fingerprint,lease_id,lease_until)
  values(p_company,p_issuer,p_certificate,p_lease,now()+interval '45 seconds')
  on conflict(company_id,issuer_tax_id,certificate_fingerprint) do update
    set lease_id=excluded.lease_id,lease_until=excluded.lease_until,ciphertext=null,iv=null,auth_tag=null,encryption_key_id=null,expires_at=null
    where (arca_homo_padron_ticket_cache.lease_until is null or arca_homo_padron_ticket_cache.lease_until<now())
      and (arca_homo_padron_ticket_cache.expires_at is null or arca_homo_padron_ticket_cache.expires_at<=now());
  return found;
end;
$$;
create function public.arca_homo_padron_ticket_save(p_company uuid,p_issuer text,p_certificate text,p_lease uuid,p_key text,p_cipher text,p_iv text,p_tag text,p_expiry timestamptz)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_expiry is null or p_expiry<=now()+interval '1 minute' or p_expiry>now()+interval '25 hours'
    or length(p_key) not between 1 and 64 or length(p_cipher) not between 1 and 65536
    or length(p_iv)<>16 or length(p_tag)<>24 then return false; end if;
  update public.arca_homo_padron_ticket_cache set ciphertext=p_cipher,iv=p_iv,auth_tag=p_tag,encryption_key_id=p_key,expires_at=p_expiry,lease_id=null,lease_until=null
    where company_id=p_company and issuer_tax_id=p_issuer and certificate_fingerprint=p_certificate and lease_id=p_lease and lease_until>now();
  return found;
end;
$$;
create function public.arca_homo_padron_ticket_purge(p_company uuid)
returns void language sql security definer set search_path=public,pg_temp as $$
  delete from public.arca_homo_padron_ticket_cache where company_id=p_company
    and expires_at<=now() and (lease_until is null or lease_until<=now());
$$;
revoke all on function public.arca_homo_padron_ticket_purge(uuid) from public,anon,authenticated;
grant execute on function public.arca_homo_padron_ticket_purge(uuid) to service_role;
create function public.arca_homo_padron_ticket_release(p_company uuid,p_issuer text,p_certificate text,p_lease uuid)
returns void language sql security definer set search_path=public,pg_temp as $$
  update public.arca_homo_padron_ticket_cache set lease_id=null,lease_until=null
    where company_id=p_company and issuer_tax_id=p_issuer and certificate_fingerprint=p_certificate and lease_id=p_lease;
$$;
revoke all on function public.arca_homo_padron_ticket_claim(uuid,text,text,uuid),public.arca_homo_padron_ticket_save(uuid,text,text,uuid,text,text,text,text,timestamptz),public.arca_homo_padron_ticket_release(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.arca_homo_padron_ticket_claim(uuid,text,text,uuid),public.arca_homo_padron_ticket_save(uuid,text,text,uuid,text,text,text,text,timestamptz),public.arca_homo_padron_ticket_release(uuid,text,text,uuid) to service_role;


-- Persist only the minimum useful fiscal fields. Bind the official response to current customer CUIT in transaction.
create function public.arca_homo_save_padron_profile(p_actor uuid,p_company uuid,p_customer uuid,p_tax_id text,p_name text,p_condition text,p_address text,p_status text,p_evidence jsonb)
returns public.customer_fiscal_profiles language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.customers%rowtype;result public.customer_fiscal_profiles%rowtype;
begin
  select * into c from public.customers where id=p_customer and company_id=p_company for update;
  if not found or public.is_company_member(p_actor,p_company) is not true or public.has_company_permission(p_actor,p_company,'customers.edit') is not true
     or not exists(select 1 from public.companies where id=p_company and status='ACTIVE')
     or coalesce(c.is_occasional,false) then raise exception 'Acceso a perfil fiscal no autorizado' using errcode='42501'; end if;
  if regexp_replace(coalesce(c.cuit,''),'[^0-9]','','g') is distinct from p_tax_id or p_tax_id !~ '^[0-9]{11}$'
    or nullif(trim(p_name),'') is null or length(p_name)>360 or length(coalesce(p_address,''))>640
    or p_condition not in ('RESPONSABLE_INSCRIPTO','MONOTRIBUTO','UNKNOWN')
    or p_status not in ('ACTIVO','INACTIVO') or jsonb_typeof(p_evidence) is distinct from 'object'
    or p_evidence->>'version' is distinct from 'getPersona_v2' or p_evidence->>'lookupEnvironment' is distinct from 'dev'
    or exists(select 1 from jsonb_object_keys(p_evidence) as key where key not in ('ivaCode','ivaState','monotributoCode','version','lookupEnvironment'))
    or (p_condition='RESPONSABLE_INSCRIPTO' and (p_status<>'ACTIVO' or p_evidence->>'ivaCode' is distinct from '30' or p_evidence->>'ivaState' is distinct from 'AC' or p_evidence->>'monotributoCode' is not null))
    or (p_condition='MONOTRIBUTO' and (p_status<>'ACTIVO' or p_evidence->>'monotributoCode' is distinct from '20' or p_evidence->>'ivaCode' is not null))
    then raise exception 'Constancia fiscal no verificable'; end if;
  insert into public.customer_fiscal_profiles(company_id,customer_id,tax_id,legal_name,tax_condition,fiscal_address,taxpayer_status,validation_status,validation_source,tax_condition_source,legal_name_source,validation_error,validation_snapshot,validated_at,created_by,updated_by)
  values(p_company,p_customer,p_tax_id,p_name,p_condition,nullif(trim(p_address),''),p_status,
    case when p_status='ACTIVO' and p_condition<>'UNKNOWN' then 'VALIDATED_AUTO' else 'ERROR' end,
    'ARCA_DIRECT_HOMO_WSCI',case when p_condition='UNKNOWN' then 'UNKNOWN' else 'OFFICIAL_DERIVED' end,'OFFICIAL',
    case when p_status<>'ACTIVO' or p_condition='UNKNOWN' then 'Condición fiscal o estado no verificable para emisión' else null end,
    p_evidence,now(),p_actor,p_actor)
  on conflict(company_id,customer_id) do update set tax_id=excluded.tax_id,legal_name=excluded.legal_name,tax_condition=excluded.tax_condition,fiscal_address=excluded.fiscal_address,taxpayer_status=excluded.taxpayer_status,
    validation_status=excluded.validation_status,validation_source=excluded.validation_source,tax_condition_source=excluded.tax_condition_source,legal_name_source=excluded.legal_name_source,
    validation_error=excluded.validation_error,validation_snapshot=excluded.validation_snapshot,validated_at=excluded.validated_at,updated_by=p_actor
  returning * into result;
  return result;
end;$$;
revoke all on function public.arca_homo_save_padron_profile(uuid,uuid,uuid,text,text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.arca_homo_save_padron_profile(uuid,uuid,uuid,text,text,text,text,text,jsonb) to service_role;
commit;
