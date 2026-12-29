import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ItemsDataTable } from "@/features/items/components/ItemsDataTable";
import type { Item, ItemOperationalMeta } from "@/features/items/types";

const item: Item = {
  id: "item-1",
  sku: "SKU-1",
  name: "Producto prueba",
  supplier: null,
  brand: null,
  model: null,
  attributes: null,
  unit: "un",
  category: null,
  demand_profile: "LOW",
  demand_monthly_estimate: null,
  is_active: true,
};

const meta: ItemOperationalMeta = {
  stock: 10,
  base_cost: 1000,
  main_price: 1500,
  main_price_original: 1256.35,
  main_price_list_name: "Lista A",
  margin_pct: 33.3,
};

function renderTable(operationalMeta = meta, onDuplicate = vi.fn(), canManageCatalog = true) {
  return render(
    <MemoryRouter>
      <TooltipProvider>
        <ItemsDataTable
          items={[item]}
          isLoading={false}
          pageSize={10}
          selectedItemIds={[]}
          columnVisibility={{}}
          sortBy="name"
          sortDirection="asc"
          stockByItemId={new Map([["item-1", 10]])}
          operationalMetaByItemId={new Map([["item-1", operationalMeta]])}
          onSort={vi.fn()}
          onSelectionChange={vi.fn()}
          canManageCatalog={canManageCatalog}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onRestore={vi.fn()}
          onDuplicate={onDuplicate}
        />
      </TooltipProvider>
    </MemoryRouter>,
  );
}

describe("ItemsDataTable", () => {
  it("renders the effective selling price and list without the obsolete status columns", () => {
    renderTable();

    expect(screen.queryByText("Precio principal")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Estado operativo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Activo" })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Precio de venta" })).toBeInTheDocument();
    expect(screen.getByText("$ 1.500")).toBeInTheDocument();
    expect(screen.getByText("Lista A")).toBeInTheDocument();
  });

  it("does not mutate the operational metadata source while rendering", () => {
    renderTable();

    expect(meta.main_price_original).toBe(1256.35);
    expect(meta.main_price).toBe(1500);
  });

  it("renders a compact mobile catalog card with operational data", () => {
    renderTable();

    const mobileList = screen.getByTestId("items-mobile-list");
    const card = within(mobileList).getByTestId("item-mobile-card");

    expect(within(card).getByText("Producto prueba")).toBeInTheDocument();
    expect(within(card).getByText("SKU-1")).toBeInTheDocument();
    expect(within(card).getByText("Costo base")).toBeInTheDocument();
    expect(within(card).getByText("33,3%")).toBeInTheDocument();
    expect(within(card).getByText("OK").closest("[title]"))
      .toHaveAttribute("title", "Sin alertas operativas");
    expect(within(card).getByRole("checkbox", { name: "Seleccionar Producto prueba" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Duplicar ítem" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Desactivar" })).toBeInTheDocument();
  });

  it("delegates item duplication without writing data directly", () => {
    const onDuplicate = vi.fn();
    renderTable(meta, onDuplicate);

    const card = within(screen.getByTestId("items-mobile-list")).getByTestId("item-mobile-card");
    fireEvent.click(within(card).getByRole("button", { name: "Duplicar ítem" }));

    expect(onDuplicate).toHaveBeenCalledWith(item);
  });
});

it("never exposes mutation actions or selection to stock viewers", () => {
  renderTable(meta, vi.fn(), false);
  expect(screen.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Desactivar" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Duplicar ítem" })).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: /Seleccionar/i })).not.toBeInTheDocument();
});
