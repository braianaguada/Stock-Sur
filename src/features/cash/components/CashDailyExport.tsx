import { useEffect, useRef, useState } from "react";
import { ChevronDown, Copy, Download } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { getErrorMessage } from "@/lib/errors";
import { downloadBlob } from "@/lib/browser-download";
import { dailyReportHtml, dailyReportTsv, loadDailyReport } from "../daily-report";


export function CashDailyExport({ companyId, date, compact = false }: { companyId: string; date: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const context = useRef({ companyId, date });
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  context.current = { companyId, date };
  const exportReport = async (mode: "copy" | "file") => {
    setBusy(true);
    try {
      const fileName = `Caja-${date}.xlsx`;
      const rows = await loadDailyReport(companyId, date);
      if (!mounted.current || context.current.companyId !== companyId || context.current.date !== date) return;
      if (!rows.length) { toast({ title: "No hay movimientos para exportar" }); return; }
      if (mode === "copy") {
        if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
          await navigator.clipboard.write([new ClipboardItem({
            "text/plain": new Blob([dailyReportTsv(rows)], { type: "text/plain" }),
            "text/html": new Blob([dailyReportHtml(rows)], { type: "text/html" }),
          })]);
        } else {
          await navigator.clipboard.writeText(dailyReportTsv(rows));
        }
        toast({ title: `${rows.length} movimientos copiados`, description: "Pegalos en la primera celda vacía de tu Excel." });
      } else {
        const { dailyReportWorkbook } = await import("../daily-report-workbook");
        const bytes = await dailyReportWorkbook(rows);
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        if (!mounted.current || context.current.companyId !== companyId || context.current.date !== date) return;
        downloadBlob(blob, fileName);
        toast({ title: "Descarga de Excel iniciada", description: fileName });
      }
    } catch (error) {
      if (!mounted.current || context.current.companyId !== companyId || context.current.date !== date) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast({ title: "No se pudo exportar Caja", description: getErrorMessage(error, "Intenta nuevamente."), variant: "destructive" });
    } finally { if (mounted.current) setBusy(false); }
  };
  const choices = <>
    <Button type="button" variant="outline" disabled={busy} onClick={() => void exportReport("copy")}><Copy className="mr-2 h-4 w-4" />Copiar para Excel</Button>
    <Button type="button" variant="outline" disabled={busy} onClick={() => void exportReport("file")}><Download className="mr-2 h-4 w-4" />{busy ? "Preparando…" : "Excel del día"}</Button>
  </>;
  if (!compact) return choices;
  return <Dialog><DialogTrigger asChild><Button type="button" variant="outline" disabled={busy}>Excel del día <ChevronDown className="ml-2 size-4"/></Button></DialogTrigger>
    <DialogContent className="sm:max-w-sm"><DialogHeader><DialogTitle>Exportar Caja</DialogTitle><DialogDescription>Jornada completa, sin depender de los filtros ni de la página. Por compatibilidad con el Excel, los ajustes por devolución figuran en Servicios / remito; no representan un medio de pago ni efectivo físico.</DialogDescription></DialogHeader><div className="grid gap-2">{choices}</div></DialogContent>
  </Dialog>;
}
