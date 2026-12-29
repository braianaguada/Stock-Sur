import { StockExistence } from "@/components/common/StockExistence";

/** Kept as a compatibility wrapper for pricing screens; no demand profile is inferred here. */
export function StockBadge({ total, unit }: { total: number | undefined | null; unit?: string | null }) {
  return <StockExistence total={total} unit={unit} />;
}
