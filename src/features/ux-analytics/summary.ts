import { UX_GRID_SIZE } from "./catalog";
import type { UxSummaryRow } from "./api";

export function summarizeUxRows(rows: UxSummaryRow[]) {
  const cells = Array<number>(UX_GRID_SIZE * UX_GRID_SIZE).fill(0);
  const clicks = new Map<string, number>();
  const outcomes = new Map<string, { start: number; success: number; error: number }>();
  let views = 0;
  for (const row of rows) {
    if (row.kind === "view") views += row.count;
    else if (row.kind === "click") {
      if (row.cell >= 0 && row.cell < cells.length) cells[row.cell] += row.count;
      clicks.set(row.control, (clicks.get(row.control) ?? 0) + row.count);
    } else {
      const counts = outcomes.get(row.control) ?? { start: 0, success: 0, error: 0 };
      counts[row.kind] += row.count;
      outcomes.set(row.control, counts);
    }
  }
  return {
    views, cells, clicks: Array.from(clicks).sort((a, b) => b[1] - a[1]),
    outcomes: Array.from(outcomes).sort((a, b) => b[1].start - a[1].start),
  };
}
