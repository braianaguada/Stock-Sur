import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ItemFormDialog } from "./ItemFormDialog";
import { createItemForm } from "../form";
vi.mock("./ItemSupplierSelect", () => ({ ItemSupplierSelect: () => <div>Seleccionar proveedor</div> }));
describe("ItemFormDialog", () => {
  it("keeps core fields visible and technical data inside a secondary section", () => {
    render(<ItemFormDialog companyId="company-1" aliasSupplierId="" onAliasSupplierChange={vi.fn()}
      open editingItem={null} form={createItemForm()} aliases={[]} newAlias="" isSupplierCode={false} isSaving={false}
      onOpenChange={vi.fn()} onSubmit={vi.fn()} onFormChange={vi.fn()} onGenerateSku={vi.fn()}
      onNewAliasChange={vi.fn()} onSupplierCodeChange={vi.fn()} onAddAlias={vi.fn()} onDeleteAlias={vi.fn()} />);
    const section = screen.getByText("Datos técnicos y demanda").closest("details");
    expect(section).not.toHaveAttribute("open");
    expect(section).not.toContainElement(screen.getByText("Marca"));
    expect(section).not.toContainElement(screen.getByText("Modelo"));
    expect(section).toContainElement(screen.getByText("Descripción interna"));
    expect(section).not.toContainElement(screen.getByText("Detalle comercial"));
    expect(section).not.toContainElement(screen.getByText("Nombre *"));
    expect(section).not.toContainElement(screen.getByText("Unidad *"));
    expect(section).not.toContainElement(screen.getByText("Proveedor"));
    const submit = screen.getByRole("button", { name: "Guardar ficha y continuar" });
    expect(submit).toBeEnabled();
    expect(submit.closest('[data-slot="dialog-footer"]')).not.toBeNull();
    expect(screen.getByLabelText("Nombre *")).toBeRequired();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeEnabled();
  });
  it("submits a duplicate with automatic code without pressing Autogenerar", () => {
    const onSubmit = vi.fn();
    const onGenerateSku = vi.fn();
    render(<ItemFormDialog companyId="company-1" aliasSupplierId="" onAliasSupplierChange={vi.fn()}
      open isDuplicating editingItem={null} form={{ ...createItemForm(), name: "Producto duplicado", sku: "", brand: "Marca ABC", model: "Modelo 123", attributes: "2 mm", description: "Únicamente ficha interna" }}
      aliases={[]} newAlias="" isSupplierCode={false} isSaving={false}
      onOpenChange={vi.fn()} onSubmit={onSubmit} onFormChange={vi.fn()} onGenerateSku={onGenerateSku}
      onNewAliasChange={vi.fn()} onSupplierCodeChange={vi.fn()} onAddAlias={vi.fn()} onDeleteAlias={vi.fn()} />);
    expect(screen.getByPlaceholderText("Automático al guardar")).toHaveValue("");
    expect(screen.getByLabelText("Vista previa en comprobantes")).toHaveTextContent("Producto duplicado - Marca ABC | Modelo 123 | 2 mm");
    expect(screen.getByLabelText("Vista previa en comprobantes")).not.toHaveTextContent("Únicamente ficha interna");
    expect(screen.getByText(/El nuevo código, stock, costo, precios y alias/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Guardar ficha y continuar" }));
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onGenerateSku).not.toHaveBeenCalled();
  });
  it("shows the retained existing SKU when an edit leaves it blank", () => {
    const item = { id: "i", sku: "1234", name: "Producto", supplier: null, brand: null, model: null, attributes: null, unit: "un", category: null, demand_profile: "LOW" as const, demand_monthly_estimate: null, is_active: true };
    render(<ItemFormDialog companyId="company-1" aliasSupplierId="" onAliasSupplierChange={vi.fn()}
      open editingItem={item} form={{ ...createItemForm(item), sku: "" }} aliases={[]} newAlias="" isSupplierCode={false} isSaving={false}
      onOpenChange={vi.fn()} onSubmit={vi.fn()} onFormChange={vi.fn()} onGenerateSku={vi.fn()}
      onNewAliasChange={vi.fn()} onSupplierCodeChange={vi.fn()} onAddAlias={vi.fn()} onDeleteAlias={vi.fn()} />);
    expect(screen.getByLabelText("Vista previa en comprobantes")).toHaveTextContent("SKU: 1234");
  });

});
