import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { QuoteEditorDialog } from "./QuoteEditorDialog";
import type { QuoteLine } from "../types";

describe("QuoteEditorDialog responsive editor", () => {
  it("keeps all line controls labelled and total arithmetic unchanged", () => {
    const onSubmit = vi.fn();
    const onOpenChange = vi.fn();
    function Harness() {
      const [lines, setLines] = useState<QuoteLine[]>([
        { description: "Caño de cobre", quantity: 2, unit_price: 50.25, item_id: null },
        { description: "Aislación", quantity: 1, unit_price: 10, item_id: null },
      ]);
      return <QuoteEditorDialog customers={[]} form={{customer_id:"",customer_name:"",notes:""}} lines={lines} open isSaving={false}
        onOpenChange={onOpenChange} onFormChange={vi.fn()} onSubmit={onSubmit}
        onAddLine={() => setLines([...lines, {description:"",quantity:1,unit_price:0,item_id:null}])}
        onRemoveLine={index => setLines(lines.filter((_,i)=>i!==index))}
        onLineChange={(index,field,value) => setLines(lines.map((line,i)=>i===index?{...line,[field]:value}:line))} />;
    }
    render(<Harness />);
    const editor = document.querySelector('[data-table-id="quote-editor-lines"]');
    expect(editor).toHaveAttribute("data-table-pattern", "editor");
    const line = within(screen.getByRole("group",{name:"Línea 1"}));
    expect(line.getByLabelText("Descripción 1")).toHaveValue("Caño de cobre");
    expect(line.getByLabelText("Cantidad 1")).toHaveValue(2);
    expect(line.getByLabelText("Precio unitario 1")).toHaveValue(50.25);
    fireEvent.change(line.getByLabelText("Cantidad 1"),{target:{value:"3"}});
    const total = screen.getByText("Total").parentElement;
    expect(total?.textContent).toContain("160,75");
    expect(screen.getByRole("button",{name:"Crear presupuesto"}).closest('[data-slot="dialog-footer"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Cancelar"}));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Seguir editando"}));
    expect(line.getByLabelText("Cantidad 1")).toHaveValue(3);
    fireEvent.click(screen.getByRole("button",{name:"Crear presupuesto"}));
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
