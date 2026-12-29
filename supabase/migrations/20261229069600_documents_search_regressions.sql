begin;

-- Search full authorized history, including displayed document numbers and immutable line snapshots.
create or replace function public.list_documents_page(
  p_company_id uuid, p_search text default '', p_type text default 'ALL',
  p_status text default 'ALL', p_customer_id uuid default null,
  p_technician_id uuid default null, p_date_from date default null,
  p_date_to date default null, p_page integer default 1, p_page_size integer default 10
)
returns jsonb language plpgsql stable security invoker
set search_path = public, pg_temp
as $$
declare
  v_search text := public.normalize_document_search(p_search);
  -- Numeric-only term is a complete document number, not a POS prefix.
  v_number numeric := case when v_search ~ '^[0-9]{1,10}$' then v_search::numeric end;
  v_pair text[] := regexp_match(v_search,
    '^(?:(presupuesto|remito|remito devolucion|devolucion)[ -]+)?([0-9]{1,10})[ ]*[-/][ ]*([0-9]{1,10})(?:[.]pdf)?$');
  v_cuit text := case when v_search ~ '^[0-9 .-]+$'
    and length(regexp_replace(v_search, '[^0-9]', '', 'g')) = 11
    then regexp_replace(v_search, '[^0-9]', '', 'g') end;
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_company_member(auth.uid(), p_company_id)
    or not public.has_company_permission(auth.uid(), p_company_id, 'documents.view')
    or not exists (select 1 from public.companies where id = p_company_id and status = 'ACTIVE') then
    raise exception 'Sin permiso para consultar documentos de esta empresa' using errcode = '42501';
  end if;
  if p_page is null or p_page < 1 or p_page_size is null or p_page_size not between 1 and 200
    or (p_date_from is not null and p_date_to is not null and p_date_from > p_date_to) then
    raise exception 'Pagina, cantidad o rango de fechas invalido' using errcode = '22023';
  end if;

  with filtered as not materialized (
    select d.* from public.documents d
    where d.company_id = p_company_id
      and (p_type = 'ALL' or d.doc_type::text = p_type)
      and (p_status = 'ALL' or d.status::text = p_status)
      and (p_customer_id is null or d.customer_id = p_customer_id)
      and (p_technician_id is null or d.technician_id = p_technician_id)
      and (p_date_from is null or d.issue_date >= p_date_from)
      and (p_date_to is null or d.issue_date <= p_date_to)
      and (v_search = ''
        or strpos(public.normalize_document_search(concat_ws(' ',
          nullif(d.customer_name, ''), nullif(d.customer_tax_id, ''), nullif(d.external_invoice_number, ''),
          nullif(d.salesperson, ''), nullif(d.payment_terms, ''), nullif(d.delivery_address, ''),
          nullif(d.notes, ''), nullif(d.source_document_number_snapshot, ''),
          case when d.customer_id is null and d.customer_kind <> 'INTERNO' then 'Consumidor Final Cliente ocasional'
            when d.customer_kind = 'INTERNO' then 'Personal interno' end,
          d.doc_type::text, replace(d.doc_type::text, '_', ' '), d.status::text, d.document_number::text,
          case when d.document_number is not null then
            lpad(d.document_number::text, greatest(8,length(d.document_number::text)), '0') end)), v_search) > 0
        or (v_number is not null and d.document_number = v_number)
        or (v_pair is not null and d.point_of_sale = v_pair[2]::numeric
          and d.document_number = v_pair[3]::numeric
          and (v_pair[1] is null or case d.doc_type::text
            when 'PRESUPUESTO' then v_pair[1] = 'presupuesto'
            when 'REMITO' then v_pair[1] = 'remito'
            when 'REMITO_DEVOLUCION' then v_pair[1] in ('remito devolucion','devolucion')
            else false end))
        or (v_cuit is not null and regexp_replace(coalesce(d.customer_tax_id,''), '[^0-9]', '', 'g') = v_cuit)
        or exists (select 1 from public.technicians t where t.id = d.technician_id
          and t.company_id = d.company_id and strpos(public.normalize_document_search(t.name), v_search) > 0)
        or exists (select 1 from public.document_lines l where l.document_id = d.id
          and strpos(public.normalize_document_search(concat_ws(' ',l.sku_snapshot,l.description)), v_search) > 0)
      )
  ), totals as (select count(*) as total from filtered), paging as (
    select total, least(p_page::bigint, greatest(1::bigint, (total + p_page_size - 1) / p_page_size)) as page
    from totals
  )
  select jsonb_build_object('total', paging.total, 'page', paging.page,
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc, r.id desc)
      from (select * from filtered order by created_at desc, id desc
        limit p_page_size offset ((paging.page - 1) * p_page_size)) r), '[]'::jsonb))
  into v_result from paging;
  return v_result;
end;
$$;

commit;
