import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type NativeHtmlPrintJob = { title: string; html?: string; error?: string };

function printableContent(html: string) {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const css = [...parsed.querySelectorAll("style")].map(node => node.textContent).join("\n");
  // Standalone documents carry their own former print button and style blocks.
  // The active workspace supplies the only controls and never executes document JS.
  parsed.body.querySelectorAll("script,style,button,iframe,object,embed").forEach(node => node.remove());
  parsed.body.querySelectorAll("*").forEach(node => {
    for (const attr of [...node.attributes]) if (/^on/i.test(attr.name)) node.removeAttribute(attr.name);
  });
  if (!css || !parsed.body.textContent?.trim()) throw Error("Documento incompleto");
  return {
    css, body: parsed.body.innerHTML,
    preview: `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${css}</style></head><body>${parsed.body.innerHTML}</body></html>`,
  };
}

export function NativeHtmlPrintWorkspace({ job, isCurrent, onClose, onRetry }: {
  job: NativeHtmlPrintJob; isCurrent: () => boolean; onClose: () => void; onRetry?: () => void;
}) {
  const content = useMemo(() => { try { return job.html ? printableContent(job.html) : null; } catch { return null; } }, [job.html]);
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(isCurrent);
  latest.current = isCurrent;
  const printed = useRef(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const effectiveError = job.error || (job.html && !content ? "No se pudo preparar el documento completo." : null);
  function print() {
    if (!latest.current() || !root.current?.isConnected) return;
    printed.current = true;
    try { window.focus(); window.print(); setError(null); }
    catch { setError("No se abrió la impresión. Volvé a intentar con Imprimir ahora."); }
  }
  useEffect(() => {
    if (!content || !root.current) return;
    const node = root.current;
    const previousTitle = document.title;
    document.title = job.title;
    let cancelled = false;
    let timer: number;
    const images = [...node.querySelectorAll("img")];
    const wait = Promise.all([document.fonts?.ready, ...images.map(img => img.complete ? Promise.resolve() : new Promise<void>(resolve => {
      img.addEventListener("load", () => resolve(), { once: true });
      img.addEventListener("error", () => resolve(), { once: true });
    }))]);
    setReady(false);
    void Promise.race([wait, new Promise<void>(resolve => {timer=window.setTimeout(resolve,3000);})]).then(() => {
      window.clearTimeout(timer);
      if (cancelled || !latest.current() || !node.isConnected) return;
      // Do not silently print a broken attachment; operator can reload.
      if (images.some(img => !img.complete || !img.naturalWidth)) {
        setError("Una imagen no pudo cargarse. Cerrá y reintentá para obtener el documento completo.");
        return;
      }
      setReady(true);
      window.requestAnimationFrame(() => {
        if (cancelled || printed.current || !latest.current() || !node.isConnected || !document.hasFocus() || navigator.userActivation?.isActive === false) return;
        printed.current=true;
        try { window.focus(); window.print(); }
        catch {setError("No se abrió la impresión automáticamente. Usá Imprimir ahora.");}
      });
    });
    return () => { cancelled=true;window.clearTimeout(timer);if(document.title===job.title)document.title=previousTitle; };
  }, [content,job.title]);

  return <>
    {content && createPortal(<div ref={root} id="stock-sur-html-print" aria-hidden="true">
      <style>{`#stock-sur-html-print{display:none}@media print{
        ${content.css}
        html,body,html body[data-scroll-locked]{overflow:visible!important;height:auto!important;max-height:none!important;background:#fff!important}
        body > *:not(#stock-sur-html-print){display:none!important}
        #stock-sur-html-print{display:block!important;position:static!important;inset:auto!important;max-width:none!important;overflow:visible!important;pointer-events:auto!important}
      }`}</style>
      <div dangerouslySetInnerHTML={{__html:content.body}} />
    </div>,document.body)}
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="flex h-[min(94dvh,960px)] max-w-[min(96vw,1140px)] flex-col gap-0 overflow-hidden p-0 sm:p-0">
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-14">
          <DialogTitle>Imprimir documento</DialogTitle><DialogDescription>{job.title}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto bg-muted p-3">
          {effectiveError ? <div role="alert" className="rounded-lg border bg-card p-4 text-sm text-destructive">{effectiveError}</div> :
           content ? <iframe title="Vista previa de impresión" className="h-full w-full rounded bg-white" sandbox="" srcDoc={content.preview} /> :
           <div role="status" className="rounded-lg border bg-card p-5 text-center text-sm">Preparando documento…</div>}
        </div>
        <DialogFooter className="shrink-0 border-t bg-card px-4 py-3">
          {error ? <p role="alert" className="mr-auto text-sm text-destructive">{error}</p> : ready ? <p className="mr-auto text-xs text-muted-foreground">Si no aparece la impresión del navegador, pulsá Imprimir ahora.</p> : null}
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
          {effectiveError && onRetry ? <Button onClick={onRetry}>Reintentar</Button> : <Button disabled={!ready || !!effectiveError} onClick={print}><Printer className="mr-2 h-4 w-4" />Imprimir ahora</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
