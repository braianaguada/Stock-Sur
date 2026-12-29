import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EntityDialog } from "./EntityDialog";
import { EntityFormActions } from "./EntityFormActions";

describe("EntityFormActions", () => {
  it("submits and validates a form from the non-scrolling footer and cancels without submitting", async () => {
    const user = userEvent.setup();
    const cancel = vi.fn(), submit = vi.fn((event) => event.preventDefault());
    render(<EntityDialog open title="Nuevo registro" onOpenChange={vi.fn()} mobileFullScreen footer={<EntityFormActions formId="test-form" onCancel={cancel} label="Crear registro" showRequired />}>
      <form id="test-form" onSubmit={submit}><label htmlFor="test-name">Nombre</label><input id="test-name" required /></form>
    </EntityDialog>);
    const button = screen.getByRole("button", {name:"Crear registro"});
    expect(button.closest('[data-slot="dialog-footer"]')).not.toBeNull();
    await user.click(button);
    expect(submit).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Nombre"), "Prueba");
    await user.click(button);
    expect(submit).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", {name:"Cancelar"}));
    expect(cancel).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledOnce();
  });
  it("disables both actions during save", () => {
    render(<EntityFormActions formId="test-form" onCancel={vi.fn()} isSaving />);
    expect(screen.getByRole("button", {name:"Guardando…"})).toBeDisabled();
    expect(screen.getByRole("button", {name:"Cancelar"})).toBeDisabled();
  });
});
