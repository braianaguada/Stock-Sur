import { useRef,useState } from "react";
import { digestSupplierOriginal, uploadReviewedSupplierOriginal, type OriginalDigest } from "../original-files";
import { clearImportAttempt,getImportReceipt,prepareImportAttempt,readImportAttempt,reviewedImportRpc } from "@/features/imports/reviewedImportApi";
import type { MutableRefObject } from "react";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { useMutation, type QueryClient } from "@tanstack/react-query";
import type {
  NormalizeDiagnostics,
  ParsePdfProgress,
  ParsedSheetData,
} from "@/features/suppliers/types";
import { getErrorMessage } from "@/lib/errors";
import { invalidateSupplierCatalogQueries } from "@/lib/invalidate";
import {
  loadStoredSupplierImportMapping,
  saveStoredSupplierImportMapping,
  toSupplierCatalogRpcLinePayload,
} from "@/features/suppliers/importPersistence";
import { logSupplierImportError } from "@/features/suppliers/logging";
import { validateSupplierImportLines } from "@/features/suppliers/importValidation";
import type {
  MappingColumnOption,
  MappingPreviewRow,
  MappingSelection,
} from "@/features/suppliers/components/ColumnMappingModal";
import type { PdfMappingSelection } from "@/features/suppliers/components/PdfMappingModal";
import type {
  ExtractionReviewLine,
  ImportMappingStored,
  PdfImportMappingStored,
  OrderLine,
  Supplier,
  SupplierCatalog,
} from "@/features/suppliers/types";

type ToastFn = (params: {
  title: string;
  description?: string;
  variant?: "default" | "destructive";
}) => void;

function hasGenericPdfHeaders(headers: string[]) {
  if (headers.length === 0) return true;
  return headers.every((header) => /^col_?\d+$/i.test(header.trim()));
}

function shouldRequestPdfMapping(params: {
  headers: string[];
  rows: string[][];
  mode: string;
  confidence: number;
}) {
  const { headers, rows, mode, confidence } = params;
  if (rows.length === 0) return false;
  if (mode === "ai") return false;
  if (hasGenericPdfHeaders(headers)) return false;
  if (confidence < 0.72) return false;
  return true;
}

