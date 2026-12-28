import { useCallback, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { isRowEmpty } from "@/lib/importParserCore";
import { matchImportLine } from "@/lib/matching";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { queryKeys } from "@/lib/query-keys";
import { validateImportMapping, validateImportRows } from "@/features/imports/utils";
import type { ImportMappingState, ImportStep, ParsedRow } from "@/features/imports/types";

type ToastFn = (params: {
  title: string;
  description?: string;
  variant?: "default" | "destructive";
}) => void;

type ImportLineInsert = {
  id: string;
  company_id: string;
  version_id: string;
  supplier_code: string | null;
  raw_description: string;
  price: number;
  item_id: string | null;
  match_status: "MATCHED" | "PENDING" | "NEW";
  match_reason: string;
};

const EMPTY_PRICE_LISTS: Array<{ id: string; name: string }> = [];

function isMissingMatchReasonColumn(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  return message.includes("match_reason") && message.includes("schema cache");
}

async function insertPriceListLines(batch: ImportLineInsert[]) {
  const { error } = await supabase.from("price_list_lines").upsert(batch, { onConflict: "id", ignoreDuplicates: true });
  if (!error) return;

  if (!isMissingMatchReasonColumn(error)) {
    throw error;
  }

  const fallbackBatch = batch.map(({ match_reason: _matchReason, ...line }) => line);
  const { error: fallbackError } = await supabase.from("price_list_lines").upsert(fallbackBatch, { onConflict: "id", ignoreDuplicates: true });
  if (fallbackError) throw fallbackError;
}

export function useImportsFlow(params: {
  currentCompanyId: string | null;
  toast: ToastFn;
}) {
  const { currentCompanyId, toast } = params;
  const queryClient = useQueryClient();
  const attemptRef = useRef<{ id: string; companyId: string; listId: string; notes: string; lines: ImportLineInsert[] } | null>(null);
  const fileRequest = useRef(0);
  const [isReading, setIsReading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [result, setResult] = useState<{ total: number; matched: number } | null>(null);
  const [hasStartedWrite, setHasStartedWrite] = useState(false);

  const [step, setStep] = useState<ImportStep>("upload");
  const [rawRows, setRawRows] = useState<ParsedRow[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<ImportMappingState>({
    supplier_code: "",
    description: "",
    price: "",
  });
  const [selectedPriceListId, setSelectedPriceListId] = useState("");
  const [notes, setNotes] = useState("");

  const priceListsQuery = useQuery({
    queryKey: queryKeys.imports.priceLists(currentCompanyId),
    enabled: Boolean(currentCompanyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("price_lists")
        .select("id, name")
        .eq("company_id", currentCompanyId!)
        .order("name");
      if (error) throw error;
      return data;
    },
  });

  const priceLists = priceListsQuery.data ?? EMPTY_PRICE_LISTS;
  const validation = useMemo(() => validateImportRows(rawRows, mapping), [rawRows, mapping]);
  const validRows = validation.valid;
  const nonEmptyCount = rawRows.length - validation.empty;
  const selectedPriceListStillExists = priceLists.some(
    (priceList) => priceList.id === selectedPriceListId,
  );
  const previewData = validRows.slice(0, 50);

  const handleFileUpload = useCallback(
    async (file: File) => {
      const request = ++fileRequest.current;
      setIsReading(true);
      setFileError(null);
      setFileName(file.name);

      try {
        const { parseImportFile } = await import("@/lib/importParser");
        const { headers: parsedHeaders, rows } = await parseImportFile(file);
        if (request !== fileRequest.current) return;
        const nonEmptyRows = rows.filter((row) => !isRowEmpty(row));

        if (nonEmptyRows.length === 0) {
          setFileError("El archivo no contiene filas para importar.");
          toast({
            title: "Archivo sin filas validas",
            description: "El archivo no contiene datos para importar.",
            variant: "destructive",
          });
          return;
        }

        setHeaders(parsedHeaders);
        setRawRows(rows);
        setMapping({ supplier_code: "", description: "", price: "" });
        setStep("map");
      } catch (error) {
        if (request !== fileRequest.current) return;
        setFileError(error instanceof Error ? error.message : "Formato inválido o archivo corrupto");
        toast({
          title: "No se pudo leer el archivo",
          description: error instanceof Error ? error.message : "Formato invalido o archivo corrupto",
          variant: "destructive",
        });
      } finally { if (request === fileRequest.current) setIsReading(false); }
    },
    [toast],
  );

  const goPreview = () => {
    if (!validateImportMapping(headers, mapping)) {
      toast({ title: "Asigná columnas diferentes para descripción y precio", variant: "destructive" });
      return;
    }

    setStep("preview");
  };

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!currentCompanyId) throw new Error("Selecciona una empresa activa para importar");
      if (!selectedPriceListStillExists) {
        throw new Error(
          "La lista seleccionada ya no esta disponible. Recarga Importaciones e intenta de nuevo",
        );
      }
      if (validRows.length === 0) {
        throw new Error("No hay filas validas para importar");
      }
      if (!selectedPriceListId) throw new Error("Selecciona una lista de precios");

      if (!validateImportMapping(headers, mapping)) throw new Error("Revisá el mapeo");
      if (!attemptRef.current) {
        // Resolve and validate the complete payload BEFORE creating the version.
        const aliases = await fetchAllPages(() => supabase.from("item_aliases")
          .select("item_id, alias, is_supplier_code")
          .eq("company_id", currentCompanyId).order("id"));
        const id = crypto.randomUUID();
        const lines: ImportLineInsert[] = validRows.map(row => {
          const match = matchImportLine({
            supplierCode: row.supplier_code,
            rawDescription: row.raw_description,
            aliases,
          });
          return {
            id: crypto.randomUUID(),
            company_id: currentCompanyId,
            version_id: id,
            supplier_code: row.supplier_code || null,
            raw_description: row.raw_description,
            price: row.price,
            item_id: match.itemId,
            match_status: match.itemId ? "MATCHED" : "PENDING",
            match_reason: match.reason,
          };
        });
        attemptRef.current = { id, companyId: currentCompanyId, listId: selectedPriceListId, notes, lines };
      }
      const attempt = attemptRef.current;
      if (attempt.companyId !== currentCompanyId) throw new Error("La empresa cambió; esta importación no puede continuar.");
      // Retry the identical UUIDs after an uncertain response. Ignore conflicts on
      // those UUIDs rather than creating duplicate versions or rows.
      setHasStartedWrite(true);
      setProgress({ completed: 0, total: attempt.lines.length });
      const { error: versionError } = await supabase.from("price_list_versions").upsert({
        id: attempt.id, company_id: attempt.companyId, price_list_id: attempt.listId, notes: attempt.notes || null,
      }, { onConflict: "id", ignoreDuplicates: true });
      if (versionError) throw versionError;

      const allLines = attempt.lines;
      for (let index = 0; index < allLines.length; index += 500) {
        const batch = allLines.slice(index, index + 500);
        await insertPriceListLines(batch);
        setProgress({ completed: index + batch.length, total: allLines.length });
      }
      // Confirm that all rows are visible to the caller, even after a retry.
      const { count, error: countError } = await supabase.from("price_list_lines")
        .select("id", { count: "exact", head: true })
        .eq("company_id", attempt.companyId).eq("version_id", attempt.id);
      if (countError) throw countError;
      if (count !== allLines.length) throw new Error("No se confirmó el total de filas guardadas. Reintentá sin cambiar el archivo.");

      return {
        total: allLines.length,
        matched: allLines.filter((line) => line.match_status === "MATCHED").length,
      };
    },
    onSuccess: (result) => {
      setResult(result);
      setStep("done");
      setHasStartedWrite(false);
      attemptRef.current = null;
      void queryClient.invalidateQueries({ queryKey: queryKeys.imports.priceLists(currentCompanyId) });
      toast({
        title: `Importacion completada: ${result.total} lineas, ${result.matched} matcheadas`,
      });
    },
    onError: (error: unknown) =>
      toast({
        title: "No se pudo confirmar la importación",
        description: getErrorMessage(error),
        variant: "destructive",
      }),
  });

  const reset = () => {
    if (hasStartedWrite || importMutation.isPending) return;
    fileRequest.current++;
    attemptRef.current = null;
    setProgress(null);
    setResult(null);
    setFileError(null);
    setFileName("");
    setIsReading(false);
    setStep("upload");
    setRawRows([]);
    setHeaders([]);
    setMapping({ supplier_code: "", description: "", price: "" });
    setSelectedPriceListId("");
    setNotes("");
  };

  return {
    goPreview,
    handleFileUpload,
    isReading, fileError, fileName, progress, result, hasStartedWrite,
    nonEmptyCount, issues: validation.issues, emptyCount: validation.empty,
    priceListsQuery, selectedPriceListStillExists,
    headers,
    importMutation,
    mapping,
    notes,
    previewData,
    priceLists,
    rawRows,
    reset,
    selectedPriceListId,
    setMapping,
    setNotes,
    setSelectedPriceListId,
    setStep,
    step,
    validRows,
  };
}
