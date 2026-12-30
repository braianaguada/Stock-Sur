import { describe, expect, it } from "vitest";
import type { StockRow } from "./types";
import { buildStockInsights } from "./insights";
import { buildStockSummary, DEFAULT_SUMMARY_CRITERIA, filterStockSummary, formatSummaryCoverage } from "./summary";

const row = (id: string, overrides: Partial<StockRow> = {}): StockRow => ({
  item_id: id, item_name: `Producto ${id}`, item_sku: id, item_unit: "un", item_supplier: null,
  item_brand: null, item_model: null, item_attributes: null, item_category: null,
  total: 10, avg_daily_out_30d: 1, avg_daily_out_90d: 1, avg_daily_out_365d: 1,
  demand_daily: 1, days_of_cover: 10, months_of_cover_low_rotation: null,
  health: "YELLOW", low_rotation: false, demand_profile: "MEDIUM", demand_monthly_estimate: null,
  ...overrides,
});
const noDemand = { avg_daily_out_30d: 0, avg_daily_out_90d: 0, avg_daily_out_365d: 0, demand_daily: 0, days_of_cover: null };

describe("unique stock summary", () => {
  it("prioritizes all negative balances over purchases, including no outbound history", () => {
    const rows = [row("no-history", { ...noDemand, total: -0.25 }), row("history", { total: -5, days_of_cover: -5 }), row("zero", { total: 0, days_of_cover: 0 })];
    const alerts = buildStockInsights(rows);
    expect(alerts.map(alert => alert.kind)).toEqual(["STOCK_NEGATIVE", "STOCK_NEGATIVE", "STOCKOUT"]);
    const summary = buildStockSummary(rows, alerts);
    expect(summary.counts).toMatchObject({ negative: 2, urgent: 1 });
    expect(summary.entries[0].primary.suggestedAction).toContain("no indica que haya que comprar");
    expect(formatSummaryCoverage(rows[0])).toBe("No aplica");
  });

  it("counts products once, retains secondary reasons and separates no signal", () => {
    const rows = [
      row("spike", { total: 8, days_of_cover: 6, avg_daily_out_30d: 2, avg_daily_out_90d: 1 }),
      row("signal", { ...noDemand, total: 0, health: "RED", demand_monthly_estimate: 15 }),
      row("zero", { total: 0, days_of_cover: 0 }),
      row("dormant", { ...noDemand, total: 5 }),
      row("healthy", { total: 35, days_of_cover: 35 }),
    ];
    const summary = buildStockSummary(rows);
    expect(summary.total).toBe(5);
    expect(summary.withStock).toBe(3);
    expect(summary.alertCount).toBe(3);
    expect(summary.withoutAlerts).toBe(2);
    expect(summary.counts).toEqual({ negative: 0, urgent: 2, soon: 0, opportunity: 1, signal: 1 });
    const spike = summary.entries.find(entry => entry.row.item_id === "spike")!;
    expect(spike.priority).toBe("urgent");
    expect(spike.reasons.map(reason => reason.kind)).toEqual(["LOW_COVERAGE", "DEMAND_SPIKE"]);
    expect(filterStockSummary(summary.entries, DEFAULT_SUMMARY_CRITERIA).map(e => e.row.item_id)).toEqual(["zero", "spike", "dormant"]);
    expect(filterStockSummary(summary.entries, { ...DEFAULT_SUMMARY_CRITERIA, priority: "signal" }).map(e => e.row.item_id)).toEqual(["signal"]);
    expect(filterStockSummary(summary.entries, { ...DEFAULT_SUMMARY_CRITERIA, kind: "DEMAND_SPIKE" }).map(e => e.row.item_id)).toEqual(["spike"]);
  });
  it("finds new commercial characteristics without exposing private ones",()=>{
    const product=row("SKU-Y",{item_name:"Manguera",item_attributes:"Legacy",total:-1,item_characteristics_v2:[
      {key:"diametro",label:"Diámetro",value:"3/8",unit:"pulg",commercial:true,order:10},
      {key:"interno",label:"Nota",value:"PRIVADO123",unit:null,commercial:false,order:20}
    ]});
    const summary=buildStockSummary([product]);
    expect(filterStockSummary(summary.entries,{...DEFAULT_SUMMARY_CRITERIA,search:"diámetro 3/8"})).toHaveLength(1);
    expect(filterStockSummary(summary.entries,{...DEFAULT_SUMMARY_CRITERIA,search:"PRIVADO123"})).toHaveLength(0);
  });

  it("searches complete item identity and filters priority, reason and rotation before pagination", () => {
    const rows = [
      row("SKU-1", { item_name: "Caño de cobre", item_supplier: "Ficticio Sur", demand_profile: "HIGH", total: -1 }),
      row("SKU-2", { item_name: "Caño de cobre", item_supplier: "Otro", demand_profile: "LOW", total: -3 }),
      row("SKU-3", { item_name: "Control", total: 10 }),
    ];
    const summary = buildStockSummary(rows);
    expect(filterStockSummary(summary.entries, { ...DEFAULT_SUMMARY_CRITERIA, search: "Ficticio Sur", priority: "negative", demand: "HIGH" }).map(e => e.row.item_id)).toEqual(["SKU-1"]);
    expect(filterStockSummary(summary.entries, { ...DEFAULT_SUMMARY_CRITERIA, search: "SKU-2" }).map(e => e.row.item_id)).toEqual(["SKU-2"]);
    expect(formatSummaryCoverage(row("low", { low_rotation: true, months_of_cover_low_rotation: 24.5 }))).toBe("24,5 meses");
  });
});
