import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { formatMoney } from "@/lib/formatters";
import type { AccountStatementSummary } from "@/features/customer-account/lib/accountStatement";

export function AccountReconciliationNotice({summary,action}:{summary:AccountStatementSummary;action?:ReactNode}){
  const adjustments=summary.unallocatedAdjustments??0;
  const debt=summary.uncertainDebt??0;
  if(adjustments<=0&&debt<=0)return null;
  return <div role="status" className="flex min-w-0 flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-600/30 bg-amber-500/5 p-3">
    <div className="flex min-w-0 flex-1 items-start gap-2.5">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true"/>
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-semibold">Ajustes por conciliar: {formatMoney(adjustments)}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">Hay créditos de ajuste sin imputación inequívoca. El saldo total conserva todos los movimientos registrados; la deuda provisional de estas cuentas es <strong className="font-semibold text-foreground">{formatMoney(debt)}</strong> y no se presenta como vencida ni a vencer confirmada hasta conciliarlos.</p>
      </div>
    </div>
    {action}
  </div>;
}
