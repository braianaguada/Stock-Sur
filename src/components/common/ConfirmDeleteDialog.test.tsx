import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDeleteDialog } from "./ConfirmDeleteDialog";

describe("opt-in wait for operation result", () => {
  it("does not close on confirm, blocks duplicate/cancel while pending, permits retry or explicit cancel after failure", () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    const props = { open: true, onOpenChange, onConfirm, waitForResult: true, description: "Operación de prueba" };
    const { rerender } = render(<ConfirmDeleteDialog {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    rerender(<ConfirmDeleteDialog {...props} isPending />);
    expect(screen.getByRole("button", { name: "Procesando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    rerender(<ConfirmDeleteDialog {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    expect(onConfirm).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    rerender(<ConfirmDeleteDialog {...props} open={false} />);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
  it("retains preexisting automatic closing for unmodified callers", () => {
    const onOpenChange = vi.fn();
    const onConfirm = vi.fn();
    render(<ConfirmDeleteDialog open description="Prueba" onOpenChange={onOpenChange} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", {name:"Eliminar"}));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
