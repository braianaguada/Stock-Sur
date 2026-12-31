import { useRef, useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** A loaded, sandboxed preview in the current tab. Native frame printing
 * avoids transient popup blocks and never prints the application chrome. */
export function SettlementPrintPreview({ html, onClose }: { html: string; onClose: () => void }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const print = () => {
    if (!ready || !frameRef.current?.contentWindow) return;
    try {
      frameRef.current.contentWindow.focus();
      frameRef.current.contentWindow.print();
      setError(false);
    } catch { setError(true); }
  };
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="flex h-[min(92dvh,900px)] max-w-[min(96vw,1170px)] flex-col gap-0 overflow-hidden p-0">
      <DialogHeader className="shrink-0 border-b px-4 py-3 pr-14">
        <DialogTitle>Vista previa de rendición</DialogTitle>
        <DialogDescription>Hoja A4 horizontal. Incluye únicamente los datos guardados del rango elegido.</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 bg-muted">
        <iframe title="Rendición lista para imprimir" ref={frameRef} srcDoc={html} sandbox="allow-same-origin allow-modals"
          onLoad={() => setReady(true)} className="h-full w-full border-0" />
      </div>
      <DialogFooter className="shrink-0 border-t bg-card px-4 py-3">
        {error ? <p role="alert" className="text-sm text-destructive">No se pudo abrir la impresión. Reintentá.</p> : null}
        <Button type="button" variant="outline" onClick={onClose}>Cerrar</Button>
        <Button type="button" disabled={!ready} onClick={print}><Printer className="mr-2 h-4 w-4" /> Imprimir / Guardar PDF</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
