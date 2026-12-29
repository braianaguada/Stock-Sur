import { describe, expect, it } from "vitest";
import { EMPTY_DASHBOARD } from "../dashboard-insights";
import { buildLocalDashboardSummary } from "./useDashboardAiSummary";
describe("local dashboard summary", () => {
  it("does not invent health or cash data with no permissions", () => {
    expect(buildLocalDashboardSummary(EMPTY_DASHBOARD)).toBe("No hay pendientes visibles en los módulos autorizados.");
  });
  it("prioritizes actionable items and ignores zero counts", () => {
    const summary = buildLocalDashboardSummary({
      ...EMPTY_DASHBOARD,
      actions: [
        { key: "info", label: "Informativo", count: 1, tone: "info", href: "/" , detail: "" },
        { key: "urgent", label: "Urgente", count: 2, tone: "danger", href: "/", detail: "" },
        { key: "zero", label: "Vacío", count: 0, tone: "warning", href: "/", detail: "" },
      ],
    });
    expect(summary).toContain("Urgente (2), Informativo (1)");
    expect(summary).not.toContain("Vacío");
  });
});
