import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_COMPANY_SETTINGS } from "@/contexts/company-brand-context";
import type { DocLineRow, DocRow } from "../types";
import type { DocumentVatDisplay } from "../lib/presentation";
import { DocumentsPreviewDialog } from "./DocumentsPreviewDialog";

function renderPreview(docType: DocRow["doc_type"], canPrint = true, trackVat = false, unpriced = false, overrides: Partial<ComponentProps<typeof DocumentsPreviewDialog>> = {}, state: DocRow["status"] = "BORRADOR") {
  const document: DocRow = {
    id: "preview-document", doc_type: docType, status: state, point_of_sale: 9,
    document_number: null, issue_date: "2026-10-17", customer_id: null,
    customer_name: "Cliente final", customer_tax_id: null, customer_tax_condition: null,
    customer_kind: "GENERAL", internal_remito_type: null, payment_terms: null,
    delivery_address: null, salesperson: null, valid_until: null, price_list_id: null,
    source_document_id: null, source_document_type: null, source_document_number_snapshot: null,
    external_invoice_number: null, external_invoice_date: null, external_invoice_status: null,
    notes: null, subtotal: unpriced ? 0 : 100, tax_total: unpriced ? 0 : 21, total: unpriced ? 0 : 121, created_at: "2026-10-17T12:00:00Z",
  };
  const props: ComponentProps<typeof DocumentsPreviewDialog> = {
    open: true, onOpenChange: vi.fn(), selectedDocument: document,
    selectedLines: trackVat ? [{ id: "line", item_id: null, line_order: 1, description: "Producto demo", quantity: 2, unit: "un", unit_price: unpriced ? 0 : 60.5, line_total: unpriced ? 0 : 121 } as DocLineRow] : [], selectedEvents: [], eventUserNamesById: new Map(),
    sourceDocumentLabel: null, technicianName: null, companySettings: DEFAULT_COMPANY_SETTINGS,
    canPrintDocument: canPrint, onOpenPrint: vi.fn(), onDownloadPdf: vi.fn(),
    onDuplicateDocument: vi.fn(), isDuplicatingDocument: false, canDuplicateDocument: true,
    canRegisterInCash: false, isRegisteredInCash: false, onRegisterInCash: vi.fn(),
    ...overrides,
  };
  function ControlledPreview() {
    const [value, setValue] = useState<DocumentVatDisplay>("detailed");
    return <DocumentsPreviewDialog {...props} vatDisplay={value} onVatDisplayChange={setValue} />;
  }
  render(trackVat ? <ControlledPreview /> : <DocumentsPreviewDialog {...props} />);
  return props;
}

