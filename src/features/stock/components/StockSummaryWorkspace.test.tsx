import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StockSummaryWorkspace } from "./StockSummaryWorkspace";
import { buildStockSummary } from "../summary";
import type { StockRow } from "../types";

const base: StockRow = {
  item_id:"negative",item_name:"Cable de prueba",item_sku:"CAB-1",item_unit:"m",item_supplier:"Proveedor Demo",
  item_brand:null,item_model:null,item_attributes:null,item_category:null,total:-12.25,
  avg_daily_out_30d:0,avg_daily_out_90d:0,avg_daily_out_365d:0,demand_daily:0,days_of_cover:null,
  months_of_cover_low_rotation:null,health:"RED",low_rotation:false,demand_profile:"MEDIUM",demand_monthly_estimate:null,
};
const summary = buildStockSummary([base, {...base,item_id:"zero",item_name:"Sin señal demo",item_sku:"Z-1",total:0},
  {...base,item_id:"urgent",item_name:"Caño demo",item_sku:"C-1",total:0,avg_daily_out_30d:1,avg_daily_out_90d:1,avg_daily_out_365d:1,days_of_cover:0}]);
function props() {return { summary, loading:false,refreshing:false,onRefresh:vi.fn(),onViewAllStock:vi.fn(),onView:vi.fn(),onViewMovements:vi.fn(),pageSize:10,pageSizeOptions:[10,50],onPageSizeChange:vi.fn(),aiSummary:null,aiPending:false,onAiSummary:vi.fn() };}
describe("Stock summary workspace", () => {
  it("filters unique rows from clickable KPIs, then exposes the selected row actions", () => {
    const p=props(); render(<StockSummaryWorkspace {...p} />);
    const table=within(screen.getByRole("table"));
    expect(table.getByText("-12,25 m")).toBeInTheDocument();
    expect(table.queryByText("Sin señal demo")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Filtrar productos con stock negativo"}));
    expect(table.queryByText("Caño demo")).not.toBeInTheDocument();
    fireEvent.click(table.getByRole("button",{name:"Ver detalle de Cable de prueba CAB-1"}));expect(p.onView).toHaveBeenCalledWith(base);
    fireEvent.click(table.getByRole("button",{name:"Buscar movimientos de Cable de prueba CAB-1"}));expect(p.onViewMovements).toHaveBeenCalledWith(base);
    fireEvent.click(screen.getByRole("button",{name:"1 sin saldo ni salidas"}));
    expect(table.getByText("Sin señal demo")).toBeInTheDocument();
    expect(table.queryByText("Cable de prueba")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Ver todos los productos en Stock"}));expect(p.onViewAllStock).toHaveBeenCalledOnce();
  });
  it("does not present false zero values while loading or on failed responses", () => {
    const p=props();const {rerender}=render(<StockSummaryWorkspace {...p} loading />);
    expect(screen.getByText("Cargando resumen de Stock")).toBeVisible();
    expect(screen.queryByText("Productos consultados")).not.toBeInTheDocument();
    rerender(<StockSummaryWorkspace {...p} error={new Error("503")} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar el stock");
    fireEvent.click(screen.getByRole("button",{name:"Reintentar"}));expect(p.onRefresh).toHaveBeenCalledOnce();
  });
  it("distinguishes no matching products from no stock alerts and calls IA only on explicit action", () => {
    const p=props();render(<StockSummaryWorkspace {...p} />);
    expect(p.onAiSummary).not.toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText("Nombre, SKU, marca o proveedor"),{target:{value:"nada que exista"}});
    expect(screen.getByText("No hay productos que coincidan con estos filtros.")).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Resumir con IA"}));expect(p.onAiSummary).toHaveBeenCalledOnce();
  });
});
