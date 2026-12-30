import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import { escapeHtml, escapeHtmlWithLineBreaks } from "@/lib/print";
import { businessDateFromTimestamp, formatBusinessDate } from "@/lib/formatters";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { searchIncludes } from "@/lib/search";
import { getErrorMessage } from "@/lib/errors";
import type { QuoteLineRow, QuoteListRow } from "@/features/quotes/types";

type ToastFn = (params: { title: string; description?: string; variant?: "default" | "destructive" }) => void;
const EMPTY_QUOTES: QuoteListRow[] = [];
const EMPTY_QUOTE_LINES: QuoteLineRow[] = [];

// Historic format is a consultation/archive only. New commercial quotes are
// created exclusively by the atomic Documentos workflow.
export function useQuotesFlow({ appName, currentCompanyId, toast }: {
  appName: string;
  currentCompanyId: string | null;
  toast: ToastFn;
}) {
  const [search, setSearch] = useState("");
  const [detailDialogOpen, setDetailDialogOpen] = useState(false);
  const [selection, setSelection] = useState<{companyId: string; id: string} | null>(null);
  const selectedQuoteId = selection?.companyId === currentCompanyId ? selection.id : null;
  const setSelectedQuoteId = (id: string | null) => setSelection(id && currentCompanyId ? {companyId: currentCompanyId, id} : null);
  const deferredSearch = useDeferredValue(search);
  const activeCompany = useRef(currentCompanyId);
  activeCompany.current = currentCompanyId;
  const [printJob, setPrintJob] = useState<{companyId:string; title:string; html:string} | null>(null);
  useEffect(() => {
    setDetailDialogOpen(false); setSelection(null); setSearch(""); setPrintJob(null);
  }, [currentCompanyId]);
  const quotesQuery = useQuery({
    queryKey: queryKeys.quotes.list(currentCompanyId, ""),
    enabled: Boolean(currentCompanyId),
    queryFn: () => fetchAllPages(() => supabase.from("quotes").select("*, customers(name)").eq("company_id", currentCompanyId!)
      .order("created_at", { ascending: false }).order("id")),
  });
  const allQuotes = (quotesQuery.data ?? EMPTY_QUOTES) as QuoteListRow[];
  const quotes = useMemo(() => allQuotes.filter(quote => searchIncludes(`${quote.customer_name ?? quote.customers?.name ?? ""} ${quote.quote_number}`, deferredSearch)), [allQuotes, deferredSearch]);
  const selectedQuote = allQuotes.find(quote => quote.id === selectedQuoteId) ?? null;
  const quoteLinesQuery = useQuery({
    queryKey: queryKeys.quotes.lines(currentCompanyId, selectedQuoteId),
    enabled: Boolean(currentCompanyId && selectedQuoteId && detailDialogOpen),
    queryFn: () => fetchAllPages(() => supabase.from("quote_lines").select("*, items(name, sku)").eq("company_id", currentCompanyId!).eq("quote_id", selectedQuoteId!).order("id")),
  });
  const quoteLines = quoteLinesQuery.data ?? EMPTY_QUOTE_LINES;

  const [exportingId, setExportingId] = useState<string | null>(null);
  const exportLock = useRef(false);
  const exportPDF = async (quote: QuoteListRow) => {
    if (!currentCompanyId || quote.company_id !== currentCompanyId || exportLock.current) return;
    exportLock.current = true;
    setExportingId(quote.id);
    try {
      const data = await fetchAllPages(() => supabase.from("quote_lines").select("*").eq("company_id", currentCompanyId).eq("quote_id", quote.id).order("id"));
      if (activeCompany.current !== currentCompanyId) return;
      if (!data.length) throw new Error("El presupuesto no tiene líneas verificables para exportar.");
      const linesHtml = ((data ?? []) as QuoteLineRow[]).map(line =>
        `<tr><td>${escapeHtml(line.description)}</td><td style="text-align:right">${line.quantity}</td><td style="text-align:right">$${Number(line.unit_price).toLocaleString("es-AR", { minimumFractionDigits: 2 })}</td><td style="text-align:right">$${Number(line.subtotal).toLocaleString("es-AR", { minimumFractionDigits: 2 })}</td></tr>`
      ).join("");
      const title = `Presupuesto #${quote.quote_number}`;
      const html = `<!doctype html><html><head><title>${escapeHtml(title)}</title><style>
        @page{size:A4 portrait;margin:12mm}
        body{font-family:Arial,sans-serif;margin:0;background:#fff;color:#172033}
        main.legacy-quote{max-width:186mm;min-height:272mm;width:100%;padding:3mm;display:flex;flex-direction:column;margin:auto}
        h1{color:#1e293b;border-bottom:2px solid #334155;padding-bottom:10px}
        table{width:100%;border-collapse:collapse;margin-top:20px}thead{display:table-header-group}tr{break-inside:avoid}
        th,td{border:1px solid #e2e8f0;padding:8px 12px;text-align:left}th{background:#f1f5f9}
        .total{font-size:1.2em;font-weight:bold;text-align:right;margin-top:auto;padding-top:20px;break-inside:avoid}
        .meta{color:#475569;margin:5px 0}.history{font-size:10px;color:#64748b}
        @media print{main.legacy-quote{min-height:272mm}}
        </style></head><body><main class="legacy-quote">
        <h1>${escapeHtml(appName)} · ${escapeHtml(title)}</h1>
        <p class="meta">Cliente: <strong>${escapeHtml(quote.customer_name ?? "-")}</strong></p>
        <p class="meta">Fecha: ${formatBusinessDate(businessDateFromTimestamp(quote.created_at))}</p>
        ${quote.notes ? `<p class="meta">Notas: ${escapeHtmlWithLineBreaks(quote.notes)}</p>` : ""}
        <table><thead><tr><th>Descripción</th><th style="text-align:right">Cant.</th><th style="text-align:right">P. Unit.</th><th style="text-align:right">Subtotal</th></tr></thead><tbody>${linesHtml}</tbody></table>
        <p class="total">Total: $${Number(quote.total).toLocaleString("es-AR", { minimumFractionDigits: 2 })}</p>
        <p class="history">Formato histórico · No reemplaza comprobantes fiscales</p></main></body></html>`;
      setPrintJob({companyId:currentCompanyId,title,html});
    } catch (error) {
      if (activeCompany.current === currentCompanyId) toast({title:"No se pudo preparar el PDF",description:getErrorMessage(error),variant:"destructive"});
    } finally { exportLock.current = false; setExportingId(null); }
  };
  return {
    currentCompanyId, detailDialogOpen: detailDialogOpen && Boolean(selectedQuote), exportPDF, exportingId, printJob,
    closePrintJob: () => setPrintJob(null), isPrintCurrent: () => activeCompany.current === printJob?.companyId,
    isLoading: quotesQuery.isLoading, quotesError: quotesQuery.isError, retryQuotes: quotesQuery.refetch, quoteLines,
    quoteLinesLoading: quoteLinesQuery.isLoading, quoteLinesError: quoteLinesQuery.isError, retryQuoteLines: quoteLinesQuery.refetch,
    quotes, search, selectedQuoteId, selectedQuote, setDetailDialogOpen, setSearch, setSelectedQuoteId,
  };
}
