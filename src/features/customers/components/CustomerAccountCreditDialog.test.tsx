import { webcrypto } from "node:crypto";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { CustomerAccountCreditDialog } from "./CustomerAccountCreditDialog";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
describe("manual credit dialogue actions", () => {
  it("guards draft dismissal, blocks duplicate pending writes, preserves amount on failure and closes only on successful retry", async () => {
    vi.stubGlobal("crypto",webcrypto);
    let complete: (value: {error:unknown})=>void = () => {};
    rpc.mockImplementationOnce(() => new Promise(resolve => { complete=resolve; })).mockResolvedValueOnce({error:null});
    const onToast=vi.fn(), onSuccess=vi.fn();
    function Fixture() {const [open,setOpen]=useState(true);return <CustomerAccountCreditDialog open={open} onOpenChange={setOpen} companyId="fixture-co" customerId="fixture-customer" customerName="Cliente ficticio" onToast={onToast} onSuccess={onSuccess}/>;}
    render(<Fixture/>);
    fireEvent.change(screen.getByLabelText("Importe (ARS)"),{target:{value:"125.50"}});
    fireEvent.click(screen.getByRole("button",{name:"Cancelar"}));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Seguir editando"}));
    expect(screen.getByLabelText("Importe (ARS)")).toHaveValue(125.5);
    fireEvent.click(screen.getByRole("button",{name:"Registrar cobro"}));
    expect(screen.getByRole("button",{name:"Registrando…"})).toBeDisabled();
    await waitFor(()=>expect(rpc).toHaveBeenCalledTimes(1));
    complete({error:new Error("Fixture de red")});
    await waitFor(()=>expect(screen.getByRole("button",{name:"Registrar cobro"})).toBeEnabled());
    expect(screen.getByLabelText("Importe (ARS)")).toHaveValue(125.5);
    fireEvent.click(screen.getByRole("button",{name:"Registrar cobro"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[0][0]).toBe("register_customer_account_credit_once");
    expect(rpc.mock.calls[0][1].p_request_id).toBe(rpc.mock.calls[1][1].p_request_id);
    expect(onSuccess).toHaveBeenCalledOnce();
  });
});
