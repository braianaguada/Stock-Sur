import { Button } from "@/components/ui/button";
import { useState } from "react";
import { getErrorMessage } from "@/lib/errors";

export function DocumentSaveRecoveryNotice({ attachments, busy, recover, onRecovered }: {
  attachments?: boolean;
  busy: boolean;
  recover: () => Promise<{ status: "SAVED" | "CLOSED"; documentId: string | null } | null>;
  onRecovered: (result: { status: "SAVED" | "CLOSED"; documentId: string | null }) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  return <section role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-400/60 bg-amber-500/5 p-3">
    <div className="min-w-0 flex-1 text-sm">
      <p className="font-semibold">Guardado pendiente de verificar</p>
      <p className="text-muted-foreground">Recuperá el documento existente o cerrá de forma segura un intento que no se registró. No se emitirán comprobantes ni se repetirán operaciones.</p>
      {attachments && <p className="text-muted-foreground">Si había adjuntos pendientes, revisá el borrador recuperado. Puede ser necesario volver a elegir los archivos no guardados.</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
    <Button variant="outline" disabled={busy} onClick={async () => {
      setError(null);
      try { const result = await recover(); if (result) onRecovered(result); }
      catch (reason) { setError(getErrorMessage(reason)); }
    }}>{busy ? "Verificando…" : "Verificar intento"}</Button>
  </section>;
}
