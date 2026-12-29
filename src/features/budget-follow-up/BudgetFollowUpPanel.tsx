import { useEffect, useRef, useState } from "react";
import { CalendarClock, CheckCircle, ExternalLink, MessageCircle, X } from "lucide-react";
import { AmountDisplay, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DocumentConfirmationDialog } from "@/features/documents/components/DocumentConfirmationDialog";
import { buildWhatsAppUrl } from "@/features/services/share";
import { formatBusinessDate, formatTimestampDate } from "@/lib/formatters";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { useToast } from "@/hooks/use-toast";
import { checkAgendaOperation, saveAgendaFollowUp } from "./api";
import { agendaCustomer, agendaNumber, followUpDraft, followUpMessage, trackingLabels, trackingTones } from "./presentation";
import type { AgendaBudget, FollowUpDraft, FollowUpRequest } from "./types";

type PendingOperation = { requestId: string; documentId: string };
function readPending(key: string): PendingOperation | null {
  try {
    const data: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (data && typeof data === "object" && "requestId" in data && "documentId" in data &&
      typeof data.requestId === "string" && typeof data.documentId === "string") return {requestId:data.requestId, documentId:data.documentId};
  } catch { /* storage may be unavailable */ }
  return null;
}

function writePending(key: string, value: PendingOperation | null): boolean {
  try {
    if (value) {
      sessionStorage.setItem(key, JSON.stringify(value));
      const stored = readPending(key);
      return stored?.requestId === value.requestId && stored.documentId === value.documentId;
    }
    sessionStorage.removeItem(key);
    return sessionStorage.getItem(key) === null;
  } catch { return false; }
}
function errorCode(error: unknown) { return error && typeof error === "object" && "code" in error ? String(error.code) : ""; }

