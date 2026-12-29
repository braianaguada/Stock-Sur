begin;

-- Archiving is reversible and retains every referenced commercial/account record.
alter table public.customers add column if not exists archived_at timestamptz;
alter table public.customers add column if not exists archived_by uuid references auth.users(id);
create index if not exists customers_company_state_name_idx
  on public.customers(company_id, is_occasional, archived_at, name, id);
create index if not exists account_entries_business_order_idx
  on public.customer_account_entries(company_id, customer_id, business_date, created_at, id);

-- No money changes: existing account entries remain append-only. These reads use
-- caller RLS; explicit checks distinguish lack of access from an empty account.
create or replace function public.account_confirmed_due_date(p_metadata jsonb, p_start date)
returns date language plpgsql immutable security invoker set search_path=public,pg_temp as $$
declare v_due text; v_days text; d date;
begin
  v_due := nullif(btrim(p_metadata->>'due_date'),'');
  if v_due is not null then
    if v_due !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
    begin
      d := v_due::date;
      if to_char(d,'YYYY-MM-DD') <> v_due or d < p_start then return null; end if;
      return d;
    exception when datetime_field_overflow or invalid_datetime_format then return null;
    end;
  end if;
  v_days := nullif(btrim(p_metadata->>'payment_term_days'),'');
  if v_days ~ '^[0-9]{1,4}$' and v_days::integer between 0 and 3650 then
    return p_start + v_days::integer;
  end if;
  return null;
end;
$$;

create or replace function public.customer_workspace_page(
  p_company_id uuid, p_search text default '', p_state text default 'active',
  p_page integer default 1, p_page_size integer default 25
) returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.is_company_member(auth.uid(),p_company_id)
    or not public.has_company_permission(auth.uid(),p_company_id,'customers.view') then
    raise exception using errcode='42501',message='No tenés acceso a clientes de esta empresa';
  end if;
  if p_state not in ('all','active','archived') or p_page < 1 or p_page_size not between 1 and 100 then
    raise exception 'Filtros inválidos';
  end if;
  with base as (
    select c.*, coalesce(a.balance,0) as account_balance, a.last_movement_at,
      to_jsonb(f) as fiscal_profile
    from public.customers c
    left join public.customer_account_summary a on a.customer_id=c.id and a.company_id=c.company_id
    left join public.customer_fiscal_profiles f on f.customer_id=c.id and f.company_id=c.company_id
    where c.company_id=p_company_id and not c.is_occasional
  ), filtered as (
    select * from base
    where (p_state='all' or (p_state='active' and archived_at is null) or (p_state='archived' and archived_at is not null))
      and strpos(lower(concat_ws(' ',name,cuit,email,phone)),lower(btrim(coalesce(p_search,''))))>0
  ), page as (
    select * from filtered order by name,id limit p_page_size offset ((p_page-1)::bigint*p_page_size)
  )
  select jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(p) order by name,id) from page p),'[]'),
    'total', (select count(*) from filtered),
    'summary',(select jsonb_build_object('active',count(*) filter(where archived_at is null),
       'archived',count(*) filter(where archived_at is not null),
       'debtors',count(*) filter(where account_balance>0),
       'receivable',coalesce(sum(greatest(account_balance,0)),0)) from base)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.customer_workspace_archive(p_company_id uuid,p_customer_id uuid,p_archive boolean)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not public.is_company_member(auth.uid(),p_company_id)
    or not public.has_company_permission(auth.uid(),p_company_id,'customers.edit') then
    raise exception using errcode='42501',message='No tenés permiso para archivar clientes';
  end if;
  if p_archive is null then raise exception 'Estado de archivo obligatorio'; end if;
  update public.customers set archived_at=case when p_archive then coalesce(archived_at,now()) else null end,
    archived_by=case when p_archive then coalesce(archived_by,auth.uid()) else null end
    where company_id=p_company_id and id=p_customer_id and not is_occasional;
  if not found then raise exception 'Cliente no encontrado'; end if;
end;
$$;

