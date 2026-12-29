import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DocumentsListFilters, type DocumentListCriteria } from "./DocumentsListFilters";

const defaults: DocumentListCriteria = { type: "ALL", status: "ALL", customer: "ALL", technician: "ALL", from: "", to: "" };
function Harness({ onChange = vi.fn(), initial = defaults }: { onChange?: ReturnType<typeof vi.fn>; initial?: DocumentListCriteria }) {
  const [search, setSearch] = useState("");
  const [criteria, setCriteria] = useState(initial);
  return <DocumentsListFilters search={search} onSearchChange={setSearch} criteria={criteria} onChange={(value) => { onChange(value); setCriteria(value); }} customers={[{ id: "customer-demo", name: "Cliente ficticio" }]} technicians={[]} />;
}

describe("Documentos filters", () => {
  it("holds edited dates until Apply and cancels draft safely", async () => {
    const onChange = vi.fn(); render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Filtros" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Desde"), { target: { value: "2026-12-10" } });
    fireEvent.change(within(dialog).getByLabelText("Hasta"), { target: { value: "2026-12-01" } });
    expect(within(dialog).getByRole("alert")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Aplicar filtros" })).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await userEvent.click(screen.getByRole("button", { name: "Filtros" }));
    const reopened = screen.getByRole("dialog");
    expect(within(reopened).getByLabelText("Desde")).toHaveValue("");
    fireEvent.change(within(reopened).getByLabelText("Desde"), { target: { value: "2026-12-01" } });
    fireEvent.change(within(reopened).getByLabelText("Hasta"), { target: { value: "2026-12-10" } });
    await userEvent.click(within(reopened).getByRole("button", { name: "Aplicar filtros" }));
    expect(onChange).toHaveBeenCalledWith({ ...defaults, from: "2026-12-01", to: "2026-12-10" });
    expect(screen.getByRole("button", { name: "Filtros (1 activos)" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Quitar filtro: Fecha/ }));
    expect(onChange).toHaveBeenLastCalledWith(defaults);
  });
  it("does not remove search until Limpiar filtros", async () => {
    render(<Harness initial={{ ...defaults, type: "REMITO" }} />);
    const search = screen.getByRole("textbox", { name: "Buscar documentos" });
    await userEvent.type(search, "123");
    expect(search).toHaveValue("123");
    await userEvent.click(screen.getByRole("button", { name: "Quitar filtro: Remitos" }));
    expect(search).toHaveValue("123");
    await userEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    expect(search).toHaveValue("");
  });
});
