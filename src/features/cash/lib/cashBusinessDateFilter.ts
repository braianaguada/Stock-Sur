import { businessDateFromTimestamp } from "@/lib/formatters";

/** Boundary of a business date in the same zone used by the Caja UI.
 * Search around UTC midnight to handle historical offset changes as well.
 */
function startOfBusinessDate(date: string): string {
  const utc = Date.parse(`${date}T00:00:00Z`);
  let before = utc - 86400000;
  let after = utc + 86400000;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (businessDateFromTimestamp(new Date(middle).toISOString()) < date) before = middle;
    else after = middle;
  }
  return new Date(after).toISOString();
}

export function validatedCashBusinessDate(date: string | null): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000")) return null;
  const utc = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === date ? date : null;
}

export function cashDocumentDateFilter(date: string): string {
  if (!validatedCashBusinessDate(date)) throw new Error("Seleccioná una fecha operativa válida.");
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + 1);
  const start = startOfBusinessDate(date);
  const end = startOfBusinessDate(utc.toISOString().slice(0, 10));
  // Keep remitos issued on the operative day OR created during that local day.
  // Apply this before pagination, never after fetching the most recent documents.
  return `issue_date.eq.${date},and(created_at.gte.${start},created_at.lt.${end})`;
}