-- No physical deletes from the application; references are preserved on archive.
revoke delete on public.customers from authenticated,anon,public;

create or replace function public.customer_account_statement_page(
  p_company_id uuid, p_customer_id uuid default null,
  p_from date default null, p_to date default null, p_status text default 'all',
  p_search text default '', p_page integer default 1,p_page_size integer default 25
) returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare v_result jsonb; v_cut date := coalesce(p_to,(now() at time zone 'America/Argentina/Buenos_Aires')::date);
begin
  if auth.uid() is null or not public.is_company_member(auth.uid(),p_company_id)
    or not public.has_company_permission(auth.uid(),p_company_id,'customers.view') then
    raise exception using errcode='42501',message='No tenés acceso a la cuenta corriente';
  end if;
  if p_status not in ('all','pending','partial','paid','overdue','payment','adjustment') or
     p_page<1 or p_page_size not between 1 and 100 or (p_from is not null and p_from>v_cut) then
    raise exception 'Filtros inválidos';
  end if;
  if p_customer_id is not null and not exists(select 1 from public.customers c where c.id=p_customer_id and c.company_id=p_company_id and not c.is_occasional) then
    raise exception using errcode='42501',message='Cliente no disponible';
  end if;
  with entries as (
    select e.id,e.company_id,e.customer_id,c.name as customer_name,c.account_due_days as customer_account_due_days,
      e.entry_type,e.origin_type,e.origin_id,e.document_id,e.cash_sale_id,e.amount,e.business_date,
      e.created_at,e.created_by,e.description,e.notes,e.metadata,
      case when d.id is not null then jsonb_build_object('id',d.id,'doc_type',d.doc_type,'point_of_sale',d.point_of_sale,
        'document_number',d.document_number,'external_invoice_number',d.external_invoice_number,'issue_date',d.issue_date) end as document,
      case when cs.id is not null then jsonb_build_object('id',cs.id,'receipt_kind',cs.receipt_kind,
        'receipt_reference',cs.receipt_reference,'business_date',cs.business_date) end as "cashSale",
      coalesce(
        case when d.id is not null and nullif(btrim(d.external_invoice_number),'') is not null then 'Factura '||btrim(d.external_invoice_number)
          when d.id is not null and d.point_of_sale is not null and d.document_number is not null then d.doc_type::text||' '||lpad(d.point_of_sale::text,4,'0')||'-'||lpad(d.document_number::text,8,'0') end,
        nullif(btrim(e.metadata->>'reference_number'),''),nullif(btrim(e.metadata->>'reference'),''),
        nullif(btrim(e.metadata->>'receipt_reference'),''),nullif(btrim(cs.receipt_reference),''),
        case when e.origin_type='MANUAL' then 'Cobro manual' else e.origin_id::text end
      ) as reference,
      case e.origin_type when 'DOCUMENT' then 'Documento' when 'CASH_SALE' then 'Caja' else 'Manual' end as origin_label,
      case when e.entry_type='DEBIT' then e.amount else 0 end as debit,
      case when e.entry_type='CREDIT' then e.amount else 0 end as credit,
      coalesce(d.issue_date, e.business_date) as start_date
    from public.customer_account_entries e
    join public.customers c on c.id=e.customer_id and c.company_id=e.company_id and not c.is_occasional
    -- Only FK-proven visible sources; never infer a document from an invoice number.
    left join public.documents d on d.id=e.document_id and d.company_id=e.company_id and d.customer_id=e.customer_id
    left join public.cash_sales cs on cs.id=e.cash_sale_id and cs.company_id=e.company_id and cs.customer_id=e.customer_id
    where e.company_id=p_company_id and (p_customer_id is null or e.customer_id=p_customer_id) and e.business_date<=v_cut
  ), reversal_candidates as (
    -- Only an explicit, same-customer, same-amount opposite ledger pair can
    -- cancel the allocation. The raw debit and credit remain in the audit trail.
    select e.id as original_id,r.id as reversal_id,count(*) over(partition by e.id) as matches
      from entries r join entries e on r.metadata->>'reverses_entry_id'=e.id::text
        and r.company_id=e.company_id and r.customer_id=e.customer_id and r.amount=e.amount
        and r.entry_type<>e.entry_type and r.created_at>=e.created_at and r.id<>e.id
      where not (e.metadata ? 'reverses_entry_id')
  ), neutralized as (
    select original_id as id from reversal_candidates where matches=1
    union select reversal_id from reversal_candidates where matches=1
  ), active_entries as (
    select e.*,n.id is not null as reversed,
      case when n.id is null then e.debit else 0 end as allocation_debit,
      case when n.id is null then e.credit else 0 end as allocation_credit
      from entries e left join neutralized n on n.id=e.id
  ), linked_credit_candidates as (
    -- A return credit is not a general payment. Match the explicit source
    -- snapshots only to a unique real, active debit of the same customer.
    select cr.id as credit_id, db.id as debit_id, cr.allocation_credit as amount,
      count(*) over(partition by cr.id) as matches
    from active_entries cr join active_entries db on db.company_id=cr.company_id
      and db.customer_id=cr.customer_id and db.allocation_debit>0
      and not (db.metadata ? 'reverses_entry_id')
      and ((db.origin_type='DOCUMENT' and db.document_id=db.origin_id
            and cr.metadata->>'origin_document_id'=db.origin_id::text)
        or (db.origin_type='CASH_SALE' and db.cash_sale_id=db.origin_id
            and cr.metadata->>'origin_cash_sale_id'=db.origin_id::text))
    where cr.allocation_credit>0 and cr.origin_type='DOCUMENT'
      and cr.document_id=cr.origin_id
      and (cr.metadata->>'source'='remito_return_workflow'
        or (cr.metadata->>'source'='issue_document' and cr.document->>'doc_type'='REMITO_DEVOLUCION'))
  ), linked_credits as (
    select debit_id,sum(amount) as amount from linked_credit_candidates
      where matches=1 group by debit_id
  ), allocation_inputs as (
    select e.*,
      greatest(e.allocation_debit-coalesce(l.amount,0),0) as fifo_debit,
      least(e.allocation_debit,coalesce(l.amount,0)) as linked_applied,
      case when e.origin_type='MANUAL' then e.allocation_credit else 0 end as fifo_credit
      from active_entries e left join linked_credits l on l.debit_id=e.id
  ), ordered as (
    select *,
      sum(debit-credit) over (partition by customer_id order by business_date,created_at,id rows unbounded preceding) as running_balance,
      sum(fifo_credit) over (partition by customer_id) as all_credits,
      greatest(sum(allocation_credit-fifo_credit-linked_applied) over (partition by customer_id),0) as unallocated_amount,
      coalesce(sum(fifo_debit) over (partition by customer_id order by business_date,created_at,id rows between unbounded preceding and 1 preceding),0) as prior_debits,
      case when entry_type='DEBIT' and not reversed and not (metadata ? 'reverses_entry_id') then public.account_confirmed_due_date(metadata,start_date) end as confirmed_due
    from allocation_inputs
  ), computed as (
    select *,
      greatest(fifo_debit - greatest(least(fifo_debit,all_credits-prior_debits),0),0) as outstanding,
      unallocated_amount>0 as allocation_uncertain,
      case when entry_type='DEBIT' and not reversed and not (metadata ? 'reverses_entry_id') then coalesce(confirmed_due,start_date+coalesce(customer_account_due_days,30)) end as due_date,
      case when entry_type='DEBIT' and confirmed_due is not null then 'confirmed'
        when entry_type='DEBIT' and not reversed then 'estimated' else null end as due_kind
    from ordered
  ), rows as (
    select *,
     case when reversed or metadata ? 'reverses_entry_id' or (entry_type='CREDIT' and origin_type<>'MANUAL') then 'adjustment'
       when entry_type='CREDIT' then 'payment' when outstanding<=0 then 'paid'
       when not allocation_uncertain and confirmed_due<v_cut then 'overdue' when outstanding<debit then 'partial'
       else 'pending' end as status
    from computed
  ), reconciliation_customers as (
    select customer_id,max(customer_name) as customer_name,max(unallocated_amount) as amount,
      sum(outstanding) as uncertain_debt from rows where allocation_uncertain group by customer_id
  ), filtered as (
    select * from rows where (p_from is null or business_date>=p_from)
      and (p_status='all' or status=p_status)
      and strpos(lower(concat_ws(' ',customer_name,reference,description,notes,origin_label)),lower(btrim(coalesce(p_search,''))))>0
  ), page as (
    select * from filtered order by business_date desc,created_at desc,id desc limit p_page_size offset ((p_page-1)::bigint*p_page_size)
  )
  select jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(p)-'all_credits'-'prior_debits'-'confirmed_due'-'start_date'-'allocation_debit'-'allocation_credit'-'fifo_debit'-'fifo_credit'-'linked_applied'-'unallocated_amount' order by business_date desc,created_at desc,id desc) from page p),'[]'),
    'total',(select count(*) from filtered),
    'summary',(select jsonb_build_object(
      'balance',coalesce(sum(debit-credit),0),
      'unallocatedAdjustments',coalesce((select sum(amount) from reconciliation_customers),0),
      'uncertainDebt',coalesce((select sum(uncertain_debt) from reconciliation_customers),0),
      'reconciliationCustomers',(select count(*) from reconciliation_customers),
      'reconciliationCases',coalesce((select jsonb_agg(to_jsonb(r) order by r.customer_name,r.customer_id)
        from (select * from reconciliation_customers order by customer_name,customer_id limit 10) r),'[]'::jsonb),
      'overdueDebt',coalesce(sum(outstanding) filter(where status='overdue'),0),
      'notDueDebt',coalesce(sum(outstanding) filter(where not allocation_uncertain and due_kind='confirmed' and status<>'overdue'),0),
      'estimatedDebt',coalesce(sum(outstanding) filter(where not allocation_uncertain and due_kind='estimated'),0),
      'periodPayments',coalesce(sum(credit) filter(where status='payment' and (p_from is null or business_date>=p_from)),0),
      'movementsCount',count(*) filter(where p_from is null or business_date>=p_from)
    ) from rows),
    'filteredSummary',(select jsonb_build_object('debit',coalesce(sum(debit),0),'credit',coalesce(sum(credit),0),'outstanding',coalesce(sum(outstanding),0)) from filtered)
  ) into v_result;
  return v_result;
