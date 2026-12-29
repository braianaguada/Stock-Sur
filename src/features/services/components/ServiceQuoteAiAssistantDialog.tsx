import { useMemo, useState } from "react";
import { Check, Loader2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EntityDialog } from "@/components/common/EntityDialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/formatters";
import { getErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";
import { serviceQuoteAiSchema } from "../aiAssistant";
import type { ServiceDocumentCurrency, ServiceDocumentLine } from "../types";
import type { ServiceQuoteAiApplyMode, ServiceQuoteAiResponse, ServiceQuoteAiSuggestion } from "../aiAssistant";

type CustomerOption = {
  id: string;
  name: string;
};

type AssistantForm = {
  description: string;
  customerId: string | null;
  equipmentType: string;
  businessArea: string;
  location: string;
  urgency: "LOW" | "NORMAL" | "HIGH";
  complexity: "LOW" | "MEDIUM" | "HIGH";
  preferredCurrency: ServiceDocumentCurrency;
  knownMaterials: string;
  includesLabor: boolean;
  includesTravel: boolean;
  priceStyle: "ECONOMY" | "NORMAL" | "PREMIUM";
};

const initialForm: AssistantForm = {
  description: "",
  customerId: null,
  equipmentType: "",
  businessArea: "",
  location: "",
  urgency: "NORMAL",
  complexity: "MEDIUM",
  preferredCurrency: "ARS",
  knownMaterials: "",
  includesLabor: true,
  includesTravel: false,
  priceStyle: "NORMAL",
};

function confidenceLabel(value: string) {
  if (value === "HIGH") return "Alta";
  if (value === "LOW") return "Baja";
  return "Media";
}

function errorDescription(error: unknown) {
  const message = getErrorMessage(error);
  if (message.includes("configurado") || message.includes("GEMINI_API_KEY")) {
    return "El asistente IA no esta configurado todavia.";
  }
  if (
    message.includes("proveedor IA") ||
    message.includes("cuota") ||
    message.includes("temporalmente limitado") ||
    message.includes("limite gratuito") ||
    message.includes("límite gratuito")
  ) {
    return message;
  }
  if (message.includes("no devolvio una propuesta valida") || message.includes("descripcion mas concreta")) {
    return message;
  }
  return "No se pudo generar la propuesta IA. Podes seguir armando el presupuesto manualmente.";
}

async function readFunctionError(error: unknown) {
  const context = typeof error === "object" && error !== null && "context" in error
    ? (error as { context?: unknown }).context
    : null;
  if (context instanceof Response) {
    const payload = await context.clone().json().catch(() => null) as { error?: unknown } | null;
    if (typeof payload?.error === "string" && payload.error.trim()) {
      return new Error(payload.error);
    }
  }
  return error;
}

type ServiceQuoteAiAssistantProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
  customers: CustomerOption[];
  currentLines: ServiceDocumentLine[];
  currentNotes: string;
  selectedCustomerId?: string;
  onApply: (params: {
    suggestion: ServiceQuoteAiSuggestion;
    suggestionId: string | null;
    mode: ServiceQuoteAiApplyMode;
    customerId: string;
  }) => void;
};

export function ServiceQuoteAiAssistantDialog(props: ServiceQuoteAiAssistantProps) {
  return <AssistantSession key={`${props.companyId ?? "none"}:${props.open}:${props.selectedCustomerId ?? ""}`} {...props} />;
}