export function useSupplierImportFlow(params: {
  currentCompanyId: string | null;
  actorId:string;
  selectedSupplier: Supplier | null;
  selectedFile: File | null;
  selectedCatalogId: string;
  documentTitle: string;
  documentNotes: string;
  catalogsById: Map<string, SupplierCatalog>;
  queryClient: QueryClient;
  setDocumentTitle: (value: string) => void;
  setDocumentNotes: (value: string) => void;
  setSelectedCatalogId: (value: string) => void;
  setSelectedFile: (file: File | null) => void;
  setPdfProgress: (value: ParsePdfProgress | null) => void;
  setLastDiagnostics: (value: NormalizeDiagnostics | null) => void;
  setExtractionReviewOpen: (value: boolean) => void;
  setExtractionReviewLines: (value: ExtractionReviewLine[]) => void;
  setActiveVersionId: (value: string | null) => void;
  setCatalogUiTab: (value: "carga" | "historial" | "catalogo") => void;
  setOrderItems: (value: Record<string, OrderLine>) => void;
  setLineQuantities: (value: Record<string, number>) => void;
  setMappingModalOpen: (value: boolean) => void;
  setMappingModalColumns: (value: MappingColumnOption[]) => void;
  setMappingModalPreviewRows: (value: MappingPreviewRow[]) => void;
  setMappingModalSuggested: (value: Omit<MappingSelection, "remember">) => void;
  setMappingModalConfidence: (value: number) => void;
  setPdfMappingOpen: (value: boolean) => void;
  setPdfMappingHeaders: (value: string[]) => void;
  setPdfMappingRows: (value: string[][]) => void;
  setPdfMappingSuggested: (value: Omit<PdfMappingSelection, "remember">) => void;
  xlsxMappingResolverRef: MutableRefObject<((value: MappingSelection | null) => void) | null>;
  pdfMappingResolverRef: MutableRefObject<((value: PdfMappingSelection | null) => void) | null>;
  toast: ToastFn;
}) {
  const {
    currentCompanyId,
    actorId,
    selectedSupplier,
    selectedFile,
    selectedCatalogId,
    documentTitle,
    documentNotes,
    catalogsById,
    queryClient,
    setDocumentTitle,
    setDocumentNotes,
    setSelectedCatalogId,
    setSelectedFile,
    setPdfProgress,
    setLastDiagnostics,
    setExtractionReviewOpen,
    setExtractionReviewLines,
    setActiveVersionId,
    setCatalogUiTab,
    setOrderItems,
    setLineQuantities,
    setMappingModalOpen,
    setMappingModalColumns,
    setMappingModalPreviewRows,
    setMappingModalSuggested,
    setMappingModalConfidence,
    setPdfMappingOpen,
    setPdfMappingHeaders,
    setPdfMappingRows,
    setPdfMappingSuggested,
    xlsxMappingResolverRef,
    pdfMappingResolverRef,
    toast,
  } = params;

  const [,refreshAttempt]=useState(0);
  const scope={companyId:currentCompanyId??"",actorId,kind:"SUPPLIER_ARCHIVE" as const,partition:selectedSupplier?.id??""};
  const frozen=useRef<{companyId:string;actorId:string;supplierId:string;fileName:string;title:string;catalogId:string|null;notes:string|null;fileType:"pdf"|"xlsx"|"csv";count:number;rejected:number;original:OriginalDigest}|null>(null);
  const currentContext=useRef({companyId:currentCompanyId,actorId,supplierId:selectedSupplier?.id});
  currentContext.current={companyId:currentCompanyId,actorId,supplierId:selectedSupplier?.id};
  const recoverSupplierImport=useMutation({
    mutationFn:()=>getImportReceipt<{version_id:string;inserted_count:number}>(scope),
    onSuccess:result=>{
      if(!result){toast({title:"No hay versión confirmada",description:"Volvé a revisar el mismo archivo. Si querés iniciar otro intento, liberá el anterior."});return;}
      if(currentContext.current.companyId!==scope.companyId||currentContext.current.actorId!==scope.actorId||currentContext.current.supplierId!==scope.partition)return;
      clearImportAttempt(scope);refreshAttempt(n=>n+1);void queryClient.invalidateQueries({queryKey:["supplier-directory-versions",scope.companyId]});void queryClient.invalidateQueries({queryKey:["supplier-comparison","versions",scope.companyId]});void invalidateSupplierCatalogQueries(queryClient,{companyId:scope.companyId,supplierId:scope.partition,versionId:result.version_id});setActiveVersionId(result.version_id);setCatalogUiTab("catalogo");setExtractionReviewOpen(false);toast({title:"Versión recuperada",description:`${result.inserted_count} ${result.inserted_count===1?"oferta confirmada":"ofertas confirmadas"}.`});
    },
    onError:error=>toast({title:"No se pudo consultar",description:getErrorMessage(error),variant:"destructive"}),
  });
  const releaseSupplierAttempt=async()=>{
    const result=await getImportReceipt<{version_id:string;inserted_count:number}>(scope);
    if(result){recoverSupplierImport.mutate();return;}
    clearImportAttempt(scope);refreshAttempt(n=>n+1);toast({title:"Intento revisado",description:"No hay comprobante confirmado. Podés volver a preparar el archivo."});setSelectedFile(null);setExtractionReviewOpen(false);
  };
  type ParsedSupplierImportResult = {
    fileType: "pdf" | "xlsx" | "csv";
    title: string;
    requestedCatalogId: string | null;
    diagnostics: NormalizeDiagnostics | null;
    lines: ExtractionReviewLine[];
  };

  const requestXlsxMapping = (request: {
    headers: string[];
    previewRows: string[][];
    suggested: Omit<MappingSelection, "remember">;
    confidence: number;
  }) =>
    new Promise<MappingSelection | null>((resolve) => {
      setMappingModalColumns(request.headers.map((header) => ({ key: header, label: header })));
      setMappingModalPreviewRows(
        request.previewRows.slice(0, 30).map((row, index) => ({
          id: `row-${index}`,
          values: row,
        })),
      );
      setMappingModalSuggested(request.suggested);
      setMappingModalConfidence(request.confidence);
      xlsxMappingResolverRef.current = resolve;
      setMappingModalOpen(true);
    });

  const closeMappingModal = () => {
    setMappingModalOpen(false);
    xlsxMappingResolverRef.current?.(null);
    xlsxMappingResolverRef.current = null;
  };

  const confirmMappingModal = (selection: MappingSelection) => {
    setMappingModalOpen(false);
    xlsxMappingResolverRef.current?.(selection);
    xlsxMappingResolverRef.current = null;
  };

  const requestPdfMapping = (request: {
    headers: string[];
    rows: string[][];
    suggested: Omit<PdfMappingSelection, "remember">;
  }) =>
    new Promise<PdfMappingSelection | null>((resolve) => {
      setPdfMappingHeaders(request.headers);
      setPdfMappingRows(request.rows.slice(0, 80));
      setPdfMappingSuggested(request.suggested);
      pdfMappingResolverRef.current = resolve;
      setPdfMappingOpen(true);
    });

  const closePdfMappingModal = () => {
    setPdfMappingOpen(false);
    pdfMappingResolverRef.current?.(null);
    pdfMappingResolverRef.current = null;
  };

  const confirmPdfMappingModal = (selection: PdfMappingSelection) => {
    setPdfMappingOpen(false);
    pdfMappingResolverRef.current?.(selection);
    pdfMappingResolverRef.current = null;
  };

  const uploadCatalogMutation = useMutation({
    mutationFn: async (selectedSheet?: string) => {

      if (!currentCompanyId) throw new Error("Selecciona una empresa para importar catalogos");
      if (!selectedSupplier) throw new Error("Selecciona un proveedor");
      if (!selectedFile) throw new Error("Selecciona un archivo");

      const original=await digestSupplierOriginal(selectedFile);
      const started={companyId:currentCompanyId,actorId,supplierId:selectedSupplier.id,fileName:selectedFile.name,notes:documentNotes.trim()||null,original};
      const extension = selectedFile.name.split(".").pop()?.toLowerCase();
      const isXlsx = ["xlsx", "xls"].includes(extension ?? "");
      const isPdf = extension === "pdf";
      const isText = ["csv", "txt", "tsv"].includes(extension ?? "");
      const fileType = isPdf ? "pdf" : isXlsx ? "xlsx" : isText ? "csv" : null;
      if (!fileType) throw new Error("Formato no soportado");

      const title = documentTitle.trim() || selectedFile.name;
      const requestedCatalogId = selectedCatalogId === "new" ? null : selectedCatalogId;
      if (requestedCatalogId && !catalogsById.has(requestedCatalogId)) {
        throw new Error("El listado seleccionado ya no esta disponible. Recarga el historial e intenta de nuevo");
      }

      let lines = [] as ExtractionReviewLine[];
      let diagnostics: NormalizeDiagnostics | null = null;

      if (isXlsx || isText) {
        const { parseImportFile } = await import("@/lib/importParser");
        const { detectColumnsHeuristic, normalizeRowsToLines, parseXlsxToRows } = await import(
          "@/lib/importers/catalogImporter"
        );

        let parsedSheet: ParsedSheetData;
        if (isXlsx) {
          parsedSheet = await parseXlsxToRows(selectedFile, selectedSheet);
        } else {
          const parsed = await parseImportFile(selectedFile);
          const rows = parsed.rows.map((row) =>
            parsed.headers.map((header) => String(row[header] ?? "")),
          );
          parsedSheet = {
            sheetName: "text",
            headers: parsed.headers,
            rows,
            previewRows: rows.slice(0, 20),
            hasHeaderRow: true,
            detectedBlocks: 1,
          };
        }

        const detected = detectColumnsHeuristic(parsedSheet.headers, parsedSheet.rows);
        const stored = await loadStoredSupplierImportMapping<ImportMappingStored>(
          currentCompanyId,
          selectedSupplier.id,
          "xlsx",
        );
        const suggested = {
          descriptionColumn: stored?.descriptionColumn ?? detected.descriptionColumn,
          priceColumn: stored?.priceColumn ?? detected.priceColumn,
          currencyColumn: stored?.currencyColumn ?? detected.currencyColumn,
          supplierCodeColumn: stored?.supplierCodeColumn ?? detected.supplierCodeColumn,
          presentationColumn: stored?.presentationColumn ?? detected.presentationColumn,
          contentValueColumn: stored?.contentValueColumn ?? detected.contentValueColumn,
          referencePriceColumn: stored?.referencePriceColumn ?? detected.referencePriceColumn,
        };

        const mapping = await requestXlsxMapping({
          headers: parsedSheet.headers,
          previewRows: parsedSheet.previewRows,
          suggested,
          confidence: detected.confidence,
        });
        if (!mapping) throw new Error("Importacion cancelada por el usuario");

        const normalized = normalizeRowsToLines({
          headers: parsedSheet.headers,
          rows: parsedSheet.rows,
          rowNumbers:parsedSheet.rowNumbers,
          mapping,
        });
        diagnostics = normalized.diagnostics;

        if (mapping.remember) {
            try {
              await saveStoredSupplierImportMapping(currentCompanyId, selectedSupplier.id, "xlsx", {
                descriptionColumn: mapping.descriptionColumn,
                priceColumn: mapping.priceColumn,
                currencyColumn: mapping.currencyColumn,
                supplierCodeColumn: mapping.supplierCodeColumn,
                presentationColumn: mapping.presentationColumn,
                contentValueColumn: mapping.contentValueColumn,
                referencePriceColumn: mapping.referencePriceColumn,
              } satisfies ImportMappingStored);
            } catch (error) {
              logSupplierImportError("save_mapping", error, {
                supplierId: selectedSupplier.id,
                fileType: "xlsx",
              });
            }
        }

        lines = normalized.lines.map((line, index) => ({
          id: `preview-${index + 1}`,
          supplier_code: line.supplier_code,
          raw_description: line.raw_description,
          cost: line.cost,
          currency: line.currency || "ARS",
          tax_treatment: line.tax_treatment || "UNKNOWN",
          row_index: line.row_index,
          source_page: line.source_page,
          confidence: line.confidence,
          currency_detection: line.currency_detection,
          product_name: line.product_name,
          additional_description: line.additional_description,
          presentation_raw: line.presentation_raw,
          package_quantity: line.package_quantity,
          content_value: line.content_value,
          content_unit: line.content_unit,
          semantic_detection: line.semantic_detection,
          reference_unit_price: line.reference_unit_price,
          reference_price_basis: line.reference_price_basis,
        }));
      } else if (isPdf) {
        const {
          DEFAULT_PDF_OPTIONS,
          detectPdfColumnsHeuristic,
          normalizePdfRowsToLines,
          parsePdfToLines,
        } = await import("@/lib/importers/catalogImporter");
        const parseResultNative = await parsePdfToLines(
          selectedFile,
          DEFAULT_PDF_OPTIONS,
          (progress) => setPdfProgress(progress),
        );
        let parseResult = parseResultNative;

        const {
          extractSupplierPdfWithAi,
          scorePdfExtractionResult,
          shouldTryAiPdfExtraction,
        } = await import("@/features/suppliers/aiPdfExtraction");

        if (shouldTryAiPdfExtraction(parseResultNative)) {
          setPdfProgress({
            phase: "ai",
            currentPage: 1,
            totalPages: 1,
            message: "Probando extraccion asistida con IA para mejorar el PDF...",
          });

          try {
            const aiResult = await extractSupplierPdfWithAi(selectedFile);
            if (
              aiResult &&
              scorePdfExtractionResult(aiResult) > scorePdfExtractionResult(parseResultNative) * 1.08
            ) {
              parseResult = aiResult;
            }
          } catch (aiError) {
            logSupplierImportError("pdf_ai_extract", aiError, {
              supplierId: selectedSupplier.id,
              fileName: selectedFile.name,
            });
          }
        }

        const tableHeaders = parseResult.table?.headers ?? [];
        const tableRows = parseResult.table?.rows ?? [];

        const canUsePdfMapping = shouldRequestPdfMapping({
          headers: tableHeaders,
          rows: tableRows,
          mode: parseResult.meta.mode,
          confidence: parseResult.meta.confidence,
        });

        if (tableHeaders.length === 0 || tableRows.length === 0 || !canUsePdfMapping) {
          if (parseResult.lines.length === 0) throw new Error("No se pudo extraer contenido del PDF");
          lines = parseResult.lines.map((line, index) => ({
            id: `preview-${index + 1}`,
            supplier_code: line.supplier_code,
            raw_description: line.raw_description,
            cost: line.cost,
            currency: line.currency || "ARS",
            tax_treatment: line.tax_treatment || "UNKNOWN",
            row_index: line.row_index,
            source_page: line.source_page,
            confidence: line.confidence,
          }));
        } else {
          const detected = detectPdfColumnsHeuristic(tableHeaders, tableRows);
          const stored = await loadStoredSupplierImportMapping<PdfImportMappingStored>(
            currentCompanyId,
            selectedSupplier.id,
            "pdf",
          );
          const suggested: Omit<PdfMappingSelection, "remember"> = {
            descriptionColumn: stored?.descriptionColumn ?? detected.descriptionColumn,
            priceColumn: stored?.priceColumn ?? detected.priceColumn,
            codeColumn: stored?.codeColumn ?? detected.codeColumn,
            taxColumn: stored?.taxColumn ?? null,
            preferPriceAtEnd: stored?.preferPriceAtEnd ?? true,
            filterRowsWithoutPrice: stored?.filterRowsWithoutPrice ?? true,
          };

          const selection = await requestPdfMapping({
            headers: tableHeaders,
            rows: tableRows,
            suggested,
          });
          if (!selection) throw new Error("Importacion PDF cancelada por el usuario");

          const normalizedPdfLines = normalizePdfRowsToLines({
            headers: tableHeaders,
            rows: tableRows,
            mapping: selection,
            defaultCurrency: DEFAULT_PDF_OPTIONS.defaultCurrency,
          });
          const effectivePdfLines = normalizedPdfLines.length > 0 ? normalizedPdfLines : parseResult.lines;
          lines = effectivePdfLines.map((line, index) => ({
            id: `preview-${index + 1}`,
            supplier_code: line.supplier_code,
            raw_description: line.raw_description,
            cost: line.cost,
            currency: line.currency || "ARS",
            tax_treatment: line.tax_treatment || "UNKNOWN",
            row_index: line.row_index,
            source_page: line.source_page,
            confidence: line.confidence,
          }));

          if (selection.remember) {
            try {
              await saveStoredSupplierImportMapping(currentCompanyId, selectedSupplier.id, "pdf", {
                descriptionColumn: selection.descriptionColumn,
                priceColumn: selection.priceColumn,
                codeColumn: selection.codeColumn,
                taxColumn: selection.taxColumn,
                preferPriceAtEnd: selection.preferPriceAtEnd,
                filterRowsWithoutPrice: selection.filterRowsWithoutPrice,
              } satisfies PdfImportMappingStored);
            } catch (error) {
              logSupplierImportError("save_mapping", error, {
                supplierId: selectedSupplier.id,
                fileType: "pdf",
              });
            }
          }
        }
      }

      setPdfProgress(null);
      setLastDiagnostics(diagnostics);
      if (lines.length === 0) throw new Error("No se encontraron filas validas para importar");
      return {
        fileType,
        title,
        requestedCatalogId,
        diagnostics,
        lines,
        started,
      } satisfies ParsedSupplierImportResult & {started:typeof started};
    },
    onSuccess: (result) => {
      if(!result.started.companyId||!result.started.supplierId||!result.started.fileName||result.started.companyId!==currentContext.current.companyId||result.started.actorId!==currentContext.current.actorId||result.started.supplierId!==currentContext.current.supplierId)return;
      frozen.current={companyId:result.started.companyId,actorId:result.started.actorId,supplierId:result.started.supplierId,fileName:result.started.fileName,notes:result.started.notes,title:result.title,catalogId:result.requestedCatalogId,fileType:result.fileType,original:result.started.original,count:result.lines.length,rejected:result.diagnostics ? result.diagnostics.dropped_emptyRow+result.diagnostics.dropped_missingDesc+result.diagnostics.dropped_invalidPrice+result.diagnostics.dropped_priceLE0:0};
      setPdfProgress(null);
      setExtractionReviewLines(result.lines);
      setExtractionReviewOpen(true);
      setLineQuantities({});
      toast({ title: "Listado procesado", description: `Revisa ${result.lines.length} lineas antes de importar` });
    },
    onError: (error: unknown) => {
      setPdfProgress(null);
      toast({
        title: "Error",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    },
  });

  const confirmImportMutation = useMutation({
    mutationFn: async (reviewLines: ExtractionReviewLine[]) => {
      if (!currentCompanyId) throw new Error("Selecciona una empresa para importar catalogos");
      if (!selectedSupplier) throw new Error("Selecciona un proveedor");
      if (!selectedFile) throw new Error("Selecciona un archivo");
      if (reviewLines.length === 0) throw new Error("No hay lineas para importar");

      const validation = validateSupplierImportLines(reviewLines);
      if (!validation.canImport) {
        throw new Error(
          `Revisa la lista: ${validation.invalidDescriptionCount} sin nombre, ${validation.invalidPriceCount} con precio invalido y ${validation.unresolvedCurrencyCount} con moneda pendiente`,
        );
      }

      const target=frozen.current;
      if(!target||target.companyId!==currentCompanyId||target.actorId!==actorId||target.supplierId!==selectedSupplier.id||target.fileName!==selectedFile.name)throw new Error("Cambió el archivo o proveedor; volvé a preparar la revisión.");
      const title=target.title,requestedCatalogId=target.catalogId,fileType=target.fileType;
      const rpcLines = reviewLines.map((line) =>
        toSupplierCatalogRpcLinePayload({
          supplier_code: line.supplier_code,
          raw_description: (line.raw_description || line.product_name || "").trim(),
          normalized_description: (line.raw_description || line.product_name || "").trim().toLowerCase(),
          cost: line.cost,
          currency: line.currency || "ARS",
          tax_treatment: line.tax_treatment || "UNKNOWN",
          row_index: line.row_index,
          source_page: line.source_page,
          confidence: line.confidence,
          product_name: line.product_name,
          additional_description: line.additional_description,
          presentation_raw: line.presentation_raw,
          package_quantity: line.package_quantity,
          content_value: line.content_value,
          content_unit: line.content_unit,
          semantic_detection: line.semantic_detection,
          reference_unit_price:line.reference_unit_price,
          reference_price_basis:line.reference_price_basis,
        }),
      );

      const originalId=await uploadReviewedSupplierOriginal(target.companyId,target.supplierId,selectedFile,target.original);
      const request={source_original_id:originalId,source_sha256:target.original.sha256,
        p_supplier_id:target.supplierId,p_document_title:title,p_file_name:target.fileName,p_file_type:fileType,p_document_notes:target.notes,
        p_catalog_id:requestedCatalogId,p_catalog_title:requestedCatalogId?null:title,p_catalog_notes:target.notes,p_version_title:title,
        p_lines:rpcLines.map((line,index)=>({...line,semantic_detection:{...line.semantic_detection,source_evidence:{page:reviewLines[index].source_page??null,confidence:reviewLines[index].confidence??null}}})),
        rejected_count:target.rejected+Math.max(0,target.count-reviewLines.length),
      };
      const id=await prepareImportAttempt(scope,request);refreshAttempt(n=>n+1);
      const rpcResult=await reviewedImportRpc<{version_id:string;inserted_count:number;source_original_id:string}>("archive_reviewed_supplier_import_with_original",{p_company_id:target.companyId,p_operation_id:id,p_request:request});
      const response = (rpcResult ?? {}) as { version_id?: string; inserted_count?: number; source_original_id?:string };
      if(response.source_original_id!==originalId)throw new Error("No se confirmó el vínculo con el archivo original. Revisá el intento antes de repetir.");
      if (response.inserted_count !== rpcLines.length) {
        throw new Error(`La base confirmo ${response.inserted_count ?? 0} de ${rpcLines.length} items. No se considero completa la importacion`);
      }
      return {
        total: response.inserted_count ?? rpcLines.length,
        versionId: response.version_id ?? null,
        targetScope:{...scope},
      };
    },
    onSuccess: (result) => {
      clearImportAttempt(result.targetScope);refreshAttempt(n=>n+1);
      if(currentContext.current.companyId!==result.targetScope.companyId||currentContext.current.actorId!==result.targetScope.actorId||currentContext.current.supplierId!==result.targetScope.partition)return;
      if (currentCompanyId && selectedSupplier) {
        void queryClient.invalidateQueries({queryKey:["supplier-directory-versions",currentCompanyId]});
        void queryClient.invalidateQueries({queryKey:["supplier-comparison","versions",currentCompanyId]});
        void invalidateSupplierCatalogQueries(queryClient, {
          companyId: currentCompanyId,
          supplierId: selectedSupplier.id,
          versionId: result.versionId,
        });
      }
      setDocumentTitle("");
      setDocumentNotes("");
      setSelectedCatalogId("new");
      setSelectedFile(null);
      setPdfProgress(null);
      setExtractionReviewLines([]);
      setExtractionReviewOpen(false);
      if (result.versionId) setActiveVersionId(result.versionId);
      setCatalogUiTab("catalogo");
      setOrderItems({});
      setLineQuantities({});
      toast({
        title: "Documento cargado",
        description: `Importados ${result.total} items`,
      });
    },
    onError: (error: unknown) => {
      toast({
        title: "Error",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    },
  });

  useNavigationRisk({dirty:Boolean(selectedFile&&frozen.current),busy:uploadCatalogMutation.isPending||confirmImportMutation.isPending,protectReload:true});
  return {
    requestXlsxMapping,
    closeMappingModal,
    confirmMappingModal,
    requestPdfMapping,
    closePdfMappingModal,
    confirmPdfMappingModal,
    confirmImportMutation,
    uploadCatalogMutation,
    recoverSupplierImport,releaseSupplierAttempt,supplierAttemptPending:Boolean(selectedSupplier&&readImportAttempt(scope)),
  };
}