end;
$$;

-- Freeze only a term explicitly recorded on the originating commercial
-- document, not the customer's mutable profile or an assumed 30 days.
create or replace function public.freeze_account_due_metadata() returns trigger language plpgsql
security definer set search_path=public,pg_temp as $$
declare v_terms text; v_start date; v_days integer;
begin
  if new.entry_type<>'DEBIT' or new.metadata ? 'reverses_entry_id' or new.metadata ? 'due_date' or new.metadata ? 'payment_term_days' then return new; end if;
  select d.payment_terms,d.issue_date into v_terms,v_start
  from public.documents d where d.company_id=new.company_id and d.customer_id=new.customer_id and
    d.id=coalesce(new.document_id,(select cs.document_id from public.cash_sales cs
        where cs.id=new.cash_sale_id and cs.company_id=new.company_id and cs.customer_id=new.customer_id));
  if v_terms ~ '^[0-9]{1,4} días$' then
    v_days:=split_part(v_terms,' ',1)::integer;
    if v_days between 1 and 3650 and v_start is not null then
      new.metadata:=coalesce(new.metadata,'{}'::jsonb)||jsonb_build_object(
       'payment_term_days',v_days,'due_date',(v_start+v_days)::text,'due_source','document_payment_terms');
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.freeze_account_due_metadata() from public,anon,authenticated;
drop trigger if exists trg_freeze_account_due_metadata on public.customer_account_entries;
create trigger trg_freeze_account_due_metadata before insert on public.customer_account_entries
for each row execute function public.freeze_account_due_metadata();

