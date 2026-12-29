import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceQuoteAiAssistantDialog } from "./ServiceQuoteAiAssistantDialog";
const state = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: state.invoke } } }));
const suggestion = {
  summary: "Cambio de motocompresor con prueba final",
  recommendedPricingMode: "GLOBAL_TOTAL",
  recommendedCurrency: "ARS",
  suggestedLines: [
    { description: "Diagnostico tecnico", quantity: 1, unit: "servicio", includeInQuote: true, notes: "Verificar falla" },
  ],
  possibleMaterials: [
    { name: "Motocompresor", reason: "Puede requerir reemplazo", optional: false, needsConfirmation: true },
  ],
  laborEstimate: { hoursMin: 2, hoursRecommended: 4, hoursMax: 6, notes: "Depende del acceso" },
  priceSuggestion: {
    currency: "ARS",
    min: 720000,
    recommended: 850000,
    max: 980000,
    confidence: "MEDIUM",
    explanation: "Incluye mano de obra, traslado y materiales posibles",
  },
  commercialNotes: "Sujeto a verificacion del equipo.",
  internalNotes: "Confirmar modelo.",
  warnings: ["Confirmar fuga."],
  missingInfoQuestions: ["Cual es el modelo?"],
  pricingSources: {
    internalHistoryUsed: true,
    internalHistoryCount: 2,
    companySettingsUsed: false,
    externalReferencesUsed: true,
    externalReferenceSummary: "Se usaron referencias externas orientativas para validar insumos y complejidad.",
    limitations: ["No se confirmo modelo exacto."],
  },
  confidenceReasons: [
    "Hay pocos presupuestos internos similares.",
    "La estimacion requiere validacion humana.",
  ],
};
const props = { open: true, onOpenChange: vi.fn(), companyId: "company-a", customers: [{ id: "customer-a", name: "Cliente A" }], currentLines: [], currentNotes: "", selectedCustomerId: "customer-a", onApply: vi.fn() };
beforeEach(() => { state.invoke.mockReset(); props.onApply.mockReset(); });
describe("service quote assistant UI", () => {
  it("does not invoke automatically, then reports and retries a synthetic provider failure", async () => {
    state.invoke.mockResolvedValueOnce({ data: null, error: new Error("Sin conexión") }).mockResolvedValueOnce({ data: { suggestion }, error: null });
    render(<ServiceQuoteAiAssistantDialog {...props} />);
    expect(state.invoke).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Generar propuesta" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Describí el servicio *"), { target: { value: "Reparar cámara frigorífica" } });
    fireEvent.click(screen.getByRole("button", { name: "Generar propuesta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo generar");
    fireEvent.click(screen.getByRole("button", { name: "Generar propuesta" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Aplicar todo" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Describí el servicio *"), { target: { value: "Otro servicio de refrigeración" } });
    expect(screen.getByRole("button", { name: "Aplicar todo" })).toBeDisabled();
    expect(props.onApply).not.toHaveBeenCalled();
  });
  it("discards a prior response when changing company or reopening", async () => {
    state.invoke.mockResolvedValue({ data: { suggestion }, error: null });
    const view = render(<ServiceQuoteAiAssistantDialog {...props} />);
    fireEvent.change(screen.getByLabelText("Describí el servicio *"), { target: { value: "Reparar cámara frigorífica" } });
    fireEvent.click(screen.getByRole("button", { name: "Generar propuesta" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Aplicar todo" })).toBeEnabled());
    view.rerender(<ServiceQuoteAiAssistantDialog {...props} companyId="company-b" />);
    expect(screen.getByLabelText("Describí el servicio *")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Aplicar todo" })).toBeDisabled();
  });
});