export function BudgetFollowUpPanel({row, companyId, scope, today, canEdit, onRefresh, onClose, onOpenDocument}: {
  row: AgendaBudget; companyId: string; scope: string; today: string; canEdit: boolean;
  onRefresh: () => Promise<unknown>; onClose: () => void; onOpenDocument: () => void;
}) {
  const { toast } = useToast();
  const key = `stock-sur-agenda-pending:${scope}:${row.id}`;
  const [baseline, setBaseline] = useState({ draft: followUpDraft(row), version: row.followUp?.updated_at ?? null });
  const [draft, setDraft] = useState<FollowUpDraft>(baseline.draft);
  const [pending, setPending] = useState<PendingOperation | null>(() => readPending(key));
  const [retryRequest, setRetryRequest] = useState<FollowUpRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const [confirm, setConfirm] = useState<"save" | "contact" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [whatsAppOpen, setWhatsAppOpen] = useState(false);
  const [whatsAppText, setWhatsAppText] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline.draft);
  const changedRemotely = baseline.version !== (row.followUp?.updated_at ?? null);
  const editable = canEdit && row.status === "ENVIADO";
  useNavigationRisk({dirty, busy, protectReload: true});
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const clearPending = () => {
    writePending(key, null);
    if (mounted.current) { setPending(null); setRetryRequest(null); }
  };

  const reset = () => {
    const next = followUpDraft(row);
    setBaseline({ draft: next, version: row.followUp?.updated_at ?? null });
    setDraft(next);
    setMessage(null);
  };

  const submit = async (request: FollowUpRequest) => {
    if (busyRef.current || !editable) return;
    const marker = {requestId: request.requestId, documentId: request.documentId};
    // Fail closed before the RPC if refresh recovery cannot be guaranteed.
    // Do not clear any earlier unresolved marker on a failed retry.
    if (!writePending(key, marker)) {
      setConfirm(null);
      setMessage(pending
        ? "No se inició otro envío: el almacenamiento de sesión no permite conservar la solicitud anterior. Verificá el resultado antes de continuar."
        : "No se registró ninguna operación. El almacenamiento de sesión está bloqueado; habilitalo para poder recuperar el resultado si recargás la página.");
      return;
    }
    busyRef.current = true; setBusy(true); setMessage(null);
    setPending(marker); setRetryRequest(request);
    try {
      const result = await saveAgendaFollowUp(request);
      clearPending();
      if (mounted.current) {
        const next = {priority: result.followUp.priority, nextContactOn: result.followUp.next_contact_on ?? "", notes: result.followUp.notes ?? ""};
        setBaseline({draft: next, version: result.followUp.updated_at}); setDraft(next);
        setConfirm(null);
      }
      if (mounted.current) await onRefresh();
      if (mounted.current) toast({title:request.recordContact ? "Contacto registrado" : "Seguimiento guardado", description:"El documento y sus importes no cambiaron.",variant:"success"});
    } catch (error) {
      if (["40001","42501","22023","55000","23505"].includes(errorCode(error))) {
        clearPending();
        if (mounted.current) setMessage(errorCode(error) === "40001" ? "Otra operación modificó el seguimiento. Actualizá los datos antes de guardar." : "No se pudo guardar. Revisá el estado del presupuesto y tus permisos.");
        if (mounted.current) await onRefresh();
      } else if (mounted.current) {
        setMessage("No pudimos confirmar la respuesta. Verificá la operación o reintentá la misma solicitud: no duplicará el contacto.");
      }
      if (mounted.current) setConfirm(null);
    } finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  };

  const start = () => {
    if (!confirm || changedRemotely || pending || busyRef.current || !editable) return;
    void submit({...draft,companyId,documentId:row.id,requestId:crypto.randomUUID(),
      expectedUpdatedAt:baseline.version,recordContact:confirm === "contact"});
  };

  const inspect = async () => {
    if (!pending || busyRef.current) return;
    busyRef.current = true; setBusy(true); setMessage(null);
    try {
      const applied = await checkAgendaOperation(companyId,row.id,pending.requestId);
      if (mounted.current) await onRefresh();
      if (applied) {
        clearPending();
        if (mounted.current) setMessage("La operación anterior fue registrada. Los datos se volvieron a consultar.");
      } else if (mounted.current) {
        if (retryRequest) setMessage("La operación todavía no figura confirmada. Podés reintentar la misma solicitud.");
        else {
          clearPending();
          setMessage("La operación anterior no figura registrada. Revisá los datos actualizados antes de una nueva confirmación.");
        }
      }
    } catch { if (mounted.current) setMessage("No se pudo verificar la operación. No registres otro contacto hasta comprobar su resultado."); }
    finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  };

  const locked = !editable || busy || Boolean(pending) || changedRemotely;
  const update = (field: keyof FollowUpDraft, value: string) => setDraft(current => ({...current,[field]:value}));
  const expired = row.valid_until !== null && row.valid_until < today;
  return (
    <Card className="min-w-0 border-border shadow-none" aria-label="Detalle del seguimiento">
      <CardContent className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1"><p className="text-xs text-muted-foreground">Detalle · {agendaNumber(row)}</p>
            <h2 className="break-words text-lg font-semibold">{agendaCustomer(row)}</h2>
            <AmountDisplay size="lg" value={row.total} allowHorizontalScroll />
            <div className="flex flex-wrap items-center gap-2"><StatusBadge tone={trackingTones[row.trackingState]}>{trackingLabels[row.trackingState]}</StatusBadge><span className="text-xs text-muted-foreground">{row.status}</span></div>
          </div>
          <Button variant="ghost" size="icon" className="shrink-0" onClick={onClose} aria-label="Cerrar detalle"><X className="h-4 w-4" /></Button>
        </div>
        <dl className="grid grid-cols-2 gap-2 border-y py-3 text-xs">
          <div><dt className="text-muted-foreground">Vigencia</dt><dd className={expired ? "font-semibold text-warning" : "font-medium"}>{row.valid_until ? formatBusinessDate(row.valid_until) : "Sin fecha"}</dd></div>
          <div><dt className="text-muted-foreground">Contactos registrados</dt><dd className="font-medium tabular-nums">{row.followUp?.contact_count ?? 0}</dd></div>
          <div className="col-span-2"><dt className="text-muted-foreground">Último contacto</dt><dd className="font-medium">{row.followUp?.last_contacted_at ? formatTimestampDate(row.followUp.last_contacted_at) : "Sin contacto registrado"}</dd></div>
        </dl>
        {row.price_list_activity_after_quote === true ? <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs leading-5 text-foreground">La lista de precios registró actividad posterior a la creación de este presupuesto. Revisá los valores antes de convertirlo; no se recalculan importes guardados.</p> : null}
        {row.status !== "ENVIADO" ? <p className="text-sm text-muted-foreground">Solo los presupuestos enviados admiten seguimiento operativo.</p> : !canEdit ? <p className="text-sm text-muted-foreground">Solo lectura: no tenés permiso de modificación.</p> : null}
        {changedRemotely ? <div role="alert" className="space-y-2 rounded-lg border border-warning/30 p-3 text-sm"><p>El seguimiento guardado cambió. Revisá la versión actual antes de continuar.</p><Button size="sm" variant="outline" disabled={busy || Boolean(pending)} onClick={reset}>Actualizar formulario</Button></div> : null}
        {pending ? <div role="alert" className="space-y-2 rounded-lg border border-warning/30 p-3 text-sm"><p>Hay una operación pendiente de verificación.</p><Button variant="outline" size="sm" disabled={busy} onClick={() => void inspect()}>Verificar resultado</Button>{retryRequest ? <Button variant="outline" size="sm" disabled={busy} onClick={() => void submit(retryRequest)}>Reintentar misma solicitud</Button> : null}</div> : null}
        {message ? <p role="status" className="text-xs leading-5 text-muted-foreground">{message}</p> : null}
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="agenda-next">Próximo contacto</Label><Input id="agenda-next" type="date" value={draft.nextContactOn} disabled={locked} onChange={event=>update("nextContactOn",event.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="agenda-priority">Prioridad</Label><Select disabled={locked} value={draft.priority} onValueChange={value=>update("priority",value)}><SelectTrigger id="agenda-priority"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="HIGH">Alta</SelectItem><SelectItem value="NORMAL">Normal</SelectItem><SelectItem value="LOW">Baja</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="agenda-note">Nota interna</Label><Textarea id="agenda-note" className="min-h-20 resize-y" maxLength={2000} value={draft.notes} disabled={locked} placeholder="Detalle del próximo contacto..." onChange={event=>update("notes",event.target.value)} /></div>
        </div>
        {editable ? <div className="grid gap-2">
          <Button disabled={locked || !dirty} onClick={()=>setConfirm("save")}><CalendarClock className="h-4 w-4" /> Guardar seguimiento</Button>
          <Button variant="outline" disabled={locked} onClick={()=>setConfirm("contact")}><CheckCircle className="h-4 w-4" /> Registrar contacto realizado</Button>
          <Button variant="outline" disabled={busy} onClick={()=>{setWhatsAppText(followUpMessage(row));setWhatsAppOpen(true);}}><MessageCircle className="h-4 w-4" /> Preparar WhatsApp</Button>
        </div> : null}
        <Button variant="ghost" className="w-full" onClick={onOpenDocument}><ExternalLink className="h-4 w-4" /> Ver presupuesto y acciones</Button>
        <p className="rounded-lg bg-muted/50 p-3 text-xs leading-5 text-muted-foreground">Preparar un mensaje no lo envía ni registra un contacto. Registralo solo después de hablar con el cliente.</p>
      </CardContent>
      <DocumentConfirmationDialog open={confirm !== null} title={confirm === "contact" ? "¿Confirmás que contactaste al cliente?" : "¿Guardar seguimiento?"}
        description={confirm === "contact" ? "Se sumará un contacto realizado y se guardarán los campos del formulario. No se envía ningún mensaje ni se modifica el presupuesto." : "Se guardarán la fecha, prioridad y nota interna. No se registra un contacto ni cambia el documento."}
        confirmLabel={confirm === "contact" ? "Confirmar contacto" : "Confirmar guardado"}
        isPending={busy} tone="info" onOpenChange={open => {if(!open && !busyRef.current)setConfirm(null);}} onConfirm={start} />
      <Dialog open={whatsAppOpen} onOpenChange={setWhatsAppOpen}><DialogContent variant="form">
        <DialogHeader><DialogTitle>Preparar mensaje de WhatsApp</DialogTitle><DialogDescription>Elegí el destinatario en WhatsApp y revisá el texto antes de enviarlo. Stock Sur no registrará un contacto automáticamente.</DialogDescription></DialogHeader>
        <Label htmlFor="agenda-whatsapp">Mensaje</Label><Textarea id="agenda-whatsapp" value={whatsAppText} onChange={event=>setWhatsAppText(event.target.value)} />
        <DialogFooter><Button variant="outline" onClick={()=>setWhatsAppOpen(false)}>Cerrar</Button><Button asChild><a href={buildWhatsAppUrl({phone:"",message:whatsAppText})} target="_blank" rel="noopener noreferrer">Abrir WhatsApp <ExternalLink className="h-4 w-4"/></a></Button></DialogFooter>
      </DialogContent></Dialog>
    </Card>
  );
}
