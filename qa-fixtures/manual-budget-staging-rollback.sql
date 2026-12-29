-- Body for manual-budget-staging-rollback.sh; requires an enclosing transaction
-- that installs both candidate function migrations and ends with ROLLBACK.
-- This is NOT a standalone script. Never run on production or a real company.
do $$
declare
  c uuid := current_setting('qa.company')::uuid;
  a uuid := current_setting('qa.actor')::uuid;
  ro uuid := current_setting('qa.readonly_actor')::uuid;
  pl uuid := current_setting('qa.list')::uuid;
  it uuid := current_setting('qa.item')::uuid;
  u text;
begin
  if not exists(select 1 from public.companies where id=c and status='ACTIVE'
    and (name || ' ' || coalesce(slug,'')) ~* '(qa|test|sintet|sandbox)') then
    raise exception 'Solo empresa de pruebas explicitamente identificada';
  end if;
  if not coalesce(public.is_company_member(a,c),false)
    or not coalesce(public.has_company_permission(a,c,'documents.create'),false)
    or not coalesce(public.has_company_permission(a,c,'documents.edit'),false)
    or not coalesce(public.has_company_permission(a,c,'documents.approve'),false) then
    raise exception 'Actor QA requiere permisos create edit approve';
  end if;
  if not coalesce(public.is_company_member(ro,c),false)
    or coalesce(public.has_company_permission(ro,c,'documents.create'),false)
    or coalesce(public.has_company_permission(ro,c,'documents.edit'),false)
    or coalesce(public.has_company_permission(ro,c,'documents.approve'),false) then
    raise exception 'Actor de solo lectura debe ser miembro sin permisos de escritura';
  end if;
  if not exists(select 1 from public.price_lists where id=pl and company_id=c)
    or not exists(select 1 from public.price_list_items pli where pli.company_id=c and pli.price_list_id=pl and pli.item_id=it and pli.is_active) then
    raise exception 'Lista/producto QA no disponible';
  end if;
  select public.normalize_sale_unit(unit) into u from public.items where id=it and company_id=c and is_active;
  if u is null or u not in ('un','kg','g','lt','ml','m','cm') then raise exception 'Unidad QA invalida'; end if;
  perform set_config('qa.unit',u,true);
  perform set_config('qa.stock_count',(select count(*)::text from public.stock_movements where company_id=c),true);
  perform set_config('qa.document_count',(select count(*)::text from public.documents where company_id=c),true);
end;
$$;

