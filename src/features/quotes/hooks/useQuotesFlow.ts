import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { deleteByStrategy } from "@/lib/deleteStrategy";
import { invalidateQuoteQueries } from "@/lib/invalidate";
import { queryKeys } from "@/lib/query-keys";
import { escapeHtml, escapeHtmlWithLineBreaks, openPrintWindow, requestPrintWhenReady, writePrintWindow } from "@/lib/print";
import { businessDateFromTimestamp, formatBusinessDate } from "@/lib/formatters";
import { OCCASIONAL_CUSTOMER_DISPLAY_NAME } from "@/features/documents/utils";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { searchIncludes } from "@/lib/search";
import { getErrorMessage } from "@/lib/errors";
import type { QuoteFormState, QuoteLine, QuoteLineRow, QuoteListRow } from "@/features/quotes/types";

type ToastFn = (params: { title: string; description?: string; variant?: "default" | "destructive" }) => void;

interface QuoteCustomerOption {
  id: string;
  name: string;
}

const EMPTY_CUSTOMERS: QuoteCustomerOption[] = [];
const EMPTY_QUOTES: QuoteListRow[] = [];
const EMPTY_QUOTE_LINES: QuoteLineRow[] = [];
const EMPTY_QUOTE_FORM: QuoteFormState = { customer_id: "", customer_name: "", notes: "" };
const EMPTY_QUOTE_LINE: QuoteLine = { description: "", quantity: 1, unit_price: 0, item_id: null };

