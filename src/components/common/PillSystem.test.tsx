import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CategoryBadge, CountBadge, HealthBadge, InfoBadge, StatusBadge } from "./VisualSystem";
import { DOCUMENT_STATUS_TONE } from "@/features/documents/constants";
import { SERVICE_STATUS_TONE } from "@/features/services/constants";
import { PRICE_LIST_STATUS_TONE } from "@/features/price-lists/constants";
describe("shared pill contract", () => {
  it("distinguishes semantic kind, tone and announcement; never masquerades as buttons", () => {
    render(<><StatusBadge tone="warning" announce>Pendiente</StatusBadge><CategoryBadge>Administrador</CategoryBadge><CountBadge>176 referencias</CountBadge><InfoBadge>Actualizando</InfoBadge><HealthBadge tone="danger">Crítico</HealthBadge></>);
    expect(screen.getByRole("status")).toHaveAttribute("data-pill-tone","warning");
    expect(screen.getByText("Administrador")).toHaveAttribute("data-ui-pill","category");
    expect(screen.getByText("176 referencias")).toHaveAttribute("data-ui-pill","count");
    expect(screen.getByText("Actualizando")).toHaveAttribute("data-ui-pill","info");
    expect(screen.getByText("Crítico")).toHaveAttribute("data-pill-tone","danger");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
  it("allows long arbitrary labels to reflow, short states stay atomic", () => {
    render(<><StatusBadge tone="danger">Negativo</StatusBadge><StatusBadge tone="warning">Etiqueta larga que requiere una acción del operador</StatusBadge></>);
    expect(screen.getByText("Negativo")).toHaveAttribute("data-pill-wrap","false");
    expect(screen.getByText("Etiqueta larga que requiere una acción del operador")).toHaveAttribute("data-pill-wrap","true");
  });
  it("uses one semantic map per document family and price list", () => {
    expect(DOCUMENT_STATUS_TONE.ANULADO).toBe(SERVICE_STATUS_TONE.CANCELLED);
    expect(DOCUMENT_STATUS_TONE.ENVIADO).toBe(SERVICE_STATUS_TONE.SENT);
    expect(PRICE_LIST_STATUS_TONE.PENDING).toBe("warning");
  });
});