set local role authenticated;
do $$ begin
  perform set_config('request.jwt.claim.sub',current_setting('qa.actor'),true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.actor'),'role','authenticated')::text,true);
end $$;
do $$
declare
  c uuid := current_setting('qa.company')::uuid;
  a uuid := current_setting('qa.actor')::uuid;
  pl uuid := current_setting('qa.list')::uuid;
  it uuid := current_setting('qa.item')::uuid;
  u text := current_setting('qa.unit');
  pure_id uuid;
  mixed_id uuid;
  target_id uuid;
  manual_id uuid;
  before_lines jsonb;
  blocked boolean;
  ph jsonb := jsonb_build_object('doc_type','PRESUPUESTO','point_of_sale',1,'customer_kind','GENERAL',
    'customer_name','Cliente ocasional','payment_terms','Contado','notes','QA sintético rollback',
    'subtotal',100,'tax_total',21,'total',121);
  ml jsonb;
  cl jsonb;
  mh jsonb;
begin
  if auth.uid() is distinct from a then raise exception 'No se pudo establecer la sesión de prueba'; end if;
  ml:=jsonb_build_object('description','QA producto ficticio de internet','item_id',null,'quantity',1,'unit',u,
    'unit_price',121,'line_total',121,'tax_pct',21,'pricing_mode','MANUAL_PRICE','suggested_unit_price',121);
  cl:=ml||jsonb_build_object('item_id',it,'description','QA producto ficticio catalogo','pricing_mode','MANUAL_PRICE');
  mh:=ph||jsonb_build_object('price_list_id',pl,'subtotal',200,'tax_total',42,'total',242);
  pure_id:=public.save_document_draft_atomic(c,null,ph,jsonb_build_array(ml));
  mixed_id:=public.save_document_draft_atomic(c,null,mh,jsonb_build_array(ml,cl));
  if not exists(select 1 from public.documents where id=pure_id and price_list_id is null and total=121 and subtotal=100 and tax_total=21)
    or (select count(*) from public.document_lines where document_id=mixed_id)<>2 then
    raise exception 'Guardado manual o mixto inconsistente';
  end if;
  select jsonb_agg(to_jsonb(dl) order by dl.line_order) into before_lines from public.document_lines dl where document_id=mixed_id;
  blocked:=false;
  begin
    perform public.save_document_draft_atomic(c,mixed_id,mh||jsonb_build_object('total',243),jsonb_build_array(ml,cl));
  exception when others then blocked:=true;
  end;
  if not blocked or before_lines is distinct from (select jsonb_agg(to_jsonb(dl) order by dl.line_order) from public.document_lines dl where document_id=mixed_id) then
    raise exception 'Validacion/atomicidad de importe incorrectas';
  end if;
  blocked:=false;
  begin perform public.save_document_draft_atomic(c,null,ph,jsonb_build_array(ml||jsonb_build_object('tax_pct',10)));
  exception when others then blocked:=true; end;
  if not blocked then raise exception 'Tasa de IVA manual no bloqueada'; end if;
  blocked:=false;
  begin perform public.save_document_draft_atomic(c,null,ph||jsonb_build_object('doc_type','REMITO','price_list_id',pl),jsonb_build_array(ml));
  exception when others then blocked:=true; end;
  if not blocked then raise exception 'Remito manual no bloqueado'; end if;

  perform public.transition_document_status(pure_id,'ENVIADO');
  blocked:=false;
  begin perform public.approve_budget_create_remito(pure_id);
  exception when others then blocked:=true; end;
  if not blocked then raise exception 'Conversion sin catalogo no bloqueada'; end if;
  if not exists(select 1 from public.documents where id=pure_id and status='ENVIADO') then raise exception 'El fallo altero el presupuesto'; end if;

  select id into manual_id from public.document_lines where document_id=pure_id and item_id is null;
  select jsonb_agg(to_jsonb(dl) order by dl.line_order) into before_lines from public.document_lines dl where document_id=pure_id;
  target_id:=public.approve_budget_create_remito_with_links(c,pure_id,pl,jsonb_build_array(jsonb_build_object('line_id',manual_id,'item_id',it)));
  if target_id is distinct from public.approve_budget_create_remito_with_links(c,pure_id,pl,jsonb_build_array(jsonb_build_object('line_id',manual_id,'item_id',it)))
    or target_id is distinct from public.approve_budget_create_remito(pure_id) then raise exception 'Conversion no idempotente'; end if;
  if before_lines is distinct from (select jsonb_agg(to_jsonb(dl) order by dl.line_order) from public.document_lines dl where document_id=pure_id)
    or not exists(select 1 from public.documents where id=target_id and status='BORRADOR' and doc_type='REMITO' and source_document_id=pure_id and subtotal=100 and tax_total=21 and total=121)
    or not exists(select 1 from public.document_lines where document_id=target_id and item_id=it and quantity=1 and unit_price=121 and line_total=121 and tax_pct=21)
    then raise exception 'La conversion altero el origen o los importes'; end if;
  perform set_config('qa.pure',pure_id::text,true);
  perform set_config('qa.mixed',mixed_id::text,true);
end;
$$;

do $$ begin
  perform set_config('request.jwt.claim.sub',current_setting('qa.readonly_actor'),true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.readonly_actor'),'role','authenticated')::text,true);
end $$;
do $$
declare
  blocked boolean:=false;
  h jsonb;
  ls jsonb;
begin
  if auth.uid() is distinct from current_setting('qa.readonly_actor')::uuid then raise exception 'Sesion readonly no activa'; end if;
  select to_jsonb(d) into h from public.documents d where id=current_setting('qa.mixed')::uuid;
  select jsonb_agg(to_jsonb(dl)) into ls from public.document_lines dl where document_id=current_setting('qa.mixed')::uuid;
  if h is null or ls is null then raise exception 'Actor readonly sin permiso de lectura para confirmar fixture'; end if;
  begin
    perform public.save_document_draft_atomic(current_setting('qa.company')::uuid,current_setting('qa.mixed')::uuid,h,ls);
  exception when insufficient_privilege then blocked:=true;
  end;
  if not blocked then raise exception 'Permiso de escritura no bloqueado'; end if;
  blocked:=false;
  begin
    perform public.approve_budget_create_remito_with_links(current_setting('qa.company')::uuid,current_setting('qa.pure')::uuid,current_setting('qa.list')::uuid,'[]'::jsonb);
  exception when insufficient_privilege then blocked:=true;
  end;
  if not blocked then raise exception 'Permiso de conversion no bloqueado'; end if;
end;
$$;
reset role;
do $$
begin
  if (select count(*)::text from public.stock_movements where company_id=current_setting('qa.company')::uuid) <> current_setting('qa.stock_count') then
    raise exception 'Se generaron movimientos de stock antes de emitir';
  end if;
  if (select count(*) from public.documents where company_id=current_setting('qa.company')::uuid) <> current_setting('qa.document_count')::int+3 then
    raise exception 'Se crearon documentos inesperados';
  end if;
end;
$$;
select 'QA fixture: guardado manual/mixto, IVA, rollback, mapeo, idempotencia y stock PASS; se revertirá DDL y datos' as result;