describe("DocumentsPreviewDialog compact layout", () => {
  it("presents historical Cliente final snapshots as Consumidor Final without a duplicated buyer name", () => {
    renderPreview("PRESUPUESTO");
    expect(screen.getByText("Consumidor Final")).toBeVisible();
    expect(screen.queryByText("Nombre ocasional")).not.toBeInTheDocument();
  });
  it("distinguishes incomplete loading and disables output actions until products arrive", () => {
    renderPreview("PRESUPUESTO", true, true, false, { detailLoading: true });
    expect(screen.getByText("Cargando documento y productos")).toBeVisible();
    expect(screen.queryByText("Sin productos para mostrar")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir impresion" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Duplicar" })).toBeDisabled();
  });
  it("shows retriable detail failures, not an empty document, and allows returning", () => {
    const retry = vi.fn(); const close = vi.fn();
    renderPreview("REMITO", true, true, false, { detailError: "Sin conexión", onRetryDetail: retry, onOpenChange: close });
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar el documento completo");
    expect(screen.queryByText("Producto demo")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(retry).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(close).toHaveBeenCalledWith(false);
  });
  it("isolates history errors from the complete document and allows retry", () => {
    const retry = vi.fn();
    renderPreview("PRESUPUESTO", true, true, false, { historyError: "Sin conexión", onRetryHistory: retry });
    expect(screen.getByRole("button", { name: "Abrir impresion" })).toBeEnabled();
    fireEvent.click(screen.getByRole("tab", { name: "Historial" }));
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar el historial");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(retry).toHaveBeenCalledOnce();
  });
  it("opens editing only for authorized drafts and reports cash status only for emitted remitos", () => {
    const edit = vi.fn();
    renderPreview("PRESUPUESTO", true, true, false, { canEditDraft: true, onEditDraft: edit });
    fireEvent.click(screen.getByRole("button", { name: "Editar borrador" }));
    expect(edit).toHaveBeenCalledWith(expect.objectContaining({ doc_type: "PRESUPUESTO", status: "BORRADOR" }));
    expect(screen.queryByRole("button", { name: "Registrar en Caja" })).not.toBeInTheDocument();
  });
  it("toggles detailed and compact presentation without changing the document total", () => {
    const props = renderPreview("PRESUPUESTO", true, true);
    expect(screen.getByText("IVA 21%")).toBeVisible();
    expect(screen.getByText("IVA incluido (21%)")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Ocultar desglose de IVA" }));
    expect(screen.queryByText("IVA 21%")).not.toBeInTheDocument();
    expect(screen.queryByText("IVA incluido (21%)")).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Importe" })).toBeVisible();
    expect(screen.getByText("Total presupuesto").parentElement?.textContent).toContain("121,00");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar desglose de IVA" }));
    expect(screen.getByText("IVA 21%")).toBeVisible();
    expect(props.selectedDocument).toMatchObject({ subtotal: 100, tax_total: 21, total: 121 });
  });

  it("does not offer a VAT toggle or any amounts on an unvalued remito", () => {
    renderPreview("REMITO", true, true, true);
    expect(screen.queryByRole("button", { name: /desglose de IVA/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Importe" })).not.toBeInTheDocument();
    expect(screen.queryByText("Total documento")).not.toBeInTheDocument();
  });
  it.each(["REMITO", "PRESUPUESTO"] as const)("reserves the available body height for %s without inherited desktop padding or gaps", (docType) => {
    const props = renderPreview(docType);
    const dialog = screen.getByRole("dialog", { name: "Vista previa del documento" });
    // p-0 alone does not override the dialog base's responsive sm:p-6.
    expect(dialog).toHaveClass("p-0", "sm:p-0", "gap-0", "overflow-hidden");
    expect(screen.queryByText("Revision comercial, productos y trazabilidad.")).not.toBeInTheDocument();
    expect(dialog.querySelector(".flex-1")).toHaveClass("min-h-0", "overflow-hidden");

    const print = screen.getByRole("button", { name: "Abrir impresion" });
    const download = screen.getByRole("button", { name: "Descargar PDF" });
    const duplicate = screen.getByRole("button", { name: "Duplicar" });
    for (const action of [print, download, duplicate]) expect(action).toHaveClass("h-9");
    fireEvent.click(print);
    fireEvent.click(download);
    fireEvent.click(duplicate);
    expect(props.onOpenPrint).toHaveBeenCalledWith(props.selectedDocument);
    expect(props.onDownloadPdf).toHaveBeenCalledWith(props.selectedDocument);
    expect(props.onDuplicateDocument).toHaveBeenCalledWith(props.selectedDocument);
  });

  it("keeps document and history switching available in the compact mobile bar", () => {
    renderPreview("REMITO");
    const tabs = within(screen.getByRole("tablist"));
    fireEvent.click(tabs.getByRole("tab", { name: "Historial (0)" }));
    expect(tabs.getByRole("tab", { name: "Historial (0)" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(tabs.getByRole("tab", { name: "Documento" }));
    expect(tabs.getByRole("tab", { name: "Documento" })).toHaveAttribute("aria-selected", "true");
  });

  it("preserves print and download permission checks", () => {
    renderPreview("PRESUPUESTO", false);
    expect(screen.getByRole("button", { name: "Abrir impresion" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeDisabled();
  });
  it("keeps the internal context visible and prevents printing a failed context", () => {
    renderPreview("REMITO", true, true, true, { technicianName: "Técnico demo", internalContext: { destination: "Instalación de ejemplo" }, internalContextError: "Sin red" });
    expect(screen.getByText("Instalación de ejemplo")).toBeVisible();
    expect(screen.getByRole("button", { name: "Abrir impresion" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Registrar en Caja" })).not.toBeInTheDocument();
  });
  it.each(["ENVIADO", "APROBADO"] as const)("keeps approval and conversion independent for %s", (status) => {
    const approve = vi.fn(); const convert = vi.fn();
    const row = renderPreview("PRESUPUESTO", true, true, false, { onApproveBudget: approve, onConvertBudget: convert }, status);
    if (status === "ENVIADO") {
      expect(screen.queryByRole("button", { name: "Convertir a remito" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Registrar aprobación" }));
      expect(approve).toHaveBeenCalledWith(row.selectedDocument);
      expect(convert).not.toHaveBeenCalled();
    } else {
      expect(screen.queryByRole("button", { name: "Registrar aprobación" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Convertir a remito" }));
      expect(convert).toHaveBeenCalledWith(row.selectedDocument);
      expect(approve).not.toHaveBeenCalled();
    }
  });
});
