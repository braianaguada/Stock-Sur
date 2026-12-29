import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { StockBadge } from "@/features/price-lists/components/StockBadge";

function renderBadge(total: number | undefined, unit?: string) {
  return render(<TooltipProvider delayDuration={0}><StockBadge total={total} unit={unit}/></TooltipProvider>);
}

describe("StockBadge", () => {
  it("identifies unavailable stock data instead of showing zero", () => {
    renderBadge(undefined);
    expect(screen.getByText("Sin datos")).toHaveAttribute("data-pill-tone","muted");
    expect(screen.getByText("—")).toHaveAttribute("data-stock-missing","true");
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  it("identifies exact zero and exposes its true value", async () => {
    renderBadge(0, "un");
    const badge = screen.getByText("Sin stock");
    expect(badge).toHaveAttribute("data-pill-tone","danger");
    expect(screen.getByText("0")).toHaveAttribute("data-stock-negative","false");
    fireEvent.focus(badge.parentElement!);
    expect(await screen.findAllByText("Stock actual: 0 un")).not.toHaveLength(0);
  });

  it("keeps a negative amount signed (never zero) in the cell and tooltip", async () => {
    renderBadge(-283, "m");
    expect(screen.getByText("-283")).toHaveAttribute("data-stock-negative","true");
    const badge = screen.getByText("Negativo");
    expect(badge).toHaveAttribute("data-pill-tone","danger");
    expect(screen.queryByText("Sin stock")).not.toBeInTheDocument();
    fireEvent.focus(badge.parentElement!);
    expect(await screen.findAllByText("Stock actual: -283 m")).not.toHaveLength(0);
    expect(screen.queryByText("Stock actual: 0")).not.toBeInTheDocument();
  });

  it("keeps fractional amounts and does not assume low demand in pricing", async () => {
    renderBadge(1.23456, "kg");
    expect(screen.getByText("1,23456")).toBeInTheDocument();
    const badge = screen.getByText("Disponible");
    expect(badge).toHaveAttribute("data-pill-tone","success");
    expect(screen.queryByText("Stock bajo")).not.toBeInTheDocument();
    fireEvent.focus(badge.parentElement!);
    expect(await screen.findAllByText("Stock actual: 1,23456 kg")).not.toHaveLength(0);
  });
});