-- Detail-oriented operational alerts. Count full categories, return only a small
-- actionable preview; product+list pairs are labeled rather than counted as items.
create or replace function public.operational_workspace_alerts(p_company_id uuid)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare v_result jsonb; v_overdue jsonb:='{}'; v_actor uuid:=auth.uid();
  v_stock boolean; v_prices boolean; v_cash boolean; v_customers boolean;
begin
  if v_actor is null or not public.is_company_member(v_actor,p_company_id) then
    raise exception using errcode='42501',message='No tenés acceso a alertas de esta empresa';
  end if;
  v_stock:=public.has_company_permission(v_actor,p_company_id,'stock.view');
  v_prices:=public.has_company_permission(v_actor,p_company_id,'price_lists.view');
  v_cash:=public.has_company_permission(v_actor,p_company_id,'cash.view');
  v_customers:=public.has_company_permission(v_actor,p_company_id,'customers.view');
  if v_customers then
    v_overdue:=public.customer_account_statement_page(p_company_id,null,null,null,'overdue','',1,10);
  end if;
  with levels as (
    select item_id,sum(case when type='OUT' then -quantity else quantity end)::numeric as quantity
    from public.stock_movements where v_stock and company_id=p_company_id group by item_id
  ), inventory as (
    select i.id,i.name,i.sku,i.demand_profile,coalesce(l.quantity,0) as quantity,
      coalesce(b.base_cost,0) as base_cost
    from public.items i left join levels l on l.item_id=i.id
    left join public.item_pricing_base b on b.company_id=i.company_id and b.item_id=i.id and v_prices
    where v_stock and i.company_id=p_company_id and i.is_active
  ), problems as (
    select 'stock-negative' as category,id::text as id,name as label,quantity::text||' de existencia' as detail,
      '/stock?tab=current&itemId='||id::text as href from inventory where quantity<0
    union all
    select 'stock-low',id::text,name,quantity::text||' de existencia','/stock?tab=current&itemId='||id::text
      from inventory where quantity>0 and ((demand_profile='HIGH' and quantity<15) or (demand_profile='MEDIUM' and quantity<5) or quantity<2)
    union all
    select 'missing-cost',id::text,name,'Costo base sin definir','/price-lists?tab=base&itemId='||id::text
      from inventory where v_prices and quantity>0 and base_cost<=0
    union all
    select 'pending-prices',pi.price_list_id::text||':'||pi.item_id::text,coalesce(i.name,'Producto de lista'),l.name,
      '/price-lists?tab=lists&listId='||pi.price_list_id::text
      from public.price_list_items pi join public.price_lists l on l.id=pi.price_list_id and l.company_id=pi.company_id
      left join public.items i on i.id=pi.item_id and i.company_id=pi.company_id
      where v_prices and pi.company_id=p_company_id and pi.is_active and pi.needs_recalculation
    union all
    select 'pending-receipts',s.id::text,coalesce(nullif(s.receipt_reference,''),nullif(s.customer_name_snapshot,''),'Venta de caja'),
      s.business_date::text,'/cash?date='||s.business_date::text||'&tab=day&status=PENDIENTE_COMPROBANTE'
      from public.cash_sales s where v_cash and s.company_id=p_company_id and s.status='PENDIENTE_COMPROBANTE'
  ), ranked as (
    select *,row_number() over(partition by category order by label,id) as rn from problems
  ), groups as (
    select category as key,count(*) as count,jsonb_agg(jsonb_build_object('id',id,'label',label,'detail',detail,'href',href)
        order by rn) filter(where rn<=10) as cases from ranked group by category
    union all
    select 'overdue-confirmed',coalesce((v_overdue->>'total')::bigint,0),
      coalesce((select jsonb_agg(jsonb_build_object('id',r->>'id','label',r->>'customer_name',
        'detail',(r->>'reference')||' · vence '||(r->>'due_date'),
        'href','/customer-account?status=overdue&customerId='||(r->>'customer_id'))) from jsonb_array_elements(coalesce(v_overdue->'rows','[]')) r),'[]')
      where v_customers and coalesce((v_overdue->>'total')::bigint,0)>0
    union all
    select 'account-reconciliation',coalesce((v_overdue->'summary'->>'reconciliationCustomers')::bigint,0),
      coalesce((select jsonb_agg(jsonb_build_object('id',r->>'customer_id','label',r->>'customer_name',
        'detail','Ajustes sin imputar: requiere conciliación',
        'href','/customer-account?customerId='||(r->>'customer_id'))) from jsonb_array_elements(coalesce(v_overdue->'summary'->'reconciliationCases','[]')) r),'[]')
      where v_customers and coalesce((v_overdue->'summary'->>'reconciliationCustomers')::bigint,0)>0
  ) select coalesce(jsonb_agg(to_jsonb(g) order by key),'[]') into v_result from groups g;
  return v_result;
