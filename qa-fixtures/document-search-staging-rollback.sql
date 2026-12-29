
-- Run strictly inside BEGIN + candidate migration body + fixture + ROLLBACK.
-- Synthetic companies, users, documents, and snapshots only. No issued or stock-affecting records.
create temporary table qa_doc_search_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_doc_search_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('view_member'),('tech'),('customer'),('budget'),('remito'),('decoy'),('other_doc');
create function pg_temp.qdoc(p text) returns uuid language sql stable as $$select id from qa_doc_search_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-doc-search-'||id||'@example.invalid','{"full_name":"QA Document search"}','authenticated','authenticated'
 from qa_doc_search_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',pg_temp.qdoc('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qdoc('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by)
 select id,'QA Document search '||k,'qa-doc-search-'||id,'ACTIVE',pg_temp.qdoc('actor') from qa_doc_search_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values
 (pg_temp.qdoc('member'),pg_temp.qdoc('actor'),pg_temp.qdoc('company'),'ACTIVE'),
 (pg_temp.qdoc('view_member'),pg_temp.qdoc('viewer'),pg_temp.qdoc('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qdoc('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qdoc('view_member'),id,'ALLOW' from public.permissions where code='documents.view';
insert into public.technicians(id,company_id,name,created_by) values
 (pg_temp.qdoc('tech'),pg_temp.qdoc('company'),'Técnico Núñez QA',pg_temp.qdoc('actor'));
insert into public.customers(id,company_id,name,cuit,is_occasional,created_by) values
 (pg_temp.qdoc('customer'),pg_temp.qdoc('company'),'Álvarez QA','99000000000',false,pg_temp.qdoc('actor'));
insert into public.documents(id,company_id,doc_type,status,point_of_sale,document_number,customer_id,customer_name,customer_tax_id,
 created_by,created_at,issue_date,notes,technician_id,subtotal,tax_total,total) values
 (pg_temp.qdoc('budget'),pg_temp.qdoc('company'),'PRESUPUESTO','BORRADOR',7,566,pg_temp.qdoc('customer'),'Álvarez QA','99-00000000-0',pg_temp.qdoc('actor'),'2026-01-01','2026-01-01','QA original',null,100,21,121),
 (pg_temp.qdoc('remito'),pg_temp.qdoc('company'),'REMITO','BORRADOR',7,566,null,'QA remito sin factura',null,pg_temp.qdoc('actor'),'2026-01-02','2026-01-02','QA remito',pg_temp.qdoc('tech'),0,0,0),
 (pg_temp.qdoc('decoy'),pg_temp.qdoc('company'),'PRESUPUESTO','BORRADOR',9,7,null,'QA distractor',null,pg_temp.qdoc('actor'),'2026-01-03','2026-01-03','QA decoy',null,0,0,0),
 (pg_temp.qdoc('other_doc'),pg_temp.qdoc('other'),'PRESUPUESTO','BORRADOR',7,566,null,'QA otro tenant',null,pg_temp.qdoc('actor'),'2026-01-04','2026-01-04','QA otro',null,0,0,0);
insert into public.document_lines(document_id,line_order,description,sku_snapshot,unit,quantity,unit_price,line_total,pricing_mode,suggested_unit_price,created_by)
 values(pg_temp.qdoc('budget'),1,'Manguéra histórica de prueba','SKU-QA-566','m',1,121,121,'MANUAL_PRICE',121,pg_temp.qdoc('actor'));
insert into public.documents(company_id,doc_type,status,customer_name,created_by,created_at,issue_date,notes)
 select pg_temp.qdoc('company'),'PRESUPUESTO','BORRADOR','QA página reciente',pg_temp.qdoc('actor'),
 '2026-01-05'::timestamptz + n * interval '1 second','2026-01-05','QA pagination marker'
 from generate_series(1,25) n;
-- Prevent access to temporary identifiers under authenticated by copying them to LOCAL settings first.
select set_config('qa.docs.c',pg_temp.qdoc('company')::text,true),
 set_config('qa.docs.other',pg_temp.qdoc('other')::text,true),
 set_config('qa.docs.actor',pg_temp.qdoc('actor')::text,true),
 set_config('qa.docs.viewer',pg_temp.qdoc('viewer')::text,true),
 set_config('qa.docs.budget',pg_temp.qdoc('budget')::text,true),
 set_config('qa.docs.remito',pg_temp.qdoc('remito')::text,true);
set local role authenticated;
do $$
declare
 c uuid:=current_setting('qa.docs.c')::uuid;
 b uuid:=current_setting('qa.docs.budget')::uuid;
 r uuid:=current_setting('qa.docs.remito')::uuid;
 p jsonb;
 term text;
begin
 foreach term in array array['0007-00000566','7-566','0007/00000566','00000566','566'] loop
  p:=public.list_documents_page(c,term);
  if (p->>'total')::int<>2 or not exists(select 1 from jsonb_array_elements(p->'rows') z where z->>'id'=b::text)
    or not exists(select 1 from jsonb_array_elements(p->'rows') z where z->>'id'=r::text) then
    raise exception 'number term did not select both exact documents: %',term;
  end if;
 end loop;
 foreach term in array array['PRESUPUESTO-0007-00000566.pdf','alvarez qa','99000000000','99-00000000-0','manguera historica','SKU-QA-566'] loop
  p:=public.list_documents_page(c,term);
  if (p->>'total')::int<>1 or p#>>'{rows,0,id}'<>b::text then raise exception 'budget search failed: %',term;end if;
 end loop;
 foreach term in array array['remito 7-566','tecnico nunez'] loop
  p:=public.list_documents_page(c,term);
  if (p->>'total')::int<>1 or p#>>'{rows,0,id}'<>r::text then raise exception 'remito search failed: %',term;end if;
 end loop;
 p:=public.list_documents_page(c,'0007-00000566',p_type=>'REMITO');
 if (p->>'total')::int<>1 or p#>>'{rows,0,id}'<>r::text then raise exception 'type filter ignored';end if;
 p:=public.list_documents_page(c,'0007-00000566',p_date_from=>'2026-01-02');
 if (p->>'total')::int<>1 or p#>>'{rows,0,id}'<>r::text then raise exception 'date filter ignored';end if;
 p:=public.list_documents_page(c,'QA pagination marker',p_page=>999,p_page_size=>10);
 if (p->>'total')::int<>25 or (p->>'page')::int<>3 or jsonb_array_length(p->'rows')<>5 then raise exception 'paging/clamp failed';end if;
 p:=public.list_documents_page(c,'cannot match abcdef');
 if (p->>'total')::int<>0 then raise exception 'empty search result was not empty';end if;
 begin
  perform public.list_documents_page(current_setting('qa.docs.other')::uuid,'0007-00000566');
  raise exception 'foreign company accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',current_setting('qa.docs.viewer'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.docs.viewer'),'role','authenticated')::text,true);
 p:=public.list_documents_page(c,'SKU-QA-566');
 if (p->>'total')::int<>1 or p#>>'{rows,0,id}'<>b::text then raise exception 'documents.view-only search failed';end if;
 perform set_config('request.jwt.claim.sub','',true);
 perform set_config('request.jwt.claims','{}',true);
 begin
  perform public.list_documents_page(c,'0007-00000566');
  raise exception 'unauthenticated search accepted';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: formatted/padded numbers, POS decoy, typed filename, CUIT, accent, product snapshot, technician, filters, pagination, viewer and tenant isolation' as result;
