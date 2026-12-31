import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";

const supabaseInvokeMock = vi.hoisted(() => vi.fn());
const choosePdfSaveTargetMock = vi.hoisted(() => vi.fn());
const savePrintHtmlAsPdfMock = vi.hoisted(() => vi.fn());
const serviceDocumentsParamsMock = vi.hoisted(() => vi.fn());
let detailFailed = false;
let canPrint = true;
const retryDetail = vi.fn();
let documentType: "QUOTE" | "REMITO" = "QUOTE";

vi.mock("@/components/AppLayout", () => ({ AppLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/components/common/CompanyAccessNotice", () => ({ CompanyAccessNotice: ({ description }: { description: string }) => <div>{description}</div> }));
vi.mock("@/components/ui/page", () => ({
  FilterToolbar: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PageContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PageHeader: ({ title, actions }: { title: string; actions?: ReactNode }) => <div>{title}{actions}</div>,
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    currentCompany: { id: "company-1" },
    companyRoleCodes: canPrint ? ["admin"] : [],
    companyPermissionCodes: ["documents.create", "documents.edit", "documents.approve", "documents.cancel", ...(canPrint ? ["documents.print"] : [])],
  }),
}));
vi.mock("@/contexts/company-brand-context", () => ({
  useCompanyBrand: () => ({ settings: { company_id: "company-1" } }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/pdf-download", () => ({
  choosePdfSaveTarget: choosePdfSaveTargetMock,
  savePrintHtmlAsPdf: savePrintHtmlAsPdfMock,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: supabaseInvokeMock,
    },
    storage: {
      from: () => ({
        createSignedUrl: vi.fn(async () => ({ data: { signedUrl: "https://example.test/signed.jpg" }, error: null })),
        remove: vi.fn(async () => ({ error: null })),
        upload: vi.fn(async () => ({ error: null })),
      }),
    },
  },
}));
vi.mock("@/features/services/hooks/useServiceDocuments", () => ({
  useServiceDocuments: (params: unknown) => {
    serviceDocumentsParamsMock(params);
    return ({
    customers: [{ id: "cust-1", name: "Cliente Demo" }],
    documents: [
      {
        id: "doc-1", company_id:"company-1",
        type: documentType,
        customer_id: "cust-1",
        number: 12,
        issue_date: "2026-04-29",
        status: "DRAFT",
        total: 1500,
        customers: { name: "Cliente Demo" },
      },
    ],
    selectedDocument: {
      id: "doc-1", company_id:"company-1",
      type: documentType,
      customer_id: "cust-1",
      number: 12,
      issue_date: "2026-04-29",
      status: "DRAFT",
      total: 1500,
      subtotal: 1500,
      customers: { name: "Cliente Demo" },
      reference: "Ref 1",
    },
    selectedLines: [{ id: "line-1", description: "Trabajo", quantity: 1, unit: "u", line_total: 1500, sort_order: 1 }],
    selectedEvents: [],
    isLoading: false,
    detailError: detailFailed ? new Error("fixture failure") : null,
    refetchDetail: retryDetail,
    });
  },
}));
vi.mock("@/features/services/hooks/useServiceDocumentMutations", () => ({
  useServiceDocumentMutations: () => ({
    saveAttempt: { pending: null, recovering: false },
    upsertMutation: { mutate: vi.fn(), isPending: false },
    duplicateMutation: { mutate: vi.fn(), isPending: false },
    convertToRemitoMutation: { mutate: vi.fn(), isPending: false },
    transitionMutation: { mutate: vi.fn(), isPending: false },
  }),
}));
vi.mock("@/features/services/print-resources", () => ({
  fetchServiceDocumentForPrint: async () => ({
    document: { id:"doc-1",company_id:"company-1",type:documentType,customer_id:"cust-1",number:12,issue_date:"2026-04-29",status:"DRAFT",total:1500,subtotal:1500,customers:{name:"Cliente Demo"},reference:"Ref 1" },
    lines: [{id:"line-1",description:"Trabajo",quantity:1,unit:"u",unit_price:1500,line_total:1500,sort_order:1}],
    attachments: [],
  }),
}));vi.mock("@/features/services/db", () => ({
  serviceDb: {
    from: (table: string) => ({
      select: () => {
        const rows = table === "service_document_lines"
          ? [{ id: "line-1", description: "Trabajo", quantity: 1, unit: "u", unit_price: 1500, line_total: 1500, sort_order: 1 }]
          : [];
        const chain = {
          eq: () => chain,
          order: async () => ({ data: rows, error: null }),
        };
        return chain;
      },
    }),
  },
}));

import ServiceDocumentsPage from "./ServiceDocuments";

function renderPage(initialEntry = "/services/documents") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ServiceDocumentsPage />
    </MemoryRouter>,
  );
}

