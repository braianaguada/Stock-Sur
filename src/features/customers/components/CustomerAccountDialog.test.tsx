import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { CustomerAccountDialog } from "./CustomerAccountDialog";
import type { Customer } from "../types";

const refetch=vi.hoisted(()=>vi.fn());
vi.mock("../hooks/useCustomerAccountData",()=>({useCustomerAccountData:()=>({
  summary:{balance:80.25,movements_count:2,last_movement_at:null},
  entries:[
    {id:"a",business_date:"2026-12-20",entry_type:"DEBIT",origin_type:"DOCUMENT",description:"Remito demo",amount:100.25},
    {id:"b",business_date:"2026-12-21",entry_type:"CREDIT",origin_type:"MANUAL",description:"Cobro demo",amount:20},
  ],isLoading:false,error:null,refetch,
})}));
vi.mock("./CustomerAccountCreditDialog",()=>({CustomerAccountCreditDialog:()=>null}));
const customer: Customer={id:"c",company_id:"co",name:"Cliente demo",cuit:null,email:null,phone:null,is_occasional:false,account_due_days:30};

describe("CustomerAccountDialog ledger",()=>{
  it("shows all movement columns and unchanged amounts with human-readable types",()=>{
    render(<MemoryRouter><CustomerAccountDialog open companyId="co" customer={customer} onOpenChange={vi.fn()} onToast={vi.fn()}/></MemoryRouter>);
    const ledger=screen.getByRole("table");
    expect(ledger).toHaveAttribute("data-table-id","customer-account-detail");
    expect(ledger).toHaveAttribute("data-table-pattern","ledger");
    expect(within(ledger).getAllByRole("columnheader")).toHaveLength(5);
    expect(within(ledger).getByText("Débito")).toBeVisible();
    expect(within(ledger).getByText("Documento")).toBeVisible();
    expect(within(ledger).getByText("Crédito")).toBeVisible();
    expect(within(ledger).getByText("Manual")).toBeVisible();
    expect(within(ledger).getByText(/100,25/)).toBeVisible();
    expect(within(ledger).getByText(/20,00/)).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Refrescar"}));
    expect(refetch).toHaveBeenCalledOnce();
  });
});