end;
$$;
revoke all on function public.operational_workspace_alerts(uuid) from public,anon;
grant execute on function public.operational_workspace_alerts(uuid) to authenticated;

-- Idempotent manual CREDIT, without entering Caja or changing FIFO rules.
create or replace function public.register_customer_account_credit_once(
 p_company_id uuid,p_customer_id uuid,p_request_id uuid,p_amount numeric,
 p_business_date date,p_description text,p_notes text default null
) returns public.customer_account_entries language plpgsql security definer
set search_path=public,pg_temp as $$
declare v_actor uuid:=auth.uid(); v_existing public.customer_account_entries%rowtype;
  v_description text:=coalesce(nullif(btrim(p_description),''),'Cobro manual de cuenta corriente');
begin
  if v_actor is null or not public.is_company_member(v_actor,p_company_id)
    or not public.has_company_permission(v_actor,p_company_id,'customers.edit') then
    raise exception using errcode='42501',message='No tenés permiso para registrar cobros';
  end if;
  if p_request_id is null or p_business_date is null or p_amount is null or p_amount<=0
    or p_amount <> round(p_amount,2) then raise exception 'Importe o fecha inválidos'; end if;
  if not exists(select 1 from public.customers where id=p_customer_id and company_id=p_company_id and not is_occasional) then
    raise exception 'Cliente no disponible';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_request_id::text,0));
  select * into v_existing from public.customer_account_entries where company_id=p_company_id and origin_type='MANUAL' and origin_id=p_request_id and entry_type='CREDIT';
  if found then
    if v_existing.customer_id<>p_customer_id or v_existing.amount<>p_amount or v_existing.business_date<>p_business_date
      or v_existing.description<>v_description or v_existing.notes is distinct from nullif(btrim(p_notes),'') then
      raise exception 'Referencia de cobro ya utilizada con otros datos';
    end if;
    return v_existing;
  end if;
  return public.record_customer_account_entry(p_company_id,p_customer_id,'CREDIT','MANUAL',p_request_id,p_amount,
    v_description,p_business_date,nullif(btrim(p_notes),''),jsonb_build_object('kind','manual_credit','source','customers-ui','request_id',p_request_id),null,null);
end;
$$;
revoke all on function public.register_customer_account_credit_once(uuid,uuid,uuid,numeric,date,text,text) from public,anon;
grant execute on function public.register_customer_account_credit_once(uuid,uuid,uuid,numeric,date,text,text) to authenticated;

revoke all on function public.account_confirmed_due_date(jsonb,date) from public,anon;
revoke all on function public.customer_workspace_page(uuid,text,text,integer,integer) from public,anon;
revoke all on function public.customer_workspace_archive(uuid,uuid,boolean) from public,anon;
revoke all on function public.customer_account_statement_page(uuid,uuid,date,date,text,text,integer,integer) from public,anon;
grant execute on function public.account_confirmed_due_date(jsonb,date),public.customer_workspace_page(uuid,text,text,integer,integer),
  public.customer_workspace_archive(uuid,uuid,boolean),public.customer_account_statement_page(uuid,uuid,date,date,text,text,integer,integer) to authenticated;
commit;
