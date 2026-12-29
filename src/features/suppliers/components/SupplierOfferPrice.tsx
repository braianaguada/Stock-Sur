import { cn } from "@/lib/utils";

function formatSupplierPrice(value: number, currency: "ARS" | "USD",precision:number) {
  if(value>0&&value<0.000001)return `< ${currency} 0,000001`;
  return `${currency} ${value.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: value>0&&value<0.01?6:precision,
  })}`;
}

export function SupplierOfferPrice({
  value,
  currency,
  className, precision=2,
}: {
  value: number;
  currency: "ARS" | "USD";
  className?: string;
  precision?:number;
}) {
  return (
    <span className={cn("whitespace-nowrap text-right font-semibold tabular-nums", className)}>
      {formatSupplierPrice(value, currency,precision)}
    </span>
  );
}
