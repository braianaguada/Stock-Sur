-- Synthetic-only fixture; execute after 076350 inside a rollback transaction.
create temporary table qa_service_math_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_service_math_ids(k) values ('company'),('other'),('actor'),('editor'),('member'),('edit_member'),('customer'),('outside_customer');
create function pg_temp.qsvc_math(p text) returns uuid language sql stable as $$select id from qa_service_math_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-service-math-'||id||'@example.invalid','{"full_name":"QA Service Math"}','authenticated','authenticated' from qa_service_math_ids where k in ('actor','editor');
select set_config('request.jwt.claim.sub',pg_temp.qsvc_math('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qsvc_math('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) select id,'QA Service '||k,'qa-service-math-'||id,'ACTIVE',pg_temp.qsvc_math('actor') from qa_service_math_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values
 (pg_temp.qsvc_math('member'),pg_temp.qsvc_math('actor'),pg_temp.qsvc_math('company'),'ACTIVE'),
 (pg_temp.qsvc_math('edit_member'),pg_temp.qsvc_math('editor'),pg_temp.qsvc_math('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qsvc_math('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qsvc_math('edit_member'),id,'ALLOW' from public.permissions where code in ('documents.create','documents.edit','documents.view','customers.view');
insert into public.customers(id,company_id,name,is_occasional,created_by) values
 (pg_temp.qsvc_math('customer'),pg_temp.qsvc_math('company'),'QA Cliente',false,pg_temp.qsvc_math('actor')),
 (pg_temp.qsvc_math('outside_customer'),pg_temp.qsvc_math('other'),'QA Externo',false,pg_temp.qsvc_math('actor'));
grant select on qa_service_math_ids to authenticated;
grant execute on function pg_temp.qsvc_math(text) to authenticated;
create function pg_temp.qsvc_save(p_customer uuid,p_status public.service_document_status,p_lines jsonb,p_currency text default 'ARS',p_rate numeric default null,p_tax numeric default 21,p_doc uuid default null)
returns public.service_documents language sql security invoker as $$
 select public.save_service_document_with_sections(p_doc,pg_temp.qsvc_math('company'),p_customer,p_status,'QA',current_date,null,null,null,null,null,null,p_currency,p_lines,p_exchange_rate=>p_rate,p_include_tax=>true,p_tax_rate=>p_tax)
$$;
grant execute on function pg_temp.qsvc_save(uuid,public.service_document_status,jsonb,text,numeric,numeric,uuid) to authenticated;
set local role authenticated;
do $$
declare doc public.service_documents; lines jsonb; ordinary jsonb; blocked boolean;
begin
 lines:='[{"description":"Sin cargo","quantity":2,"unit":"un","unit_price":0,"line_total":0,"line_type":"ITEM"},{"description":"Trabajo","quantity":1.005,"unit":"un","unit_price":10,"line_total":10.05,"line_type":"ITEM"},{"description":"Título","line_type":"TITLE","line_total":0},{"description":"Legado sin cantidad/precio","line_total":15,"line_type":"ITEM"}]';
 ordinary:=lines-3;
 blocked:=false;begin perform pg_temp.qsvc_save(pg_temp.qsvc_math('customer'),'DRAFT',lines);exception when invalid_parameter_value then blocked:=true;end;
 if not blocked then raise exception 'QA importe legado nuevo sin cantidad/precio permitido';end if;
 doc:=pg_temp.qsvc_save(pg_temp.qsvc_math('customer'),'DRAFT',ordinary);
 -- Seed the shape of a genuinely pre-existing imported legacy row, not via
 -- the hardened RPC. Its exact unchanged row remains editable.
 insert into public.service_document_lines(document_id,description,quantity,unit,unit_price,line_total,sort_order,line_type)
 values(doc.id,'Legado sin cantidad/precio',null,null,null,15,4,'ITEM');
 doc:=pg_temp.qsvc_save(pg_temp.qsvc_math('customer'),'DRAFT',lines,'ARS',null,21,doc.id);
 blocked:=false;begin perform pg_temp.qsvc_save(pg_temp.qsvc_math('customer'),'DRAFT',lines||jsonb_build_array(lines->3),'ARS',null,21,doc.id);exception when invalid_parameter_value then blocked:=true;end;
 if not blocked then raise exception 'QA duplicación de una sola línea histórica permitida';end if;
 if doc.subtotal<>25.05 or doc.tax_total<>5.26 or doc.total<>30.31 or doc.status<>'DRAFT' then raise exception 'QA servicio total/IVA incorrecto %',doc.id;end if;
 if not exists(select 1 from public.service_document_lines where document_id=doc.id and description='Sin cargo' and unit_price=0 and line_total=0)
 or not exists(select 1 from public.service_document_lines where document_id=doc.id and description='Legado sin cantidad/precio' and quantity is null and unit_price is null and line_total=15)
 then raise exception 'QA líneas zero/fallback incorrectas';end if;
 blocked:=false;begin perform pg_temp.qsvc_save(pg_temp.qsvc_math('customer'),'DRAFT','[{"description":"Stale","quantity":2,"unit_price":0,"line_total":300}]');exception when invalid_parameter_value then blocked:=true;end;
 if not blocked then raise exception 'QA importe viejo con cero no bloqueado';end if;
 blocked:=false;begin perform pg_temp.qsvc_save(pg_temp.qsvc_math('customer'),'DRAFT',lines,'USD',-10);exception when invalid_parameter_value then blocked:=true;end;
 if not blocked then raise exception 'QA FX negativo no bloqueado';end if;
 blocked:=false;begin perform pg_temp.qsvc_save(pg_temp.qsvc_math('customer'),'DRAFT',lines,'ARS',null,101);exception when invalid_parameter_value then blocked:=true;end;
 if not blocked then raise exception 'QA IVA inválido no bloqueado';end if;
 blocked:=false;begin perform pg_temp.qsvc_save(pg_temp.qsvc_math('outside_customer'),'DRAFT',lines);exception when check_violation then blocked:=true;end;
 if not blocked then raise exception 'QA cliente otra empresa no bloqueado';end if;
 if (select count(*) from public.service_documents where company_id=pg_temp.qsvc_math('company'))<>1 then raise exception 'QA escrituras inesperadas';end if;
 doc:=pg_temp.qsvc_save(pg_temp.qsvc_math('customer'),'SENT',lines,'ARS',null,21,doc.id);
 if doc.status<>'SENT' or doc.total<>30.31 then raise exception 'QA emisión autorizada incorrecta';end if;
end $$;
do $$begin
 perform set_config('request.jwt.claim.sub',pg_temp.qsvc_math('editor')::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qsvc_math('editor'),'role','authenticated')::text,true);
end $$;
do $$
declare blocked boolean:=false; doc public.service_documents;
begin
 doc:=pg_temp.qsvc_save(pg_temp.qsvc_math('customer'),'DRAFT','[{"description":"QA editor","quantity":1,"unit_price":10,"line_total":10}]');
 if doc.status<>'DRAFT' then raise exception 'QA editor draft failed';end if;
 begin
  perform public.save_service_document(null,pg_temp.qsvc_math('company'),pg_temp.qsvc_math('customer'),'APPROVED','QA intento',current_date,null,null,null,null,null,null,'ARS','[{"description":"QA intento","quantity":1,"unit_price":10,"line_total":10}]');
 exception when others then blocked:=true;end;
 if not blocked then raise exception 'QA bypass estado directo permitido';end if;
 if (select count(*) from public.service_documents where company_id=pg_temp.qsvc_math('company'))<>2 then raise exception 'QA bypass no fue atómico';end if;
end $$;
reset role;
select 'PASS service 076350: explicit zero, cents, legacy explicit total, tax, USD, tenant scope, state/permission, rollback' as result;
