export const QUOTE_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Borrador",
  SENT: "Enviado",
  ACCEPTED: "Aceptado",
  REJECTED: "Rechazado",
};

export const QUOTE_STATUS_TONE: Record<string, "muted" | "info" | "success" | "danger"> = {
  DRAFT: "muted", SENT: "info", ACCEPTED: "success", REJECTED: "danger",
};
