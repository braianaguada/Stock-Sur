import { describe, expect, it } from "vitest";
import { cashDocumentDateFilter } from "./cashBusinessDateFilter";

describe("cashDocumentDateFilter", () => {
  it("filters the issue date and Buenos Aires creation date before pagination", () => {
    expect(cashDocumentDateFilter("2026-12-28")).toBe(
      "issue_date.eq.2026-12-28,and(created_at.gte.2026-12-28T03:00:00.000Z,created_at.lt.2026-12-29T03:00:00.000Z)",
    );
  });
  it("handles crossing month and year boundaries", () => {
    expect(cashDocumentDateFilter("2026-12-31")).toContain("created_at.lt.2027-01-01T03:00:00.000Z");
    expect(cashDocumentDateFilter("2024-02-29")).toContain("created_at.lt.2024-03-01T03:00:00.000Z");
  });
  it("rejects invalid dates and filter syntax", () => {
    expect(() => cashDocumentDateFilter("2026-02-30")).toThrow();
    expect(() => cashDocumentDateFilter("2026-12-28,company_id.eq.other")).toThrow();
  });
});
