import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { InitialOperationsFields } from "./InitialOperationsFields";
import { createItemForm } from "../form";

const { from } = vi.hoisted(()=>({from:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from}}));
describe("InitialOperationsFields",()=>{
  it("shows stock and price fields together, with formula and explicit override",async()=>{
    from.mockReturnValue({select:()=>({eq:()=>({order:()=>Promise.resolve({data:[{id:"list",name:"Consumidor Final",flete_pct:10,utilidad_pct:55,impuesto_pct:21}],error:null})})})});
    function Harness(){
      const [form,setForm]=useState({...createItemForm(),unit:"m"});
      return <InitialOperationsFields companyId="company" form={form} onChange={setForm} canPrice rounding={{enabled:false,increment:100}}/>;
    }
    render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><Harness/></QueryClientProvider>);
    expect(screen.getByLabelText("Stock inicial (m)")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Costo base inicial (ARS por m)"),{target:{value:"10000"}});
    const override=await screen.findByLabelText("Precio particular (opcional)");
    expect(screen.getAllByText(/20.630,50/).length).toBeGreaterThan(0);
    fireEvent.change(override,{target:{value:"19900"}});
    expect(screen.getByText(/Precio efectivo:.*19.900,00/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Stock inicial (m)"),{target:{value:"500"}});
    const actual=screen.getByLabelText("Costo real unitario del lote (ARS por m)");
    expect(actual).toHaveValue(null);
    expect(screen.getByRole("checkbox",{name:/Confir.*sin costo confirmado/})).not.toBeChecked();
    fireEvent.click(screen.getByRole("button",{name:"Copiar costo base al lote"}));
    expect(actual).toHaveValue(10000);
    fireEvent.change(screen.getByLabelText("Costo base inicial (ARS por m)"),{target:{value:"12000"}});
    expect(actual).toHaveValue(10000);
    fireEvent.change(actual,{target:{value:"0"}});
    expect(actual).toHaveValue(0);
    expect(screen.queryByRole("checkbox",{name:/Confir.*sin costo confirmado/})).not.toBeInTheDocument();
  });
});
