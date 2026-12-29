import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { canPrintBilling } from "@/lib/permissions";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { buildBillingPrintHtml } from "@/features/billing/print";
import { buildFiscalQrUrl, canShowPrintBillingDocumentAction } from "@/features/billing/lib/authorization";
import type { BillingDocumentLineRow, BillingDocumentRow, BillingRemitoReference } from "@/features/billing/types";

type Result={data:unknown;error:unknown};
type Query=PromiseLike<Result>&{select:(columns:string)=>Query;eq:(key:string,value:unknown)=>Query;order:(key:string)=>Query;single:()=>PromiseLike<Result>;range:(from:number,to:number)=>PromiseLike<{data:BillingDocumentLineRow[]|null;error:unknown}>};
const db=supabase as unknown as {from:(table:string)=>Query};
const FIELDS="id, company_id, source_type, source_id, source_remito_id, related_billing_document_id, document_kind, invoice_type, fiscal_status, provider, environment, issuer_tax_id, issuer_name, issuer_tax_condition, receiver_name, receiver_doc_type, receiver_doc_number, receiver_tax_condition, receiver_fiscal_snapshot, currency, currency_rate, subtotal, discount_total, tax_total, total, point_of_sale, voucher_number, voucher_full_number, voucher_date, cae, cae_expires_at, authorized_at, authorized_by, provider_errors, provider_observations, error_message, created_at, updated_at";
function LoadState({message,onRetry}:{message:string;onRetry?:()=>void}){
  return <div className="p-8 space-y-3" role="status"><p>{message}</p>{onRetry?<Button onClick={onRetry}>Reintentar</Button>:null}</div>;
}
export default function PrintBillingPage(){
  const {id}=useParams();
  const {roles,currentCompany,companyRoleCodes,companyPermissionCodes,loading,switchingCompany,session,user,impersonationMeta}=useAuth();
  const companyId=currentCompany?.id??null,context={companyRoleCodes,companyPermissionCodes};
  const allowed=canPrintBilling(roles,context);
  const scope=JSON.stringify([companyId,id,user?.id,session?.user.id,impersonationMeta?.impersonationId]);
  const enabled=Boolean(id&&companyId&&session&&user&&!loading&&!switchingCompany&&allowed);
  const query=useQuery({
    queryKey:["billing-print",scope],enabled,retry:false,refetchOnWindowFocus:false,staleTime:0,gcTime:0,
    queryFn:async()=>{
      const getDocument=async(documentId:string)=>{
        const {data,error}=await db.from("billing_documents").select(FIELDS).eq("company_id",companyId!).eq("id",documentId).single();
        if(error)throw error;
        const document=data as BillingDocumentRow|null;
        if(!document||document.company_id!==companyId||document.id!==documentId)throw Error("Comprobante no encontrado.");
        return document;
      };
      const document=await getDocument(id!);
      if(!canShowPrintBillingDocumentAction(document,roles,context))throw Error("Comprobante no imprimible.");
      const [lines,remito,related]=await Promise.all([
        fetchAllPages(()=>db.from("billing_document_lines").select("id, billing_document_id, source_document_line_id, line_order, description, unit, quantity, unit_price, discount_pct, discount_total, vat_rate, net_amount, vat_amount, total").eq("billing_document_id",document.id).order("line_order").order("id")),
        document.source_remito_id?(async()=>{const {data,error}=await db.from("documents").select("id,point_of_sale,document_number,customer_name").eq("company_id",companyId!).eq("id",document.source_remito_id).single();if(error)throw error;return data as BillingRemitoReference;})():Promise.resolve(undefined),
        document.related_billing_document_id?getDocument(document.related_billing_document_id):Promise.resolve(undefined),
      ]);
      if(!lines.length || lines.some(line=>line.billing_document_id!==document.id))throw Error("Detalle fiscal incompleto.");
      return {document,lines,remito,relatedDocument:related};
    },
  });
  const [qr,setQr]=useState<{scope:string;cae:string;url?:string;error?:boolean}|null>(null);
  const document=query.data?.document,cae=document?.cae;
  const needsQr=Boolean(document?.fiscal_status==="AUTHORIZED"&&cae);
  useEffect(()=>{
    if(!enabled||!document||!needsQr||!cae)return;
    let active=true;
    void QRCode.toDataURL(buildFiscalQrUrl(document),{errorCorrectionLevel:"M",margin:1,width:224})
      .then(url=>{if(active)setQr({scope,cae,url});},()=>{if(active)setQr({scope,cae,error:true});});
    return()=>{active=false;};
  },[enabled,document,needsQr,cae,scope]);
  const validQr=qr?.scope===scope&&qr.cae===cae?qr:null;
  const html=useMemo(()=>{
    if(!enabled||query.isFetching||query.isError||!query.data||(needsQr&&!validQr?.url))return "";
    return buildBillingPrintHtml({...query.data,qrDataUrl:validQr?.url});
  },[enabled,query.isFetching,query.isError,query.data,needsQr,validQr]);
  const printed=useRef<string|null>(null);
  useEffect(()=>{
    if(!html||printed.current===scope)return;
    const timer=window.setTimeout(()=>{printed.current=scope;window.print();},250);
    return()=>window.clearTimeout(timer);
  },[html,scope]);
  if(!id)return <LoadState message="Comprobante fiscal no encontrado." />;
  if(loading||switchingCompany)return <LoadState message="Verificando empresa..." />;
  if(!enabled)return <LoadState message="No tenés permiso para imprimir en esta empresa." />;
  if(query.isError||validQr?.error)return <LoadState message="No se pudo preparar la factura completa. No se imprimió." onRetry={()=>{setQr(null);void query.refetch();}} />;
  if(!html)return <LoadState message="Preparando factura y código QR..." />;
  return <div dangerouslySetInnerHTML={{__html:html}} />;
}