function AssistantSession(props: ServiceQuoteAiAssistantProps) {
  const [form, setFormState] = useState<AssistantForm>(initialForm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [response, setResponse] = useState<ServiceQuoteAiResponse | null>(null);

  const setForm: React.Dispatch<React.SetStateAction<AssistantForm>> = (update) => {
    setFormState(update);
    setResponse(null);
    setError("");
  };
  const activeCustomerId = form.customerId ?? props.selectedCustomerId ?? "";
  const selectedCustomer = useMemo(
    () => props.customers.find((customer) => customer.id === activeCustomerId) ?? null,
    [activeCustomerId, props.customers],
  );

  const generate = async (descriptionOverride?: string) => {
    if (loading) return;
    const description = (descriptionOverride ?? form.description).trim();
    if (description.length < 10) {
      setError("Describi el servicio con un poco mas de detalle.");
      return;
    }
    if (!props.companyId) {
      setError("Selecciona una empresa antes de usar el asistente IA.");
      return;
    }

    setLoading(true);
    setError("");
    setResponse(null);
    try {
      const { data, error } = await supabase.functions.invoke("service-quote-ai-assistant", {
        body: {
          companyId: props.companyId,
          description,
          customerId: activeCustomerId || null,
          customerName: selectedCustomer?.name ?? null,
          equipmentType: form.equipmentType.trim() || null,
          businessArea: form.businessArea.trim() || null,
          location: form.location.trim() || null,
          urgency: form.urgency,
          complexity: form.complexity,
          preferredCurrency: form.preferredCurrency,
          knownMaterials: form.knownMaterials.trim() || null,
          includesLabor: form.includesLabor,
          includesTravel: form.includesTravel,
          priceStyle: form.priceStyle,
          currentLines: props.currentLines.filter((line) => line.description.trim()).slice(0, 12),
          currentNotes: props.currentNotes || null,
        },
      });
      if (error) throw await readFunctionError(error);
      const payload = data as ServiceQuoteAiResponse;
      const suggestion = serviceQuoteAiSchema.parse(payload.suggestion);
      setResponse({ ...payload, suggestion });
    } catch (caught) {
      setError(errorDescription(caught));
    } finally {
      setLoading(false);
    }
  };

  const apply = (mode: ServiceQuoteAiApplyMode) => {
    if (!response || loading) return;
    props.onApply({
      suggestion: response.suggestion,
      suggestionId: response.suggestionId ?? null,
      mode,
      customerId: activeCustomerId,
    });
    props.onOpenChange(false);
  };

  const suggestion = response?.suggestion ?? null;

  return (
    <EntityDialog open={props.open} onOpenChange={props.onOpenChange}
      title="Asistente IA para presupuestar servicios"
      description="Generá un borrador orientativo. Revisá cantidades, precios y advertencias antes de incorporarlo al presupuesto."
      contentClassName="sm:max-w-5xl" mobileFullScreen busy={loading}
      footer={<div className="flex w-full flex-wrap justify-between gap-2">
        <Button type="button" variant="ghost" disabled={loading} onClick={() => props.onOpenChange(false)}><X className="mr-2 h-4 w-4" /> Descartar</Button>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!suggestion || loading} onClick={() => apply("lines")}>Aplicar solo líneas</Button>
          <Button type="button" variant="outline" disabled={!suggestion || loading} onClick={() => apply("price")}>Aplicar solo precio</Button>
          <Button type="button" disabled={!suggestion || loading} onClick={() => apply("all")}><Check className="mr-2 h-4 w-4" /> Aplicar todo</Button>
        </div>
      </div>}>
        <div className="grid gap-4 lg:grid-cols-[1fr_1.05fr]">
          <fieldset disabled={loading} className="grid gap-3 rounded-lg border bg-card p-3">
            <div className="space-y-1">
              <Label htmlFor="ai-service-description">Describí el servicio *</Label>
              <Textarea
                id="ai-service-description"
                rows={4}
                className="resize-none"
                placeholder="Ej: Cambio de motocompresor de heladera comercial, limpieza del condensador, carga de gas, revision de fuga y prueba final."
                value={form.description}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ai-customer">Cliente</Label>
                <Select value={activeCustomerId || "none"} onValueChange={(value) => setForm((current) => ({ ...current, customerId: value === "none" ? "" : value }))}>
                  <SelectTrigger id="ai-customer"><SelectValue placeholder="Opcional" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sin cliente todavía</SelectItem>
                    {props.customers.map((customer) => (
                      <SelectItem key={customer.id} value={customer.id}>{customer.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ai-equipment">Tipo de equipo</Label>
                <Input id="ai-equipment" value={form.equipmentType} onChange={(event) => setForm((current) => ({ ...current, equipmentType: event.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ai-area">Rubro</Label>
                <Input id="ai-area" value={form.businessArea} onChange={(event) => setForm((current) => ({ ...current, businessArea: event.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ai-location">Ciudad / zona</Label>
                <Input id="ai-location" value={form.location} onChange={(event) => setForm((current) => ({ ...current, location: event.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ai-urgency">Urgencia</Label>
                <Select value={form.urgency} onValueChange={(value) => setForm((current) => ({ ...current, urgency: value as AssistantForm["urgency"] }))}>
                  <SelectTrigger id="ai-urgency"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">Baja</SelectItem>
                    <SelectItem value="NORMAL">Normal</SelectItem>
                    <SelectItem value="HIGH">Alta</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ai-complexity">Complejidad</Label>
                <Select value={form.complexity} onValueChange={(value) => setForm((current) => ({ ...current, complexity: value as AssistantForm["complexity"] }))}>
                  <SelectTrigger id="ai-complexity"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">Baja</SelectItem>
                    <SelectItem value="MEDIUM">Media</SelectItem>
                    <SelectItem value="HIGH">Alta</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ai-currency">Moneda preferida</Label>
                <Select value={form.preferredCurrency} onValueChange={(value) => setForm((current) => ({ ...current, preferredCurrency: value as ServiceDocumentCurrency }))}>
                  <SelectTrigger id="ai-currency"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ARS">ARS</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ai-price-style">Estilo de precio</Label>
                <Select value={form.priceStyle} onValueChange={(value) => setForm((current) => ({ ...current, priceStyle: value as AssistantForm["priceStyle"] }))}>
                  <SelectTrigger id="ai-price-style"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ECONOMY">Económico</SelectItem>
                    <SelectItem value="NORMAL">Normal</SelectItem>
                    <SelectItem value="PREMIUM">Premium</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="ai-materials">Materiales conocidos</Label>
              <Textarea id="ai-materials" rows={3} className="resize-none" value={form.knownMaterials} onChange={(event) => setForm((current) => ({ ...current, knownMaterials: event.target.value }))} />
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.includesLabor} onChange={(event) => setForm((current) => ({ ...current, includesLabor: event.target.checked }))} />
                Incluye mano de obra
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.includesTravel} onChange={(event) => setForm((current) => ({ ...current, includesTravel: event.target.checked }))} />
                Incluye traslado
              </label>
            </div>

            {error ? <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div> : null}
            <p className="text-xs text-muted-foreground">La generación usa el servicio de IA configurado. Compartí sólo los detalles necesarios; la propuesta no se guarda en el presupuesto hasta aplicarla.</p>
            <Button type="button" onClick={() => void generate()} disabled={loading || !props.companyId || form.description.trim().length < 10}>
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
              {loading ? "Generando..." : "Generar propuesta"}
            </Button>
          </fieldset>

          <section className="grid gap-3 rounded-lg border bg-card p-3">
            {!suggestion ? (
              <div role="status" className="grid min-h-28 lg:min-h-80 place-items-center rounded-lg border border-dashed bg-muted/10 p-6 text-center text-sm text-muted-foreground">
                {loading ? "Generando propuesta. Esperá la respuesta antes de aplicar cambios." : "La vista previa aparece acá cuando generes una propuesta."}
              </div>
            ) : (
              <div className="grid gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Resumen</p>
                  <p className="text-sm">{suggestion.summary}</p>
                </div>

                <div className="grid gap-2 rounded-md border p-3">
                  <p className="text-sm font-semibold">Rango sugerido</p>
                  <div className="grid gap-2 md:grid-cols-3">
                    <Price label="Mínimo" value={suggestion.priceSuggestion.min} currency={suggestion.priceSuggestion.currency} />
                    <Price label="Recomendado" value={suggestion.priceSuggestion.recommended} currency={suggestion.priceSuggestion.currency} />
                    <Price label="Alto" value={suggestion.priceSuggestion.max} currency={suggestion.priceSuggestion.currency} />
                  </div>
                  <p className="text-xs text-muted-foreground">Confianza: {confidenceLabel(suggestion.priceSuggestion.confidence)}</p>
                  <p className="text-sm text-muted-foreground">{suggestion.priceSuggestion.explanation}</p>
                </div>

                <div className="rounded-md border p-3 text-sm">
                  <p className="font-semibold">Base de estimación</p>
                  <div className="mt-2 grid gap-1 text-muted-foreground">
                    <p>Histórico interno: {suggestion.pricingSources.internalHistoryUsed ? `usado (${suggestion.pricingSources.internalHistoryCount})` : "no usado"}</p>
                    <p>Referencias externas: {suggestion.pricingSources.externalReferencesUsed ? "usadas como orientación" : "no disponibles"}</p>
                    <p>Confianza: {confidenceLabel(suggestion.priceSuggestion.confidence)}</p>
                    {suggestion.pricingSources.externalReferenceSummary ? <p>{suggestion.pricingSources.externalReferenceSummary}</p> : null}
                  </div>
                  {suggestion.pricingSources.limitations.length > 0 ? (
                    <ul className="mt-2 grid gap-1 text-muted-foreground">
                      {suggestion.pricingSources.limitations.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
                    </ul>
                  ) : null}
                  {suggestion.confidenceReasons.length > 0 ? (
                    <ul className="mt-2 grid gap-1 text-muted-foreground">
                      {suggestion.confidenceReasons.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
                    </ul>
                  ) : null}
                </div>

                <PreviewList title="Líneas sugeridas" items={suggestion.suggestedLines.map((line) => `${line.description} (${line.quantity} ${line.unit})`)} />
                <PreviewList title="Materiales posibles" items={suggestion.possibleMaterials.map((material) => `${material.name}${material.needsConfirmation ? " - confirmar" : ""}`)} empty="Sin materiales sugeridos." />
                <div className="rounded-md border p-3 text-sm">
                  <p className="font-semibold">Mano de obra estimada</p>
                  <p className="text-muted-foreground">
                    {suggestion.laborEstimate.hoursMin}h - {suggestion.laborEstimate.hoursRecommended}h - {suggestion.laborEstimate.hoursMax}h
                  </p>
                  {suggestion.laborEstimate.notes ? <p className="text-muted-foreground">{suggestion.laborEstimate.notes}</p> : null}
                </div>
                <PreviewList title="Advertencias" items={suggestion.warnings} empty="Sin advertencias." />
                <PreviewList title="Datos faltantes" items={suggestion.missingInfoQuestions} empty="Sin preguntas pendientes." />
                {suggestion.commercialNotes ? (
                  <div className="rounded-md border p-3 text-sm">
                    <p className="font-semibold">Notas comerciales</p>
                    <p className="text-muted-foreground">{suggestion.commercialNotes}</p>
                  </div>
                ) : null}
              </div>
            )}
          </section>
        </div>

    </EntityDialog>
  );
}

function Price(props: { label: string; value: number; currency: ServiceDocumentCurrency }) {
  return (
    <div className="rounded-md bg-muted/30 p-2">
      <p className="text-xs text-muted-foreground">{props.label}</p>
      <p className="text-base font-bold">{formatMoney(props.value, props.currency)}</p>
    </div>
  );
}

function PreviewList(props: { title: string; items: string[]; empty?: string }) {
  return (
    <div className="rounded-md border p-3 text-sm">
      <p className="font-semibold">{props.title}</p>
      {props.items.length > 0 ? (
        <ul className="mt-2 grid gap-1 text-muted-foreground">
          {props.items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
        </ul>
      ) : (
        <p className="mt-2 text-muted-foreground">{props.empty ?? "Sin datos."}</p>
      )}
    </div>
  );
}
