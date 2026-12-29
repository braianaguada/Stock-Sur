import { render,screen,within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach,describe,expect,it,vi } from "vitest";
import { CustomerWorkspaceDetail } from "./CustomerWorkspaceDetail";

const fixture=vi.hoisted(()=>({uncertain:true}));
vi.mock("@tanstack/react-query",()=>({
  useQuery:({queryKey}:{queryKey:unknown[]})=>queryKey.includes("workspace-detail")?
    {data:{id:"customer-1",name:"Cliente Norte",account_due_days:30},isError:false,isLoading:false}:
    {data:{rows:[],total:0},isError:false,isLoading:false},
}));
vi.mock("@/features/customer-account/hooks/useCustomerAccountStatement",()=>({
  useCustomerAccountStatement:()=>({
    data:{summary:{balance:1000,overdueDebt:0,notDueDebt:0,estimatedDebt:0,periodPayments:0,movementsCount:2,unallocatedAdjustments:fixture.uncertain?200:0,uncertainDebt:fixture.uncertain?1200:0},rows:[]},
    isLoading:false,isError:false,
  })
}));
describe("Customer workspace reconciliation",()=>{
  beforeEach(()=>{fixture.uncertain=true;});
  function mount(){
    return render(<MemoryRouter><CustomerWorkspaceDetail companyId="company-1" customerId="customer-1" canEdit={false} canViewDocuments={false} canViewCash={false} onBack={vi.fn()} onEdit={vi.fn()}/></MemoryRouter>);
  }
  it("retains raw balance and does not show unverified overdue debt as zero",()=>{
    mount();
    expect(within(screen.getByText("Saldo de cuenta").closest("div")!).getByText(/1\.000/)).toBeInTheDocument();
    expect(within(screen.getByText("Vencido por verificar").closest("div")!).getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("Vencido confirmado")).not.toBeInTheDocument();
    expect(screen.getByText(/Ajustes por conciliar:.*200/)).toBeInTheDocument();
    expect(screen.getByRole("link",{name:"Revisar ajustes"})).toHaveAttribute("href","/customer-account?customerId=customer-1&status=adjustment");
  });
  it("keeps ordinary confirmed figures when no reconciliation is pending",()=>{
    fixture.uncertain=false;mount();
    expect(screen.getByText("Vencido confirmado")).toBeInTheDocument();
    expect(screen.queryByText(/Ajustes por conciliar:/)).not.toBeInTheDocument();
  });
});
