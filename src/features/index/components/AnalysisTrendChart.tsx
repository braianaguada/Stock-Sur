import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { TrendPoint } from "../analysis-model";
import { formatMoney } from "@/lib/formatters";

const compact = new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 });
function label(value: string) { return value.slice(8, 10) + "/" + value.slice(5, 7); }
export default function AnalysisTrendChart({ points }: { points: TrendPoint[] }) {
  return <div className="h-56 w-full min-w-0 sm:h-64" role="img" aria-label="Evolución del importe por fecha, con comparación cuando disponible">
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={points} accessibilityLayer margin={{ top: 10, right: 9, bottom: 7, left: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="date" tickFormatter={label} tick={{ fontSize: 10 }} minTickGap={24} />
        <YAxis width={64} tickFormatter={(value) => `$${compact.format(Number(value))}`} tick={{ fontSize: 10 }} />
        <Tooltip labelFormatter={(value) => label(String(value))} formatter={(value: number, name: string) => [formatMoney(value), name === "previous" ? "Comparación" : "Período seleccionado"]} />
        <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" />
        <Line type="linear" dataKey="value" stroke="hsl(var(--primary))" strokeWidth={2.5} dot={points.length <= 1} isAnimationActive={false} />
        {points.some(point => point.previous !== undefined) ? <Line type="linear" dataKey="previous" stroke="hsl(var(--muted-foreground))" strokeWidth={1.75} strokeDasharray="5 4" dot={points.length <= 1} isAnimationActive={false} /> : null}
      </LineChart>
    </ResponsiveContainer>
  </div>;
}