export function useQuotesFlow(params: {
  appName: string;
  currentCompanyId: string | null;
  userId: string | null;
  toast: ToastFn;
}) {
  const { appName, currentCompanyId, userId, toast } = params;
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [detailDialogOpen, setDetailDialogOpen] = useState(false);
  const [selection, setSelection] = useState<{companyId: string; id: string} | null>(null);
  const selectedQuoteId = selection?.companyId === currentCompanyId ? selection.id : null;
  const setSelectedQuoteId = (id: string | null) => setSelection(id && currentCompanyId ? {companyId: currentCompanyId, id} : null);
  const [deleteSelection, setDeleteSelection] = useState<{companyId: string; quote: QuoteListRow} | null>(null);
  const quoteToDelete = deleteSelection?.companyId === currentCompanyId ? deleteSelection.quote : null;
  const setQuoteToDelete = (quote: QuoteListRow | null) => setDeleteSelection(quote && currentCompanyId ? {companyId: currentCompanyId, quote} : null);
  const [form, setForm] = useState<QuoteFormState>(EMPTY_QUOTE_FORM);
  const [lines, setLines] = useState<QuoteLine[]>([EMPTY_QUOTE_LINE]);
  const deferredSearch = useDeferredValue(search);
  const activeCompany = useRef(currentCompanyId);
  activeCompany.current = currentCompanyId;
  useEffect(() => {
    setDialogOpen(false); setDetailDialogOpen(false); setSelection(null); setDeleteSelection(null);
    setSearch(""); setForm(EMPTY_QUOTE_FORM); setLines([EMPTY_QUOTE_LINE]);
  }, [currentCompanyId]);

  const customersQuery = useQuery({
    queryKey: queryKeys.quotes.customers(currentCompanyId),
    enabled: Boolean(currentCompanyId),
    queryFn: () => fetchAllPages(() => supabase
        .from("customers")
        .select("id, name")
        .eq("company_id", currentCompanyId!)
        .order("name").order("id")),
  });
  const customers = customersQuery.data ?? EMPTY_CUSTOMERS;

  const quotesQuery = useQuery({
    queryKey: queryKeys.quotes.list(currentCompanyId, ""),
    enabled: Boolean(currentCompanyId),
    queryFn: () => fetchAllPages(() => supabase
        .from("quotes")
        .select("*, customers(name)")
        .eq("company_id", currentCompanyId!)
        .order("created_at", { ascending: false }).order("id")),
  });
  const allQuotes = (quotesQuery.data ?? EMPTY_QUOTES) as QuoteListRow[];
  const quotes = useMemo(() => allQuotes.filter(quote => searchIncludes(`${quote.customer_name ?? quote.customers?.name ?? ""} ${quote.quote_number}`, deferredSearch)), [allQuotes, deferredSearch]);
  const selectedQuote = allQuotes.find(quote => quote.id === selectedQuoteId) ?? null;

  const quoteLinesQuery = useQuery({
    queryKey: queryKeys.quotes.lines(currentCompanyId, selectedQuoteId),
    enabled: Boolean(currentCompanyId && selectedQuoteId && detailDialogOpen),
    queryFn: () => fetchAllPages(() => supabase
        .from("quote_lines")
        .select("*, items(name, sku)")
        .eq("company_id", currentCompanyId!)
        .eq("quote_id", selectedQuoteId!).order("id")),
  });
  const quoteLines = quoteLinesQuery.data ?? EMPTY_QUOTE_LINES;

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!currentCompanyId) throw new Error("Seleccioná una empresa antes de crear un presupuesto");

      const validLines = lines.filter((line) => line.description.trim());
      if (validLines.length === 0) throw new Error("Agregá al menos una línea");
      if (validLines.some(line => !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.unit_price) || line.unit_price < 0)) throw new Error("Revisá las cantidades y los precios: deben ser válidos.");

      const total = validLines.reduce((sum, line) => sum + line.quantity * line.unit_price, 0);
      const customerName = form.customer_id
        ? customers.find((customer) => customer.id === form.customer_id)?.name ?? form.customer_name
        : form.customer_name || OCCASIONAL_CUSTOMER_DISPLAY_NAME;

      const { data: quote, error } = await supabase
        .from("quotes")
        .insert({
          company_id: currentCompanyId,
          customer_id: form.customer_id || null,
          customer_name: customerName,
          notes: form.notes || null,
          total,
          created_by: userId,
        })
        .select("id")
        .single();
      if (error) throw error;

      const lineInserts = validLines.map((line) => ({
        company_id: currentCompanyId,
        quote_id: quote.id,
        description: line.description,
        quantity: line.quantity,
        unit_price: line.unit_price,
        subtotal: line.quantity * line.unit_price,
        item_id: line.item_id,
      }));
      const { error: linesError } = await supabase.from("quote_lines").insert(lineInserts);
      if (linesError) throw linesError;
    },
    onSuccess: () => {
      invalidateQuoteQueries(qc);
      setDialogOpen(false);
      toast({ title: "Presupuesto creado" });
    },
    onError: (error: unknown) => toast({
      title: "Error",
      description: error instanceof Error ? error.message : "Error desconocido",
      variant: "destructive",
    }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!currentCompanyId) throw new Error("Seleccioná una empresa.");
      // quote_lines.quote_id has ON DELETE CASCADE; let PostgreSQL remove both
      // in one statement instead of deleting lines before an error on the header.
      await deleteByStrategy({ table: "quotes", id, eq: {company_id: currentCompanyId} });
    },
    onSuccess: () => {
      invalidateQuoteQueries(qc);
      setQuoteToDelete(null);
      toast({ title: "Presupuesto eliminado" });
    },
    onError: (error) => toast({title: "No se pudo eliminar el presupuesto", description: getErrorMessage(error), variant: "destructive"}),
  });

  const addLine = () => setLines([...lines, EMPTY_QUOTE_LINE]);
  const removeLine = (index: number) => setLines(lines.filter((_, currentIndex) => currentIndex !== index));
  const updateLine = (index: number, field: keyof QuoteLine, value: QuoteLine[keyof QuoteLine]) => {
    const updated = [...lines];
    updated[index] = { ...updated[index], [field]: value };
    setLines(updated);
  };

  const [exportingId, setExportingId] = useState<string | null>(null);
  const exportLock = useRef(false);
  const exportPDF = async (quote: QuoteListRow) => {
    if (!currentCompanyId || exportLock.current) return;
    const windowRef = openPrintWindow("<!doctype html><html><head><title>Preparando presupuesto</title></head><body><p>Preparando presupuesto…</p></body></html>");
    if (!windowRef) { toast({title:"No se pudo abrir el PDF", description:"Permití ventanas emergentes y reintentá.", variant:"destructive"}); return; }
    exportLock.current = true;
    setExportingId(quote.id);
    try {
      const data = await fetchAllPages(() => supabase
      .from("quote_lines")
      .select("*")
      .eq("company_id", currentCompanyId)
      .eq("quote_id", quote.id).order("id"));
      if (activeCompany.current !== currentCompanyId) { windowRef.close(); return; }
      if (!data.length) throw new Error("El presupuesto no tiene líneas verificables para exportar.");
        const linesHtml = ((data ?? []) as QuoteLineRow[]).map((line) =>
          `<tr><td>${escapeHtml(line.description)}</td><td style="text-align:right">${line.quantity}</td><td style="text-align:right">$${Number(line.unit_price).toLocaleString("es-AR", { minimumFractionDigits: 2 })}</td><td style="text-align:right">$${Number(line.subtotal).toLocaleString("es-AR", { minimumFractionDigits: 2 })}</td></tr>`,
        ).join("");

        if (windowRef.closed) return;
        writePrintWindow(windowRef, `<!DOCTYPE html><html><head><title>Presupuesto #${quote.quote_number}</title>
          <style>body{font-family:Arial,sans-serif;padding:40px;max-width:800px;margin:0 auto}
          h1{color:#1e293b;border-bottom:3px solid #d97706;padding-bottom:10px}
          table{width:100%;border-collapse:collapse;margin-top:20px}
          th,td{border:1px solid #e2e8f0;padding:8px 12px;text-align:left}
          th{background:#f1f5f9}
          .total{font-size:1.2em;font-weight:bold;text-align:right;margin-top:20px}
          .meta{color:#64748b;margin:5px 0}
          @media print{button{display:none}}</style></head><body>
          <h1>${escapeHtml(appName)} - Presupuesto #${quote.quote_number}</h1>
          <p class="meta">Cliente: <strong>${escapeHtml(quote.customer_name ?? "-")}</strong></p>
          <p class="meta">Fecha: ${formatBusinessDate(businessDateFromTimestamp(quote.created_at))}</p>
          ${quote.notes ? `<p class="meta">Notas: ${escapeHtmlWithLineBreaks(quote.notes)}</p>` : ""}
          <table><thead><tr><th>Descripción</th><th style="text-align:right">Cant.</th><th style="text-align:right">P. Unit.</th><th style="text-align:right">Subtotal</th></tr></thead>
          <tbody>${linesHtml}</tbody></table>
          <p class="total">Total: $${Number(quote.total).toLocaleString("es-AR", { minimumFractionDigits: 2 })}</p>
          <button onclick="window.print()" style="margin-top:20px;padding:8px 16px;cursor:pointer">Imprimir / Guardar PDF</button>
          </body></html>`);
        await requestPrintWhenReady(windowRef, () => activeCompany.current === currentCompanyId);
    } catch (error) {
      if (!windowRef.closed) windowRef.close();
      toast({title: "No se pudo preparar el PDF", description: getErrorMessage(error), variant: "destructive"});
    } finally { exportLock.current = false; setExportingId(null); }
  };

  const openCreate = () => {
    setForm(EMPTY_QUOTE_FORM);
    setLines([EMPTY_QUOTE_LINE]);
    setDialogOpen(true);
  };

  return {
    addLine,
    currentCompanyId,
    customers,
    deleteMutation,
    detailDialogOpen: detailDialogOpen && Boolean(selectedQuote),
    dialogOpen,
    exportPDF,
    exportingId,
    form,
    isLoading: quotesQuery.isLoading,
    quotesError: quotesQuery.isError,
    retryQuotes: quotesQuery.refetch,
    lines,
    openCreate,
    quoteLines,
    quoteLinesLoading: quoteLinesQuery.isLoading,
    quoteLinesError: quoteLinesQuery.isError,
    retryQuoteLines: quoteLinesQuery.refetch,
    quoteToDelete,
    quotes,
    removeLine,
    saveMutation,
    search,
    selectedQuoteId,
    selectedQuote,
    setDetailDialogOpen,
    setDialogOpen,
    setForm,
    setQuoteToDelete,
    setSearch,
    setSelectedQuoteId,
    updateLine,
  };
}
