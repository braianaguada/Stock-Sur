import { cn } from "@/lib/utils";
import { StatusBadge } from "@/components/common/VisualSystem";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { formatStockBalance, resolveStockExistence } from "@/lib/stock-existence";

export function StockExistence({ total, unit, low = false, showState = true, withTooltip = true, className }: {
  total?: number | null;
  unit?: string | null;
  low?: boolean;
  showState?: boolean;
  withTooltip?: boolean;
  className?: string;
}) {
  const state = resolveStockExistence(total, low);
  const missing = total == null || !Number.isFinite(total);
  const display = formatStockBalance(total);
  const description = missing ? "No hay datos de existencia" : `Stock actual: ${display}${unit ? ` ${unit}` : ""}`;
  const content = <span data-stock-existence data-state-visible={showState} className={cn("stock-existence", className)} title={withTooltip ? undefined : description} tabIndex={withTooltip ? 0 : undefined}>
    <span data-stock-negative={typeof total === "number" && total < 0} data-stock-missing={missing} className="stock-existence-amount">{display}</span>
    {showState && <StatusBadge tone={state.tone}>{state.label}</StatusBadge>}
  </span>;
  return withTooltip ? <Tooltip><TooltipTrigger asChild>{content}</TooltipTrigger><TooltipContent side="top" className="text-xs">{description}</TooltipContent></Tooltip> : content;
}