describe("ServiceDocumentsPage", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    documentType = "QUOTE"; detailFailed = false; canPrint = true; retryDetail.mockClear();
    supabaseInvokeMock.mockReset();
    choosePdfSaveTargetMock.mockReset();
    savePrintHtmlAsPdfMock.mockReset();
    serviceDocumentsParamsMock.mockReset();
  });

  it("keeps preview, print and PDF visible and sharing in secondary actions", async () => {
    const write = vi.fn();
    const focus = vi.fn();
    vi.stubGlobal("open", vi.fn(() => ({ document: { open: vi.fn(), write, close: vi.fn(), querySelectorAll: () => [], images: [] }, print: vi.fn(), focus, close: vi.fn() })));
    const target = { fileName: "Presupuesto-Servicio-SERV-000012.pdf", handle: null };
    choosePdfSaveTargetMock.mockResolvedValue(target);
    savePrintHtmlAsPdfMock.mockResolvedValue(undefined);

    renderPage();

    expect(screen.getByText("Presupuestos de servicio")).toBeInTheDocument();
    expect(screen.getAllByTitle("Vista previa").length).toBeGreaterThan(0);
    expect(screen.getAllByTitle("Guardar PDF").length).toBeGreaterThan(0);
    expect(screen.queryByTitle("Compartir")).not.toBeInTheDocument();
    expect(screen.getAllByTitle("Imprimir").length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByTitle("Más acciones")[0]);
    expect(screen.getByRole("button", { name: "Compartir" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enviar al cliente" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Anular" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar ventana" }));

    fireEvent.click(screen.getAllByTitle("Vista previa")[0]);
    expect(screen.getByText("Vista previa del presupuesto de servicio")).toBeInTheDocument();
    expect(screen.getAllByText("Cliente Demo").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText("Abrir impresión"));
    await waitFor(() => expect(screen.getByTitle("Vista previa de impresión")).toBeInTheDocument());
    expect(window.open).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));

    fireEvent.click(screen.getByRole("button", { name: "Cerrar ventana" }));
    fireEvent.click(screen.getAllByTitle("Guardar PDF")[0]);
    await waitFor(() => expect(savePrintHtmlAsPdfMock).toHaveBeenCalledWith(expect.objectContaining({
      html: expect.stringContaining("Presupuesto de servicio"),
      fileName: "Presupuesto-Servicio-SERV-000012.pdf",
      proof: { mode: "authenticated", kind: "service", documentId: "doc-1" },
      target,
    })));
  });

  it.each([["REMITO", "remito"], ["QUOTE", "presupuesto"]] as const)("uses the correct preview and print/PDF typography for %s", async (type, label) => {
    documentType = type;
    const write = vi.fn();
    vi.stubGlobal("open", vi.fn(() => ({ document: { open: vi.fn(), write, close: vi.fn(), querySelectorAll: () => [], images: [] }, print: vi.fn(), focus: vi.fn(), close: vi.fn() })));
    choosePdfSaveTargetMock.mockResolvedValue({ handle: null });
    savePrintHtmlAsPdfMock.mockResolvedValue(undefined);

    renderPage();
    fireEvent.click(screen.getAllByTitle("Vista previa")[0]);
    expect(screen.getByText(`Vista previa del ${label} de servicio`)).toBeInTheDocument();
    if (type === "QUOTE") {
      const preview = screen.getByTitle("Presupuesto de servicio para el cliente");
      expect(preview).toHaveAttribute("sandbox", "");
      expect(preview.getAttribute("srcdoc")).toContain("density-normal readable-quote");
      expect(preview.getAttribute("srcdoc")).toContain("Trabajo");
    } else {
      expect(screen.getByText("Trabajo")).toHaveClass("text-sm");
    }
    fireEvent.click(screen.getByText("Abrir impresión"));
    await waitFor(() => expect(screen.getByTitle("Vista previa de impresión").getAttribute("srcdoc")).toContain(type === "REMITO" ? "density-normal large-paper" : "density-normal readable-quote"));
    expect(window.open).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));

    fireEvent.click(screen.getByRole("button", { name: "Cerrar ventana" }));
    fireEvent.click(screen.getAllByTitle("Guardar PDF")[0]);
    await waitFor(() => expect(savePrintHtmlAsPdfMock).toHaveBeenCalled());
    expect(savePrintHtmlAsPdfMock.mock.lastCall?.[0].html).not.toContain("large-paper");
    const pdfHtml = savePrintHtmlAsPdfMock.mock.lastCall?.[0].html;
    if (type === "QUOTE") expect(pdfHtml).toContain("density-normal readable-quote");
    else expect(pdfHtml).not.toContain("readable-quote");
  });

  it("blocks incomplete previews, allows retry and returns to the same list", () => {
    detailFailed = true;
    renderPage();
    fireEvent.click(screen.getAllByTitle("Vista previa")[0]);
    expect(screen.queryByTitle("Presupuesto de servicio para el cliente")).not.toBeInTheDocument();
    expect(screen.getByRole("button", {name:"Abrir impresión"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button", {name:"Reintentar"}));
    expect(retryDetail).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", {name:"Volver a presupuestos"}));
    expect(screen.getAllByTitle("Vista previa").length).toBeGreaterThan(0);
  });
  it("keeps preview readable but hides print without print permission", () => {
    canPrint = false;
    renderPage();
    fireEvent.click(screen.getAllByTitle("Vista previa")[0]);
    expect(screen.getByTitle("Presupuesto de servicio para el cliente")).toBeInTheDocument();
    expect(screen.queryByRole("button", {name:"Abrir impresión"})).not.toBeInTheDocument();
  });

  it("uses an in-app confirmation before changing document status", () => {
    const nativeConfirm = vi.spyOn(window, "confirm");

    renderPage();

    fireEvent.click(screen.getAllByTitle("Más acciones")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Aprobar" }));

    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByText("Aprobado presupuesto")).toBeInTheDocument();
    expect(screen.getByText(/SERV-000012 cambiara de estado/i)).toBeInTheDocument();
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it("offers draft and issue actions in the service document form", () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Nuevo presupuesto" }));

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByText("Estado", { selector: "label" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Guardar borrador" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Emitir presupuesto" })).toBeInTheDocument();
  });

  it("recalculates a service line when its price or quantity is cleared or set to zero", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button",{name:"Nuevo presupuesto"}));
    const dialog=screen.getByRole("dialog");
    const price=within(dialog).getByLabelText("Precio unitario trabajo 1");
    const quantity=within(dialog).getByLabelText("Cantidad trabajo 1");
    const row=price.closest("tr")!;
    fireEvent.change(within(row).getByPlaceholderText(/Describ.*trabajo/),{target:{value:"QA trabajo"}});
    fireEvent.change(quantity,{target:{value:"2"}});
    fireEvent.change(price,{target:{value:"150"}});
    expect(row).toHaveTextContent(/300,00/);
    fireEvent.change(price,{target:{value:"0"}});
    expect(row).not.toHaveTextContent(/300,00/);
    expect(row).toHaveTextContent(/0,00/);
    fireEvent.change(price,{target:{value:"150"}});
    fireEvent.change(quantity,{target:{value:""}});
    expect(row).not.toHaveTextContent(/300,00/);
    expect(row).toHaveTextContent(/0,00/);
  });

  it("opens the AI assistant and renders a generated price preview", async () => {
    supabaseInvokeMock.mockResolvedValueOnce({
      data: {
        suggestionId: "suggestion-1",
        suggestion: {
          summary: "Limpieza de aire acondicionado split",
          recommendedPricingMode: "GLOBAL_TOTAL",
          recommendedCurrency: "ARS",
          suggestedLines: [
            {
              description: "Limpieza y prueba del equipo",
              quantity: 1,
              unit: "servicio",
              includeInQuote: true,
              notes: "Incluye revision general",
            },
          ],
          possibleMaterials: [],
          laborEstimate: {
            hoursMin: 1,
            hoursRecommended: 2,
            hoursMax: 3,
            notes: "Depende del acceso al equipo",
          },
          priceSuggestion: {
            currency: "ARS",
            min: 50000,
            recommended: 65000,
            max: 80000,
            confidence: "MEDIUM",
            explanation: "Estimacion orientativa para limpieza y prueba.",
          },
          commercialNotes: "Sujeto a revision del equipo.",
          internalNotes: "",
          warnings: ["Confirmar accesibilidad."],
          missingInfoQuestions: ["Cual es la altura de instalacion?"],
          pricingSources: {
            internalHistoryUsed: true,
            internalHistoryCount: 1,
            companySettingsUsed: false,
            externalReferencesUsed: false,
            externalReferenceSummary: "No se pudieron usar referencias externas en esta propuesta.",
            limitations: ["No se pudieron usar referencias externas en esta propuesta."],
          },
          confidenceReasons: ["Hay pocos presupuestos internos similares."],
        },
      },
      error: null,
    });

    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /crear con ia/i }));
    expect(screen.getByText("Asistente IA para presupuestar servicios")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Cambio de motocompresor/i), {
      target: { value: "Limpieza de aire acondicionado split, revision y prueba." },
    });
    fireEvent.click(screen.getByRole("button", { name: /generar propuesta/i }));

    await waitFor(() => expect(supabaseInvokeMock).toHaveBeenCalledWith(
      "service-quote-ai-assistant",
      expect.objectContaining({
        body: expect.objectContaining({
          companyId: "company-1",
          description: "Limpieza de aire acondicionado split, revision y prueba.",
        }),
      }),
    ));
    expect(await screen.findByText("Rango sugerido")).toBeInTheDocument();
    expect(screen.getByText("Base de estimación")).toBeInTheDocument();
    expect(screen.getByText("Referencias externas: no disponibles")).toBeInTheDocument();
    expect(screen.getByText("Recomendado")).toBeInTheDocument();
    expect(screen.getByText("Limpieza y prueba del equipo (1 servicio)")).toBeInTheDocument();
  });

  it("opens service budget notifications already filtered to sent", () => {
    renderPage("/services/documents?status=SENT");

    expect(serviceDocumentsParamsMock).toHaveBeenLastCalledWith(expect.objectContaining({ status: "SENT" }));
    expect(screen.getByRole("combobox", { name: "Estado" })).toHaveTextContent("Enviado");
  });
});
