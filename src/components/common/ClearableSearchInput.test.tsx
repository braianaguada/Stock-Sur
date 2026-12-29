import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ClearableSearchInput } from "./ClearableSearchInput";

describe("ClearableSearchInput", () => {
  it("clears and restores keyboard focus without submitting the form", async () => {
    const user = userEvent.setup();
    const submit = vi.fn((event) => event.preventDefault());
    function Fixture() {
      const [value, setValue] = useState("caño");
      return <form onSubmit={submit}>
        <ClearableSearchInput aria-label="Buscar productos" value={value} onValueChange={setValue} />
      </form>;
    }
    render(<Fixture />);
    const input = screen.getByRole("textbox", { name: "Buscar productos" });
    await user.click(screen.getByRole("button", { name: "Limpiar búsqueda" }));
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
    expect(submit).not.toHaveBeenCalled();
    await user.type(input, "válvula");
    expect(input).toHaveValue("válvula");
    expect(screen.getByRole("button", { name: "Limpiar búsqueda" })).toBeInTheDocument();
  });

  it.each([{ disabled: true }, { readOnly: true }])("does not offer clear for a locked search (%j)", (props) => {
    const onValueChange = vi.fn();
    render(<ClearableSearchInput {...props} aria-label="Buscar productos" value="caño" onValueChange={onValueChange} />);
    expect(screen.queryByRole("button", { name: "Limpiar búsqueda" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Buscar productos" })).toHaveValue("caño");
    expect(onValueChange).not.toHaveBeenCalled();
  });
});
