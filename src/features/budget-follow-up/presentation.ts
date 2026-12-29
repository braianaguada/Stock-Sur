import type { BudgetTrackingState, AgendaBudget, FollowUpDraft } from "./types";
import type { MetricTone } from "@/components/ui/metric-tone";
import { formatDocumentNumber } from "@/lib/formatters";
import { resolveDocumentRecipient } from "@/features/documents/utils";

export const trackingLabels: Record<BudgetTrackingState, string> = {
  OVERDUE: "Contacto atrasado", DUE_TODAY: "Contactar hoy", EXPIRED: "Vencido",
  UPCOMING: "En seguimiento", UNSCHEDULED: "Sin seguimiento", RESOLVED: "Resuelto", DRAFT: "Borrador",
};

export const trackingTones: Record<BudgetTrackingState, MetricTone> = {
  OVERDUE: "danger", DUE_TODAY: "warning", EXPIRED: "warning", UPCOMING: "info",
  UNSCHEDULED: "muted", RESOLVED: "success", DRAFT: "muted",
};

export const agendaNumber = (row: AgendaBudget) =>
  row.document_number === null ? "Borrador" : formatDocumentNumber(row.point_of_sale, row.document_number);

export function agendaCustomer(row: AgendaBudget) {
  const identity = resolveDocumentRecipient(row);
  return identity.secondaryName ? `${identity.primaryName} · ${identity.secondaryName}` : identity.primaryName;
}

export function followUpDraft(row: AgendaBudget): FollowUpDraft {
  return { priority: row.followUp?.priority ?? "NORMAL", nextContactOn: row.followUp?.next_contact_on ?? "", notes: row.followUp?.notes ?? "" };
}

export function followUpMessage(row: AgendaBudget) {
  return `Hola, ¿cómo estás? Quería consultar si pudiste revisar el presupuesto N.º ${agendaNumber(row)}. Si necesitás aclarar algo o actualizarlo, quedamos a disposición. ¡Gracias!`;
}

function csvCell(value: string | number | null) {
  let text = String(value ?? "");
  if (/^[\s]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

// Page export is explicitly labeled: don't pretend the visible rows are the entire result.
export function agendaPageCsv(rows: AgendaBudget[]) {
  return "\ufeff" + [
    ["Presupuesto", "Cliente", "Estado documento", "Seguimiento", "Fecha emisión", "Vigencia", "Próximo contacto", "Importe ARS"],
    ...rows.map(row => [agendaNumber(row), agendaCustomer(row), row.status, trackingLabels[row.trackingState],
      row.issue_date, row.valid_until, row.followUp?.next_contact_on ?? null, row.total]),
  ].map(line => line.map(csvCell).join(";")).join("\r\n");
}
