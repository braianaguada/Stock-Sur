import { useId } from "react";

type HistoryPoint = { id: string; date: string; value: number | null; label?: string };
export type HistorySeries = { name: string; color: string; points: HistoryPoint[] };

const money = (number: number) => number.toLocaleString("es-AR", {
  style: "currency", currency: "ARS", maximumFractionDigits: 2,
});
const date = (millis: number) => new Intl.DateTimeFormat("es-AR", {
  day: "2-digit", month: "short", year: "2-digit", timeZone: "America/Argentina/Buenos_Aires",
}).format(millis);

export function CostTimeline({ series }: { series: HistorySeries[] }) {
  const label = useId();
  const prepared = series.map(s => ({ ...s, points: s.points
    .filter(p => Number.isFinite(Date.parse(p.date)))
    .sort((a,b) => Date.parse(a.date)-Date.parse(b.date) || a.id.localeCompare(b.id)) }));
  const values = prepared.flatMap(s => s.points.filter(p => p.value !== null && Number.isFinite(p.value)));
  if (!values.length) return <p className="rounded-md border p-4 text-sm text-muted-foreground">
    Sin valores confirmados en este período. No se estiman precios históricos.
  </p>;
  const dates = prepared.flatMap(s => s.points.map(p => Date.parse(p.date)));
  const first = Math.min(...dates), last = Math.max(...dates);
  const top = Math.max(1, ...values.map(p => Math.max(0,p.value!))) * 1.08;
  const left = 80, right = 660, height = 170;
  const x = (t: number) => first === last ? (left+right)/2 : left+(t-first)/(last-first)*(right-left);
  const y = (v: number) => 18+(1-v/top)*height;
  return <div className="min-w-0 space-y-2">
    <svg viewBox="0 0 690 222" className="block h-auto w-full min-w-0" role="img" aria-labelledby={label}>
      <title id={label}>Evolución de importes por unidad, desde {date(first)} hasta {date(last)}</title>
      {[0, 0.5, 1].map(f => <g key={f} className="text-muted-foreground">
        <line x1={left} x2={right} y1={y(top*f)} y2={y(top*f)} stroke="currentColor" opacity=".2"/>
        <text x={left-6} y={y(top*f)+4} fontSize="10" textAnchor="end" fill="currentColor">{money(top*f)}</text>
      </g>)}
      {prepared.map(s => {
        let path = "", previous = false;
        for (const p of s.points) {
          if (p.value === null || !Number.isFinite(p.value) || p.value < 0) { previous=false;continue; }
          const px=x(Date.parse(p.date)), py=y(p.value);
          path += previous ? ` H ${px} V ${py}` : ` M ${px} ${py}`;
          previous=true;
        }
        return <g key={s.name}>
          <path d={path} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" />
          {s.points.filter(p => p.value !== null && Number.isFinite(p.value) && p.value>=0).map(p=>
            <circle key={p.id} cx={x(Date.parse(p.date))} cy={y(p.value!)} r={3.3} fill={s.color}>
              <title>{s.name} · {date(Date.parse(p.date))} · {money(p.value!)}{p.label ? ` · ${p.label}` : ""}</title>
            </circle>)}
        </g>;
      })}
      <text x={left} y="211" fontSize="11" fill="currentColor" className="text-muted-foreground">{date(first)}</text>
      {first!==last&&<text x={right} y="211" fontSize="11" textAnchor="end" fill="currentColor" className="text-muted-foreground">{date(last)}</text>}
    </svg>
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {prepared.map(s=><span key={s.name} className="flex items-center gap-1.5"><span style={{backgroundColor:s.color}} className="h-2.5 w-2.5 rounded-full" aria-hidden="true"/>{s.name}</span>)}
    </div>
    <p className="text-xs text-muted-foreground">Cada punto es un registro confirmado. Las interrupciones indican períodos sin precio vigente, no un importe cero.</p>
  </div>;
}
