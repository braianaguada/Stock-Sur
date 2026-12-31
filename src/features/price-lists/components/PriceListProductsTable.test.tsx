import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PriceListProductsTable } from "@/features/price-lists/components/PriceListProductsTable";
import type { PriceListProductRow } from "@/features/price-lists/types";

const row: PriceListProductRow = {
  item_id: "item-1",
  sku: "SKU-1",
  name: "Producto prueba",
  attributes: null,
  brand: null,
  model: null,
  category: null,
  unit: "un",
  previous_base_cost: null,
  base_cost: 1000,
  cost_variation_pct: null,
  calculated_price: 1256.35,
  final_price_override: null,
  manual_price_enabled: false,
  manual_price_note: null,
  manual_price_updated_at: null,
  manual_price_updated_by: null,
  needs_recalculation: false,
  last_calculated_at: null,
  last_calculated_by: null,
};

function renderTable(priceRoundingConfig: { enabled: boolean; increment: number | null }) {
  return render(
    <TooltipProvider>
      <PriceListProductsTable
        rows={[row]}
        columnVisibility={{}}
        priceRoundingConfig={priceRoundingConfig}
      />
    </TooltipProvider>,
  );
}

describe("PriceListProductsTable", () => {
  it("uses the final rounded amount in the margin, never the raw formula", () => {
    render(<TooltipProvider><PriceListProductsTable rows={[{...row, calculated_price: 1452}]} columnVisibility={{}} freightPct={10} taxPct={10} priceRoundingConfig={{enabled: true, increment: 500}} /></TooltipProvider>);
    expect(screen.getByText("$1.500,00")).toBeInTheDocument();
    expect(screen.getByText("19,3%")).toBeInTheDocument();
  });
  it("keeps positive low prices and distinguishes missing or pending pricing", () => {
    render(<TooltipProvider><PriceListProductsTable rows={[{...row, base_cost: 100, calculated_price: 245.57},{...row,item_id:"second",base_cost:0,calculated_price:0},{...row,item_id:"third",needs_recalculation:true}]} columnVisibility={{}} priceRoundingConfig={{enabled: true, increment: 500}} /></TooltipProvider>);
    expect(screen.getByText("$245,57")).toBeInTheDocument();
    expect(screen.getByText("Sin precio")).toBeInTheDocument();
    expect(screen.getAllByText("Sin verificar")).toHaveLength(2);
    expect(screen.getAllByText("Actualizado")).toHaveLength(1);
  });

  it("shows a valid 100% gross margin only for explicit zero cost and positive manual price", () => {
    render(<TooltipProvider><PriceListProductsTable rows={[
      {...row, item_id:"zero", name:"Bonificado",base_cost:0,cost_known:true,manual_price_enabled:true,final_price_override:1210},
      {...row, item_id:"unknown",name:"Sin costo",base_cost:0,cost_known:false,manual_price_enabled:true,final_price_override:1210}
    ]} columnVisibility={{}} taxPct={21} /></TooltipProvider>);
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(screen.getByText("Actualizado")).toBeInTheDocument();
    expect(screen.getAllByText("Sin costo")).not.toHaveLength(0);
    expect(screen.getAllByText("$1.210,00")).toHaveLength(2);
  });
  it("shows the rounded operational price when rounding is enabled", () => {
    renderTable({ enabled: true, increment: 500 });

    expect(screen.getByText("$1.500,00")).toBeInTheDocument();
    expect(screen.getByLabelText("Redondeado desde $1.256,35")).toBeInTheDocument();
    expect(screen.getByText("Original $1.256,35")).toBeInTheDocument();
  });

  it("shows the original list price when rounding is disabled", () => {
    renderTable({ enabled: false, increment: 500 });

    expect(screen.getByText("$1.256,35")).toBeInTheDocument();
    expect(screen.queryByText("Redondeado")).not.toBeInTheDocument();
  });

  it("does not mutate the persisted price row while rendering", () => {
    renderTable({ enabled: true, increment: 500 });

    expect(row.calculated_price).toBe(1256.35);
  });

  it("shows product override as the operational price without rounding", () => {
    render(
      <TooltipProvider>
        <PriceListProductsTable
          rows={[{ ...row, final_price_override: 2100, manual_price_enabled: true }]}
          columnVisibility={{}}
          priceRoundingConfig={{ enabled: true, increment: 500 }}
        />
      </TooltipProvider>,
    );

    expect(screen.getByText("$2.100,00")).toBeInTheDocument();
    expect(screen.getByText("Personalizado")).toHaveAttribute("data-pill-wrap", "false");
    expect(screen.getByText("Personalizado")).toHaveAttribute("title", "Usa precio personalizado para esta lista");
    expect(screen.getByText("Fórmula: $1.256,35")).toBeInTheDocument();
  });

  it("shows gross margin over net sales instead of markup including tax", () => {
    render(
      <TooltipProvider>
        <PriceListProductsTable
          rows={[{ ...row, base_cost: 1000, calculated_price: 1452 }]}
          columnVisibility={{}}
          freightPct={10}
          taxPct={10}
          priceRoundingConfig={{ enabled: false, increment: null }}
        />
      </TooltipProvider>,
    );

    expect(screen.getByText("Margen bruto")).toBeInTheDocument();
    expect(screen.getByText("16,7%")).toBeInTheDocument();
  });
});
