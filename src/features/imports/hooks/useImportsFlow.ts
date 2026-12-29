import { useCallback, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { queryKeys } from "@/lib/query-keys";
import { validateImportMapping, validateImportRows } from "@/features/imports/utils";
import type { ImportMappingState, ImportStep, ParsedRow } from "@/features/imports/types";
import { clearImportAttempt,getImportReceipt,prepareImportAttempt,readImportAttempt,reviewedImportRpc,type ArchiveResult,type Review } from "../reviewedImportApi";

type ToastFn=(value:{title:string;description?:string;variant?:"default"|"destructive"})=>void;
export function useImportsFlow({currentCompanyId,actorId="",toast}:{currentCompanyId:string|null;actorId?:string;toast:ToastFn}){
  const queryClient=useQueryClient();
  const scope=useMemo(()=>({companyId:currentCompanyId??"",actorId,kind:"PRICE_ARCHIVE" as const}),[currentCompanyId,actorId]);
  const fileRef=useRef<File|null>(null),fileRequest=useRef(0);
  const [fileName,setFileName]=useState("");
  const [isReading,setIsReading]=useState(false),[fileError,setFileError]=useState<string|null>(null);
  const [step,setStep]=useState<ImportStep>("upload");
  const [rawRows,setRawRows]=useState<ParsedRow[]>([]),[rowNumbers,setRowNumbers]=useState<number[]>([]);
  const [headers,setHeaders]=useState<string[]>([]);
  const [sheets,setSheets]=useState<string[]>([]),[sheet,setSheet]=useState("");
  const [hiddenRows,setHiddenRows]=useState(0),[hiddenSheets,setHiddenSheets]=useState(0),[parserEmpty,setParserEmpty]=useState(0);
  const [mapping,setMapping]=useState<ImportMappingState>({supplier_code:"__none__",description:"",price:""});
  const [selectedPriceListId,setSelectedPriceListId]=useState(""),[notes,setNotes]=useState("");
  const [currency,setCurrency]=useState<"ARS"|"USD">("ARS");
  const [semantics,setSemantics]=useState<ArchiveResult["semantics"]>("ARCHIVE");
  const [declared,setDeclared]=useState(false);
  const [result,setResult]=useState<ArchiveResult|null>(null);
  const [pendingId,setPendingId]=useState(()=>readImportAttempt(scope)?.id??null);
  const [receiptChecked,setReceiptChecked]=useState(false);
  const [review,setReview]=useState<Review|null>(null);
  const [reviewing,setReviewing]=useState(false),[reviewError,setReviewError]=useState<string|null>(null);
  const [allowSameRetry,setAllowSameRetry]=useState(false);
  const validation=useMemo(()=>validateImportRows(rawRows,mapping,rowNumbers,currency),[rawRows,mapping,rowNumbers,currency]);
  const rows=validation.valid;
  const priceListsQuery=useQuery({
    queryKey:queryKeys.imports.priceLists(currentCompanyId),enabled:Boolean(currentCompanyId),
    queryFn:()=>fetchAllPages(()=>supabase.from("price_lists").select("id,name,supplier_id").eq("company_id",currentCompanyId!).order("name").order("id")),
  });
  const priceLists=priceListsQuery.data??[];
  const selectedPriceListStillExists=priceLists.some(item=>item.id===selectedPriceListId);
  const handleFileUpload=useCallback(async(file:File,requestedSheet?:string)=>{
    const request=++fileRequest.current;
    setIsReading(true);setFileError(null);setFileName(file.name);fileRef.current=file;setReview(null);
    try{
      const {parseImportFile}=await import("@/lib/importParser");
      const parsed=await parseImportFile(file,requestedSheet);
      if(request!==fileRequest.current)return;
      setSheets(parsed.visibleSheets);setSheet(parsed.sheet);setHeaders(parsed.headers);setRawRows(parsed.rows);setRowNumbers(parsed.rowNumbers);setHiddenRows(parsed.hiddenRows);setHiddenSheets(parsed.hiddenSheets);setParserEmpty(parsed.emptyRows);
      setMapping({supplier_code:"__none__",description:"",price:""});setStep("map");
      if(!parsed.rows.length)setFileError("La hoja no contiene filas visibles con datos. Elegí otra hoja.");
    }catch(error){if(request===fileRequest.current)setFileError(getErrorMessage(error));}
    finally{if(request===fileRequest.current)setIsReading(false);}
  },[]);
  const chooseSheet=(value:string)=>{if(fileRef.current)void handleFileUpload(fileRef.current,value);};
  const goPreview=async()=>{
    if(!selectedPriceListStillExists||!declared||!validateImportMapping(headers,mapping)||!rows.length){toast({title:"Revisá lista, moneda, tipo de importe y columnas",variant:"destructive"});return;}
    setReviewing(true);setReviewError(null);setReview(null);setStep("preview");
    try{setReview(await reviewedImportRpc<Review>("review_price_list_import",{p_company_id:scope.companyId,p_list_id:selectedPriceListId,p_semantics:semantics,p_currency:currency,p_rows:rows}));}
    catch(error){setReviewError(getErrorMessage(error));}
    finally{setReviewing(false);}
  };
  const consult=useMutation({
    mutationFn:()=>getImportReceipt<ArchiveResult>(scope),
    onSuccess:receipt=>{setReceiptChecked(true);if(receipt){setResult(receipt);setStep("done");}else setAllowSameRetry(true);},
    onError:error=>toast({title:"No se pudo consultar el intento",description:getErrorMessage(error),variant:"destructive"}),
  });
  const importMutation=useMutation({
    mutationFn:async()=>{
      if(!review||!selectedPriceListStillExists||!declared)throw new Error("Antes de archivar, revisá las filas");
      const payload={p_list_id:selectedPriceListId,p_semantics:semantics,p_currency:currency,p_file_name:fileName,p_sheet:sheet,p_notes:notes,p_rows:rows,p_rejected_count:validation.issues.length+hiddenRows+parserEmpty};
      const id=await prepareImportAttempt(scope,payload);setPendingId(id);setReceiptChecked(false);
      return reviewedImportRpc<ArchiveResult>("archive_price_list_import",{p_company_id:scope.companyId,p_operation_id:id,...payload,p_review_token:review.token});
    },
    onSuccess:receipt=>{setResult(receipt);setStep("done");setReceiptChecked(true);void queryClient.invalidateQueries({queryKey:["reviewed-import-history",currentCompanyId]});void queryClient.invalidateQueries({queryKey:queryKeys.imports.priceLists(currentCompanyId)});toast({title:"Versión archivada",description:`${receipt.total} filas confirmadas. Los costos y el stock no cambiaron.`});},
    onError:error=>toast({title:"No se confirmó la versión",description:getErrorMessage(error),variant:"destructive"}),
  });
  const reset=()=>{
    if(importMutation.isPending||consult.isPending)return;
    // A completed receipt or an explicitly reconciled absence can be released.
    if(pendingId&&!receiptChecked)return;
    clearImportAttempt(scope);setPendingId(null);setReceiptChecked(false);setAllowSameRetry(false);
    fileRequest.current++;fileRef.current=null;setFileName("");setFileError(null);setRawRows([]);setHeaders([]);setRowNumbers([]);setSheet("");setSheets([]);setReview(null);setResult(null);setStep("upload");setDeclared(false);
  };
  return {goPreview,chooseSheet,handleFileUpload,headers,mapping,setMapping,notes,setNotes,priceLists,priceListsQuery,selectedPriceListId,setSelectedPriceListId,selectedPriceListStillExists,reset,step,setStep,rawRows,validRows:rows,issues:validation.issues,emptyCount:parserEmpty+validation.empty,nonEmptyCount:rawRows.length,isReading,fileError,fileName,sheet,sheets,hiddenRows,hiddenSheets,currency,setCurrency,semantics,setSemantics,declared,setDeclared,review,reviewing,reviewError,importMutation,result,pendingId,receiptChecked,consult,allowSameRetry,scope};
}
