import { render, screen, fireEvent } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { CategoryCharacteristicsEditor } from "./CategoryCharacteristicsEditor";
import { createItemForm, type ItemFormState } from "../form";

function Harness({initial}:{initial:ItemFormState}) {
 const [form,setForm]=useState(initial);
 return <CategoryCharacteristicsEditor form={form} onChange={setForm}/>;
}
describe("structured characteristics editor",()=>{
 it("adds category fields, stores unit and exact fraction separately, lets user choose commercial visibility",()=>{
  render(<Harness initial={{...createItemForm(),name:"Manguera cristal",category:"Mangueras"}}/>);
  fireEvent.click(screen.getByRole("button",{name:"Diámetro"}));
  fireEvent.change(screen.getByLabelText("Valor"),{target:{value:"3/8"}});
  fireEvent.change(screen.getByLabelText("Unidad (opcional)"),{target:{value:"pulg"}});
  expect(screen.getByLabelText("Vista previa en comprobantes")).not.toHaveTextContent("3/8");
  fireEvent.click(screen.getByRole("checkbox",{name:"Incluir en comprobantes"}));
  expect(screen.getByLabelText("Vista previa en comprobantes")).toHaveTextContent("3/8 pulg");
  expect(screen.queryByLabelText(/barritas/i)).not.toBeInTheDocument();
 });
 it("retains the raw legacy value until conversion is explicitly prepared and reviewed",()=>{
  render(<Harness initial={{...createItemForm(),name:"Producto",attributes:"PARA SOLDAR | CON CHICOTE",characteristics_v2:null,legacy_characteristics_confirmed:false}}/>);
  expect(screen.getByLabelText("Vista previa en comprobantes")).toHaveTextContent("PARA SOLDAR");
  fireEvent.click(screen.getByRole("button",{name:"Preparar editor estructurado"}));
  expect(screen.getByText("PARA SOLDAR | CON CHICOTE",{exact:true})).toBeInTheDocument();
  expect(screen.getByRole("checkbox",{name:/Confirmo que las características nuevas/})).not.toBeChecked();
  fireEvent.click(screen.getByRole("button",{name:"Conservar solo formato anterior"}));
  expect(screen.getByLabelText("Vista previa en comprobantes")).toHaveTextContent("PARA SOLDAR");
 });
});
