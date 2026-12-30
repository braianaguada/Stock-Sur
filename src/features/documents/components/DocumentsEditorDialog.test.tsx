import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ItemSearchAliasRecord } from "@/features/items/search";
import type { ReactNode } from "react";
import type { DocumentDraftSubmissionIntent, DocumentFormState, LineDraft, PriceListRow } from "@/features/documents/types";
import { DocumentsEditorDialog } from "./DocumentsEditorDialog";
import { EMPTY_LINE } from "../constants";
import { quotedLinesTotal } from "../lib/manual-budget-lines";
import type { DraftPriceReview } from "../lib/draft-price-review";

vi.mock("@/components/common/EntityDialog", () => ({
  EntityDialog: ({ children, footer }: { children: ReactNode; footer?: ReactNode }) => <div>{children}<div data-testid="fixed-dialog-footer">{footer}</div></div>,
}));

vi.mock("@/components/ui/collapsible", () => ({
  Collapsible: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CollapsibleContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CollapsibleTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/ui/input", () => ({ Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} /> }));
vi.mock("@/components/ui/label", () => ({ Label: ({ children }: { children: ReactNode }) => <label>{children}</label> }));
vi.mock("@/components/ui/textarea", () => ({ Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} /> }));
vi.mock("@/features/documents/utils", async () => ({
  ...await vi.importActual<typeof import("@/features/documents/utils")>("@/features/documents/utils"),
  calculatePriceFromCostBase: () => 0,
  changeDocumentRecipientType: (form: DocumentFormState) => form,
  changeRemitoUsage: (form: DocumentFormState) => form,
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectValue: () => <div />,
}));

const baseForm: DocumentFormState = {
  recipient_type: "OCCASIONAL",
  doc_type: "REMITO",
  point_of_sale: 1,
  customer_id: "",
  customer_name: "Cliente ocasional",
  customer_tax_condition: "",
  customer_tax_id: "",
  customer_kind: "GENERAL",
  internal_remito_type: "",
  payment_terms: "",
  delivery_address: "",
  salesperson: "",
  valid_until: "",
  price_list_id: "",
  notes: "",
};

function renderDialog(
  documentForm: DocumentFormState,
  onSubmit: ReturnType<typeof vi.fn<(intent: DocumentDraftSubmissionIntent) => void>> = vi.fn(),
  options: {
    lines?: LineDraft[];
    availableItems?: Array<{
      id: string;
      sku: string;
      name: string;
      brand?: string;
      model?: string;
      attributes?: string;
      unit?: string | null;
      available_stock?: number;
    }>;
    itemAliases?: ItemSearchAliasRecord[];
    setLines?: React.Dispatch<React.SetStateAction<LineDraft[]>>;
    editingDocId?: string | null;
    canIssueOnCreate?: boolean;
    canSendBudget?: boolean;
    priceLists?: PriceListRow[];
    isSubmitting?: boolean;
    priceReview?: DraftPriceReview;
    onPriceChoice?: (choice:"keep"|"update")=>void;
    buildPreviewHtml?: ()=>string;
    onVatDisplayChange?: (value:"detailed"|"compact")=>void;
  } = {},
) {
  render(
    <DocumentsEditorDialog
      open
      onOpenChange={vi.fn()}
      editingDocId={options.editingDocId ?? null}
      documentForm={documentForm}
      setDraftForm={vi.fn()}
      lines={options.lines ?? []}
      setLines={options.setLines ?? vi.fn()}
      totalDraft={quotedLinesTotal(options.lines ?? [])}
      priceReview={options.priceReview}
      onPriceChoice={options.onPriceChoice}
      buildPreviewHtml={options.buildPreviewHtml}
      onVatDisplayChange={options.onVatDisplayChange}
      customers={[{ id: "customer-1", name: "Cliente registrado", account_due_days: 30 }]}
      salespeople={[{ id: "seller-1", name: "Vendedora Uno" }]}
      technicians={[{ id: "technician-1", name: "Técnico Uno" }]}
      serviceOptions={[
        {
          id: "service-1",
          title: "Instalacion",
          status: "PENDING",
          job_id: "job-1",
          jobTitle: "Trabajo",
          customerId: "customer-1",
          customerName: "Cliente registrado",
        },
      ]}
      priceLists={options.priceLists ?? []}
      availableItems={options.availableItems ?? []}
      itemAliases={options.itemAliases}
      combos={[]}
      onPriceListChange={vi.fn()}
      onAddItem={vi.fn()}
      onAddCombo={vi.fn()}
      removeLine={vi.fn()}
      onSubmit={onSubmit}
      canIssueOnCreate={options.canIssueOnCreate}
      canSendBudget={options.canSendBudget}
      onResetDraftForm={vi.fn()}
      isSubmitting={options.isSubmitting ?? false}
    />,
  );

  return { onSubmit };
}

describe("DocumentsEditorDialog", () => {
  it("shows the commercial identity once with SKU and stock on a separate line", () => {
    renderDialog({ ...baseForm, price_list_id: "list-1" }, vi.fn(), {
      availableItems: [{ id: "item", sku: "123", name: "Manguera", brand: "Marca", model: "X3", attributes: "X3 | 2 mm", unit: "m", available_stock: 4.5 }],
    });
    fireEvent.change(screen.getByPlaceholderText(/Buscar por SKU/), { target: { value: "Manguera" } });
    expect(screen.getByText("Manguera - Marca | X3 | 2 mm")).toBeInTheDocument();
    expect(screen.getByText(/SKU 123 · Unidad: m/)).not.toHaveTextContent("Marca");
    expect(screen.getByText(/Stock disponible: 4,5/)).toBeInTheDocument();
  });
  it("finds a product by a distinct supplier alias", () => {
    renderDialog({ ...baseForm, price_list_id: "list-1" }, vi.fn(), {
      availableItems: [{ id: "i", sku: "ABC", name: "Caño", available_stock: 7 }],
      itemAliases: [{ item_id: "i", alias: "XQZ900", is_supplier_code: true }],
      priceLists: [{ id: "list-1", name: "Principal" } as PriceListRow],
    });
    fireEvent.change(screen.getByPlaceholderText(/Buscar por SKU/), { target: { value: "XQZ900" } });
    expect(screen.getByText("Caño")).toBeInTheDocument();
    expect(screen.getByText(/Stock disponible: 7/)).toBeInTheDocument();
  });
  it.each([['OCCASIONAL', '', 'Contado'], ['REGISTERED', 'customer-1', '30 d\u00edas']] as const)("derives terms for %s and removes redundant controls", (recipient_type, customer_id, terms) => {
    renderDialog({ ...baseForm, recipient_type, customer_id });
    expect(screen.queryByText('Punto de venta', { selector: 'label' })).not.toBeInTheDocument();
    expect(screen.queryByText('Domicilio de entrega', { selector: 'label' })).not.toBeInTheDocument();
    expect(screen.getByDisplayValue(terms)).toHaveAttribute('readonly');
    expect(screen.getByText('Vendedora Uno')).toBeInTheDocument();
  });
  it.each([
    ["REMITO", null],
    ["REMITO", "draft-remito"],
    ["PRESUPUESTO", null],
    ["PRESUPUESTO", "draft-budget"],
  ] as const)("keeps the %s footer compact when editing %s", (doc_type, editingDocId) => {
    renderDialog({ ...baseForm, doc_type }, vi.fn(), {
      editingDocId,
      canIssueOnCreate: true,
      canSendBudget: true,
    });

    const summary = screen.getByLabelText("Importes del documento");
    const footer = summary.parentElement!;
    expect(screen.getByTestId("fixed-dialog-footer")).toContainElement(footer);
    expect(footer).toHaveClass("flex-wrap");
    expect(screen.getByRole("button", { name: "Guardar borrador" })).toHaveAttribute("form", "document-editor-form");
    expect(summary).toHaveTextContent("0 líneas");
    expect(screen.getByRole("complementary",{name:"Resumen y control previo"})).toBeInTheDocument();
    for (const button of Array.from(footer.querySelectorAll("button"))) {
      expect(button).toHaveClass("min-h-11", "sm:min-h-9");
      expect(button).not.toHaveClass("px-8");
    }
  });

  it("groups net, VAT and total in that order", () => {
    renderDialog(baseForm);
    const summary = screen.getByRole("complementary",{name:"Resumen y control previo"});
    expect(summary.textContent).toMatch(/Subtotal sin IVA.*IVA incluido.*Total final/);
    expect(summary.textContent).not.toContain("?");
  });
  it("offers budget emission without a document type selector", () => {
    const onSubmit = vi.fn();
    renderDialog({ ...baseForm, doc_type: "PRESUPUESTO" }, onSubmit, { canSendBudget: true, priceLists: [{ id: "list-1", name: "General" } as PriceListRow],lines:[{...EMPTY_LINE,description:"Producto libre",quantity:1,unit_price:121}] });
    fireEvent.click(screen.getByRole("button", { name: "Emitir presupuesto" }));
    expect(onSubmit).toHaveBeenCalledWith("SEND_BUDGET");
    expect(screen.queryByRole("button", { name: "Revisar y emitir" })).not.toBeInTheDocument();
  });
  it("emits and shares a document budget with one action", () => {
    const onSubmit = vi.fn();
    renderDialog({ ...baseForm, doc_type: "PRESUPUESTO" }, onSubmit, {
      canSendBudget: true,
      priceLists: [{ id: "list-1", name: "General" } as PriceListRow],
      lines:[{...EMPTY_LINE,description:"Producto libre",quantity:1,unit_price:121}],
    });
    fireEvent.click(screen.getByRole("button", { name: "Emitir y compartir" }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith("SEND_BUDGET", true);
    expect(screen.getByRole("button", { name: "Guardar borrador" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Emitir presupuesto" })).toBeInTheDocument();
  });
  it.each([
    { doc_type: "REMITO" as const, canSendBudget: true },
    { doc_type: "PRESUPUESTO" as const, canSendBudget: false },
  ])("does not offer issue and share for $doc_type with permission $canSendBudget", ({ doc_type, canSendBudget }) => {
    renderDialog({ ...baseForm, doc_type }, vi.fn(), { canSendBudget });
    expect(screen.queryByRole("button", { name: "Emitir y compartir" })).not.toBeInTheDocument();
  });
  it("disables issue and share while submitting", () => {
    renderDialog({ ...baseForm, doc_type: "PRESUPUESTO" }, vi.fn(), {
      canSendBudget: true, isSubmitting: true,
      priceLists: [{ id: "list-1", name: "General" } as PriceListRow],
    });
    expect(screen.getByRole("button", { name: "Emitir y compartir" })).toBeDisabled();
  });
  it.each([null, "converted-remito-id"])("offers save and issue for a remito with editing id %s", (editingDocId) => {
    const onSubmit = vi.fn<(intent: DocumentDraftSubmissionIntent) => void>();
    const priceLists: PriceListRow[] = [{
      id: "price-list-1",
      name: "General",
      flete_pct: 0,
      utilidad_pct: 0,
      impuesto_pct: 0,
      round_mode: "none",
      round_to: null,
    }];
    renderDialog(
      { ...baseForm, price_list_id: "price-list-1" },
      onSubmit,
      { canIssueOnCreate: true, priceLists, editingDocId, lines: [{ ...EMPTY_LINE, item_id: "item-1", description: "Caño", quantity: 2, unit_price: 100 }] },
    );

    fireEvent.click(screen.getByRole("button", { name: "Revisar y emitir" }));
    fireEvent.click(screen.getByRole("button", { name: "Emitir remito" }));
    expect(onSubmit).toHaveBeenCalledWith("ISSUE_REMITO");

    fireEvent.submit(document.getElementById("document-editor-form")!);
    expect(onSubmit).toHaveBeenCalledWith("SAVE_DRAFT");
  });

  it("does not offer direct issue for a budget", () => {
    renderDialog(
      { ...baseForm, doc_type: "PRESUPUESTO" },
      vi.fn(),
      { canIssueOnCreate: true },
    );

    expect(screen.queryByRole("button", { name: "Revisar y emitir" })).not.toBeInTheDocument();
  });

  it("keeps the internal customer kind available for remitos", () => {
    renderDialog({ ...baseForm, customer_kind: "INTERNO", customer_name: "" });

    expect(screen.getByText("Uso del remito *")).toBeInTheDocument();
    expect(screen.getByText("Técnico responsable *")).toBeInTheDocument();
    expect(screen.getByText("Tipo / motivo interno *")).toBeInTheDocument();
    expect(screen.queryByText("Destinatario")).not.toBeInTheDocument();
    expect(screen.queryByText("Servicio asociado")).not.toBeInTheDocument();
  });

  it("shows occasional identification without fiscal, technician, or service fields", () => {
    renderDialog(baseForm);

    expect(screen.getByText("Destinatario")).toBeInTheDocument();
    expect(screen.getByText("Uso del remito *")).toBeInTheDocument();
    expect(screen.getByText("Consumidor Final")).toBeInTheDocument();
    expect(screen.getByText("Cliente registrado")).toBeInTheDocument();
    expect(screen.queryByText("Nombre ocasional")).not.toBeInTheDocument();
    expect(screen.queryByText("Tipo *")).not.toBeInTheDocument();
    expect(screen.queryByText("Nombre cliente")).not.toBeInTheDocument();
    expect(screen.queryByText("CUIT")).not.toBeInTheDocument();
    expect(screen.queryByText("Técnico asociado")).not.toBeInTheDocument();
    expect(screen.queryByText("Servicio asociado")).not.toBeInTheDocument();
    expect(screen.queryByText("Cliente registrado", { selector: "label" })).not.toBeInTheDocument();
    expect(screen.queryByText("Cliente / Empresa")).not.toBeInTheDocument();
  });

  it("allows service association only for a registered customer", () => {
    renderDialog({ ...baseForm, recipient_type: "REGISTERED", customer_id: "customer-1", customer_name: "Cliente registrado" });

    expect(screen.queryByText("Tipo de cliente registrado")).not.toBeInTheDocument();
    expect(screen.queryByText("Persona / Particular")).not.toBeInTheDocument();
    expect(screen.getByText("Cliente registrado", { selector: "label" })).toBeInTheDocument();
    expect(screen.getByText("Técnico asociado")).toBeInTheDocument();
    expect(screen.getByText("Servicio asociado")).toBeInTheDocument();
    expect(screen.queryByText("Nombre ocasional")).not.toBeInTheDocument();
  });

  it("locks customer changes while a service is linked", () => {
    renderDialog({
      ...baseForm,
      recipient_type: "REGISTERED",
      customer_id: "customer-1",
      customer_name: "Cliente registrado",
      service_id: "service-1",
    });

    expect(screen.getByText("Cliente bloqueado por el servicio asociado. Desvincula el servicio para cambiar cliente.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Desvincular servicio para cambiar cliente" })).toBeInTheDocument();
  });

  it("shows inline errors for internal remitos without technician or internal type", () => {
    const { onSubmit } = renderDialog({
      ...baseForm,
      customer_kind: "INTERNO",
      customer_name: "",
      technician_id: "",
      internal_remito_type: "",
    });

    fireEvent.submit(document.getElementById("document-editor-form")!);

    expect(screen.getByText("Selecciona un técnico responsable para el remito interno.")).toBeInTheDocument();
    expect(screen.getByText("Selecciona el tipo o motivo interno del remito.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps submit enabled for valid internal remitos", () => {
    const { onSubmit } = renderDialog({
      ...baseForm,
      customer_kind: "INTERNO",
      customer_name: "",
      technician_id: "technician-1",
      internal_remito_type: "DESCUENTO_SUELDO",
      price_list_id:"list-1",
    },vi.fn(),{lines:[{...EMPTY_LINE,item_id:"item",description:"Producto",quantity:1,unit_price:121}]});

    fireEvent.submit(document.getElementById("document-editor-form")!);

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("shows company-scoped available stock while selecting a product", () => {
    renderDialog(
      { ...baseForm, price_list_id: "list-1" },
      vi.fn(),
      {
        availableItems: [{
          id: "item-1",
          sku: "SKU-1",
          name: "Producto con stock",
          unit: "un",
          available_stock: 12,
        }],
      },
    );

    fireEvent.change(
      screen.getByPlaceholderText(/Buscar por SKU, nombre, alias/),
      { target: { value: "Producto" } },
    );

    expect(screen.getByText(/Stock disponible: 12/)).toBeInTheDocument();
  });

  it("allows replacing a zero price without restoring zero while typing", () => {
    const setLines = vi.fn();
    const line: LineDraft = {
      item_id: "item-1",
      sku_snapshot: "SKU-1",
      description: "Producto editable",
      unit: "un",
      quantity: 1,
      unit_price: 0,
      pricing_mode: "MANUAL_PRICE",
      suggested_unit_price: 0,
      base_cost_snapshot: 0,
      list_flete_pct_snapshot: 0,
      list_utilidad_pct_snapshot: 0,
      list_impuesto_pct_snapshot: 0,
      manual_margin_pct: null,
      price_overridden_by: null,
      price_overridden_at: null,
    };
    renderDialog(
      { ...baseForm, price_list_id: "list-1" },
      vi.fn(),
      { lines: [line], setLines },
    );

    expect(screen.queryByRole("spinbutton", { name: "Precio unitario de Producto editable" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Editar precio de Producto editable"}));
    const priceInput = screen.getByRole("spinbutton", { name: "Precio unitario de Producto editable" });
    fireEvent.focus(priceInput);
    expect(priceInput).toHaveValue(null);
    fireEvent.change(priceInput, { target: { value: "125" } });

    expect(priceInput).toHaveValue(125);
    expect(setLines).toHaveBeenCalled();
  });
  it("blocks save and issue while the operator has not decided how to treat changed prices",()=>{
    const before={...EMPTY_LINE,item_id:"item-1",description:"Producto",unit_price:121,pricing_mode:"LIST_PRICE" as const};
    const review:DraftPriceReview={changes:[{index:0,before,current:{...before,unit_price:242}}],blocked:[],beforeTotal:121,currentTotal:242};
    const onPriceChoice=vi.fn();const onSubmit=vi.fn();
    renderDialog({...baseForm,doc_type:"PRESUPUESTO",price_list_id:"list-1"},onSubmit,{lines:[before],canSendBudget:true,priceReview:review,onPriceChoice});
    expect(screen.getByRole("button",{name:"Guardar borrador"})).toBeDisabled();
    expect(screen.getByRole("button",{name:"Emitir presupuesto"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"Conservar precios cotizados"}));
    expect(onPriceChoice).toHaveBeenCalledWith("keep");
    fireEvent.click(screen.getByRole("button",{name:"Actualizar precios vigentes"}));
    expect(onPriceChoice).toHaveBeenCalledWith("update");
    expect(onSubmit).not.toHaveBeenCalled();
  });
  it("previews a draft in a sandbox without issuing or changing its total",()=>{
    const onVatDisplayChange=vi.fn();const onSubmit=vi.fn();
    renderDialog({...baseForm,doc_type:"PRESUPUESTO"},onSubmit,{lines:[{...EMPTY_LINE,description:"Manual",unit_price:121}],buildPreviewHtml:()=>"<html><head></head><body>Vista borrador</body></html>",onVatDisplayChange});
    fireEvent.click(screen.getByRole("button",{name:"Simple"}));
    expect(onVatDisplayChange).toHaveBeenCalledWith("compact");
    fireEvent.click(screen.getByRole("tab",{name:"Vista previa"}));
    expect(screen.getByTitle("Vista previa del borrador")).toHaveAttribute("sandbox","");
    expect(screen.getByText("Sin numeración ni validez comercial hasta guardar y emitir.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Volver a editar"}));
    expect(screen.getByRole("textbox",{name:"Descripción línea manual 1"})).toHaveValue("Manual");
  });
});
