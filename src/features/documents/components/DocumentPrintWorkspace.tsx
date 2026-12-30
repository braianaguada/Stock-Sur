import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import "../document-presentation.css";

export type DocumentPrintJob = {
  key: number;
  title: string;
  html?: string;
  error?: string;
};

function readPrintableHtml(html: string) {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const article = parsed.querySelector("article.stock-doc");
  const styles = Array.from(parsed.querySelectorAll("style")).map(style => style.textContent ?? "").join("\n");
  if (!article || !styles) throw new Error("No se pudo preparar el comprobante completo.");
  return { articleHtml: article.outerHTML, styles };
}

/** Native printing in the active window: no popup, opener policy, sandbox or
 * transient popup permission. Only the isolated print portal is visible on paper.
 * A ready manual button remains available if automatic print is suppressed. */
export function DocumentPrintWorkspace({ job, isCurrent, onClose, onRetry }: {
  job: DocumentPrintJob;
  isCurrent: () => boolean;
  onClose: () => void;
  onRetry: () => void;
}) {
  const printable = useMemo(() => {
    try { return job.html ? readPrintableHtml(job.html) : null; }
    catch { return null; }
  }, [job.html]);
  const printRoot = useRef<HTMLDivElement>(null);
  const currentRef = useRef(isCurrent);
  currentRef.current = isCurrent;
  const attempted = useRef(false);
  const [ready, setReady] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const effectiveError = job.error || (job.html && !printable ? "El comprobante está incompleto. Reintentá." : null);

  useEffect(() => {
    if (!printable) return;
    const previous = document.title;
    document.title = job.title;
    return () => { if (document.title === job.title) document.title = previous; };
  }, [job.title, printable]);

  function invokeNativePrint() {
    if (!currentRef.current() || !printRoot.current?.isConnected) return;
    attempted.current = true;
    try {
      window.focus();
      window.print();
      setPrintError(null);
    } catch {
      setPrintError("El navegador no pudo abrir la impresión. Reintentá con Imprimir ahora o descargá el PDF desde el documento.");
    }
  }

  useEffect(() => {
    if (!printable || !printRoot.current || attempted.current) return;
    const root = printRoot.current;
    let cancelled = false;
    let timer: number | undefined;
    const images = Array.from(root.querySelectorAll("img"));
    const wait = Promise.all([
      document.fonts?.ready,
      ...images.map(image => image.complete ? Promise.resolve() : new Promise<void>(resolve => {
        image.addEventListener("load", () => resolve(), { once: true });
        image.addEventListener("error", () => resolve(), { once: true });
      })),
    ]);
    void Promise.race([wait, new Promise<void>(resolve => { timer = window.setTimeout(resolve, 3000); })]).then(() => {
      if (timer !== undefined) window.clearTimeout(timer);
      if (cancelled || !currentRef.current() || !root.isConnected) return;
      for (const image of images) if (image.hasAttribute("data-company-logo") && (!image.complete || !image.naturalWidth)) image.hidden = true;
      setReady(true);
      // Run after committed DOM/CSS and an animation frame. This is the native
      // main-window API, not a synthetic click or a print inside a new tab.
      window.requestAnimationFrame(() => {
        if (cancelled || attempted.current || !currentRef.current() || !root.isConnected) return;
        if (!document.hasFocus() || navigator.userActivation?.isActive === false) return;
        attempted.current = true;
        try { window.focus(); window.print(); }
        catch { setPrintError("No se abrió la impresión automáticamente. Usá Imprimir ahora."); }
      });
    });
    return () => { cancelled = true; if (timer !== undefined) window.clearTimeout(timer); };
  }, [printable]);

  const portal = printable ? createPortal(
    <div ref={printRoot} id="stock-sur-doc-print" className="stock-doc-print" aria-hidden="true">
      <style>{`#stock-sur-doc-print{display:none}
        @media print{
          ${printable.styles}
          html,body,html body[data-scroll-locked]{margin:0!important;padding:0!important;overflow:visible!important;height:auto!important;max-height:none!important;background:#fff!important}
          body > *:not(#stock-sur-doc-print){display:none!important}
          #stock-sur-doc-print{display:block!important;position:static!important;inset:auto!important;max-width:none!important;overflow:visible!important;pointer-events:auto!important}
        }`}</style>
      <div dangerouslySetInnerHTML={{ __html: printable.articleHtml }} />
    </div>,
    document.body,
  ) : null;

  return <>
    {portal}
    <style>{`@media screen and (min-width: 768px){.stock-doc-print-preview{padding:9mm}.stock-doc-print-preview .stock-doc{display:flex;flex-direction:column;min-height:calc(279mm - 1px);border:0;border-radius:0}.stock-doc-print-preview .stock-doc-content{display:flex;flex:1 0 auto;flex-direction:column}.stock-doc-print-preview .stock-doc-close{margin-top:auto;padding-top:14px}.stock-doc-print-preview .stock-doc-footer{flex-shrink:0}}`}</style>
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="flex h-[min(94dvh,960px)] max-w-[min(96vw,980px)] flex-col gap-0 overflow-hidden p-0 sm:p-0" aria-describedby="print-help">
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-14">
          <DialogTitle>Imprimir documento</DialogTitle>
          <DialogDescription id="print-help">{job.title}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto bg-muted p-3 sm:p-5">
          {effectiveError ? <div role="alert" className="rounded-lg border bg-card p-4 text-sm text-destructive">{effectiveError}</div>
            : !printable ? <div role="status" className="rounded-lg border bg-card p-5 text-center text-sm">Preparando documento y productos...</div>
            : <div className="stock-doc-print-preview mx-auto max-w-[794px] bg-white shadow-sm" onErrorCapture={event => {
                if (event.target instanceof HTMLImageElement && event.target.hasAttribute("data-company-logo")) event.target.hidden = true;
              }} dangerouslySetInnerHTML={{ __html: printable.articleHtml }} />}
        </div>
        <DialogFooter className="shrink-0 border-t bg-card px-4 py-3">
          {printError ? <p role="alert" className="w-full text-sm text-destructive">{printError}</p> : printable && ready ? <p className="mr-auto max-w-sm text-xs text-muted-foreground">Si no aparece la vista del navegador, pulsá Imprimir ahora.</p> : null}
          <Button type="button" variant="outline" onClick={onClose}>Cerrar</Button>
          {effectiveError ? <Button type="button" onClick={onRetry}>Reintentar</Button> : <Button type="button" disabled={!ready || !printable} onClick={invokeNativePrint}><Printer className="mr-2 h-4 w-4" />Imprimir ahora</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
