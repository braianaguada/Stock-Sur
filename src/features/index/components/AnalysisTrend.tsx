import { lazy, Suspense } from "react";
import { Card } from "@/components/ui/card";
import { formatBusinessDate, formatMoney } from "@/lib/formatters";
import type { TrendPoint } from "../analysis-model";

const Chart = lazy(() => import("./AnalysisTrendChart"));
export function AnalysisTrend({ title, subtitle, points }: { title: string; subtitle: string; points: TrendPoint[] }) {
  const compared = points.some(point => point.previous !== undefined);
  return <Card className="min-w-0 border-border/70 shadow-none">
    <div className="border-b px-4 py-3"><h2 className="font-semibold">{title}</h2><p className="text-xs text-muted-foreground">{subtitle}</p></div>
    <div className="space-y-3 p-3 sm:p-4">
      {points.length ? <>
        <Suspense fallback={<div className="h-64 rounded-md bg-muted/30" role="status">Cargando gráfico…</div>}><Chart points={points} /></Suspense>
        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground"><span><i className="mr-1 inline-block h-2 w-3 rounded-sm bg-primary" />Período seleccionado</span>{compared ? <span><i className="mr-1 inline-block h-2 w-3 rounded-sm bg-muted-foreground/60" />Comparación equivalente</span> : null}</div>
        <details className="text-xs"><summary className="cursor-pointer text-primary">Ver datos del gráfico</summary>
          <div className="mt-2 max-h-72 overflow-auto rounded-md border divide-y">
            {points.map(point => <div key={point.date} className="flex flex-wrap justify-between gap-2 p-2 tabular-nums"><span>{formatBusinessDate(point.date)}</span><b>{formatMoney(point.value)}</b>{point.previous !== undefined ? <span className="text-muted-foreground">{point.previousDate ? formatBusinessDate(point.previousDate) : "Comparable"}: {formatMoney(point.previous)}</span> : null}</div>)}
          </div>
        </details>
      </> : <p role="status" className="p-6 text-center text-sm text-muted-foreground">No hay datos de evolución disponibles.</p>}
    </div>
  </Card>;
}
