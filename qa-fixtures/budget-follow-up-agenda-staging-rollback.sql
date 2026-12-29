-- Must run inside the explicit rollback transaction only, after candidate SQL.
do $$
declare c uuid:=current_setting('qa.company')::uuid; a uuid:=current_setting('qa.actor')::uuid;
r uuid:=current_setting('qa.readonly_actor')::uuid; other_company uuid:=current_setting('qa.other_company')::uuid;
begin
  if not exists(select 1 from public.companies where id=c and status='ACTIVE' and (name||' '||coalesce(slug,''))~*'(qa|test|sintet|sandbox)')
    or not exists(select 1 from public.companies where id=other_company and status='ACTIVE' and (name||' '||coalesce(slug,''))~*'(qa|test|sintet|sandbox)')
    or c=other_company or coalesce(public.is_company_member(a,other_company),false) then raise exception 'Empresas QA separadas y explícitas requeridas'; end if;
  if not coalesce(public.is_company_member(a,c),false) or not coalesce(public.has_company_permission(a,c,'documents.view'),false)
    or not coalesce(public.has_company_permission(a,c,'documents.create'),false) or not coalesce(public.has_company_permission(a,c,'documents.edit'),false)
    or not coalesce(public.is_company_member(r,c),false) or not coalesce(public.has_company_permission(r,c,'documents.view'),false)
    or coalesce(public.has_company_permission(r,c,'documents.edit'),false) then raise exception 'Permisos QA inválidos'; end if;
  perform set_config('qa.before_stock',(select count(*)::text from public.stock_movements where company_id=c),true);
  perform set_config('qa.before_cash',(select count(*)::text from public.cash_sales where company_id=c),true);
  perform set_config('qa.before_agenda',(select count(*)::text from public.budget_follow_ups where company_id=c),true);
end; $$;

set local role authenticated;
do $$
declare c uuid:=current_setting('qa.company')::uuid; a uuid:=current_setting('qa.actor')::uuid;
q uuid; req uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid(); row1 jsonb; row2 jsonb; before_doc jsonb;
today date:=timezone('America/Argentina/Buenos_Aires',now())::date; blocked boolean:=false;
h jsonb:=jsonb_build_object('doc_type','PRESUPUESTO','point_of_sale',1,'customer_kind','GENERAL',
    'customer_name','QA seguimiento sintético rollback','payment_terms','Contado','subtotal',100,'tax_total',21,'total',121);
l jsonb:=jsonb_build_array(jsonb_build_object('description','QA producto ficticio','item_id',null,
    'quantity',1,'unit','un','unit_price',121,'line_total',121,'tax_pct',21,'pricing_mode','MANUAL_PRICE','suggested_unit_price',121));
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 if auth.uid() is distinct from a then raise exception 'Sesión QA no verificada'; end if;
 q:=public.save_document_draft_atomic(c,null,h,l);
 perform public.transition_document_status(q,'ENVIADO');
 select to_jsonb(d) into before_doc from public.documents d where id=q;
 row1:=public.save_budget_follow_up(c,q,req,null,'HIGH',today,'QA nota',false);
 if row1#>>'{followUp,contact_count}'<>'0' then raise exception 'Agendar no registra contacto'; end if;
 row2:=public.save_budget_follow_up(c,q,req2,(row1#>>'{followUp,updated_at}')::timestamptz,'HIGH',null,'QA contacto',true);
 if row2#>>'{followUp,contact_count}'<>'1' then raise exception 'Contacto no registrado'; end if;
 if (public.save_budget_follow_up(c,q,req2,(row1#>>'{followUp,updated_at}')::timestamptz,'HIGH',null,'QA contacto',true)->>'replayed')<>'true'
   or not public.budget_follow_up_request_applied(c,q,req2) then raise exception 'Recibo no idempotente'; end if;
 if (public.list_budget_follow_up_agenda(c,'QA seguimiento sintético rollback','PENDING',null,null,1,10,q)#>>'{selected,id}')<>q::text then raise exception 'Detalle de agenda incorrecto'; end if;
 if before_doc is distinct from (select to_jsonb(d) from public.documents d where id=q) then raise exception 'Agenda modificó documento'; end if;
 begin perform public.list_budget_follow_up_agenda(current_setting('qa.other_company')::uuid,'','ALL',null,null,1,10,null);
 exception when insufficient_privilege then blocked:=true; end;
 if not blocked then raise exception 'Cruce de empresa no bloqueado'; end if;
 perform set_config('qa.budget',q::text,true);
 perform set_config('qa.request',req2::text,true);
end; $$;

do $$
declare c uuid:=current_setting('qa.company')::uuid; r uuid:=current_setting('qa.readonly_actor')::uuid;
q uuid:=current_setting('qa.budget')::uuid; blocked boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',r::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',r,'role','authenticated')::text,true);
 if (public.list_budget_follow_up_agenda(c,'','ALL',null,null,1,10,q)->>'can_edit')<>'false' then raise exception 'Lector aparece habilitado'; end if;
 begin perform public.save_budget_follow_up(c,q,gen_random_uuid(),null,'NORMAL',null,'QA',true);
 exception when insufficient_privilege then blocked:=true; end;
 if not blocked then raise exception 'Lector no bloqueado'; end if;
end; $$;

reset role;
do $$ begin
 if (select count(*)::text from public.stock_movements where company_id=current_setting('qa.company')::uuid)<>current_setting('qa.before_stock')
  or (select count(*)::text from public.cash_sales where company_id=current_setting('qa.company')::uuid)<>current_setting('qa.before_cash')
  or (select count(*) from public.budget_follow_ups where company_id=current_setting('qa.company')::uuid)<>current_setting('qa.before_agenda')::bigint+1
  then raise exception 'Cambios fuera de agenda'; end if;
end; $$;
-- Enclosing command MUST finish with ROLLBACK.
