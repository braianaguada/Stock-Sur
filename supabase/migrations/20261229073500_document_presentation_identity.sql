-- Optional institutional slogan: new companies start without an invented header.
-- Existing stored text is deliberately not rewritten.
alter table public.company_settings alter column document_tagline drop default;

-- Public links return an explicit commercial presentation, never internal destinations,
-- customer identifiers, private cost/pricing snapshots, or newly added document columns.
create or replace function public.get_public_document_payload(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_link public.document_share_links%rowtype;
  v_payload jsonb;
begin
  select * into v_link from public.document_share_links where token = p_token;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if not v_link.enabled then return jsonb_build_object('status', 'revoked'); end if;
  if v_link.expires_at is not null and v_link.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;

  select jsonb_build_object(
    'status', 'ok',
    'registered_customer', d.customer_id is not null,
    'document', jsonb_build_object(
      'doc_type', d.doc_type, 'status', d.status, 'point_of_sale', d.point_of_sale,
      'document_number', d.document_number, 'issue_date', d.issue_date,
      'customer_name', d.customer_name, 'customer_tax_id', d.customer_tax_id,
      'customer_tax_condition', d.customer_tax_condition, 'customer_kind', d.customer_kind,
      'payment_terms', d.payment_terms, 'delivery_address', d.delivery_address,
      'salesperson', d.salesperson, 'valid_until', d.valid_until,
      'source_document_type', d.source_document_type,
      'source_document_number_snapshot', d.source_document_number_snapshot,
      'external_invoice_number', d.external_invoice_number, 'external_invoice_date', d.external_invoice_date,
      'external_invoice_status', d.external_invoice_status, 'notes', d.notes,
      'subtotal', d.subtotal, 'tax_total', d.tax_total, 'total', d.total
    ),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'line_order', l.line_order, 'sku_snapshot', l.sku_snapshot, 'description', l.description,
        'quantity', l.quantity, 'unit', l.unit, 'unit_price', l.unit_price, 'line_total', l.line_total
      ) order by l.line_order)
      from public.document_lines l where l.document_id = d.id
    ), '[]'::jsonb),
    'technician_name', t.name,
    'company', jsonb_build_object(
      'app_name', cs.app_name, 'legal_name', cs.legal_name, 'tax_id', cs.tax_id,
      'address', cs.address, 'phone', cs.phone, 'whatsapp', cs.whatsapp, 'email', cs.email,
      'logo_url', cs.logo_url, 'document_tagline', cs.document_tagline, 'document_footer', cs.document_footer,
      'primary_color', cs.primary_color, 'secondary_color', cs.secondary_color, 'accent_color', cs.accent_color
    )
  ) into v_payload
  from public.documents d
  left join public.technicians t on t.id = d.technician_id and t.company_id = d.company_id
  left join public.company_settings cs on cs.company_id = d.company_id
  where d.id = v_link.document_id and d.company_id = v_link.company_id
    and d.customer_kind is distinct from 'INTERNO'
    and d.internal_remito_type is distinct from 'MATERIALES_TRABAJO'
    and not exists (
      select 1 from public.work_material_withdrawals w
      where w.company_id = d.company_id and w.document_id in (d.id, d.origin_document_id)
    )
    and not exists (
      select 1 from public.documents origin
      where origin.company_id = d.company_id and origin.id = d.origin_document_id
        and (origin.customer_kind = 'INTERNO' or origin.internal_remito_type = 'MATERIALES_TRABAJO')
    );
  if v_payload is null then return jsonb_build_object('status', 'not_found'); end if;

  update public.document_share_links set last_accessed_at = now() where id = v_link.id;
  return v_payload;
end;
$$;

grant execute on function public.get_public_document_payload(text) to anon, authenticated;
