import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import type { OccasionalOperation } from "@/features/customers/occasional/operations";
import OccasionalCustomerPage from "./OccasionalCustomer";

const operations: OccasionalOperation[] = [
  {id:"fixture-op",date:"2026-12-20",remito:{id:"fixture-remito",doc_type:"REMITO",customer_id:null,customer_name:"Consumidor final",point_of_sale:1,document_number:8,issue_date:"2026-12-20",created_at:"2026-12-20",status:"EMITIDO",total:500,origin_document_id:null,source_document_number_snapshot:null,technician_id:null,external_invoice_number:null,external_invoice_status:null},
  sale:{id:"fixture-sale",sold_at:"2026-12-20T12:00:00Z",business_date:"2026-12-20",amount_total:500,payment_method:"EFECTIVO",receipt_kind:"REMITO",status:"REGISTRADA",document_id:"fixture-remito",closure_id:null,receipt_reference:null,customer_name_snapshot:null,notes:null},
  invoiceB:null,creditNoteB:null,fiscalStatus:"PENDING_INVOICE_B",closureStatus:"PENDING_CLOSURE",amount:500},
];
vi.mock("@/components/AppLayout",()=>({AppLayout:({children}:{children:ReactNode})=><>{children}</>}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({roles:["admin"],currentCompany:{id:"fixture-company"},companyRoleCodes:["admin"],companyPermissionCodes:[],user:{id:"fixture-user"}})}));
vi.mock("@/hooks/use-toast",()=>({useToast:()=>({toast:vi.fn()})}));
vi.mock("@/features/billing/hooks/useBillingData",()=>({useBillingSettings:()=>({billingEnabled:false,data:null})}));
vi.mock("@/features/billing/hooks/useBillingActions",()=>({useBillingActions:()=>({createBillingDraftMutation:{mutate:vi.fn(),isPending:false}})}));
vi.mock("@/features/customers/occasional/useOccasionalCustomerOperations",()=>({useOccasionalCustomerOperations:()=>({operations,isLoading:false})}));
function CurrentPath(){const location=useLocation();return <output data-testid="location">{location.pathname+location.search}</output>}
function Fixture(){return <MemoryRouter initialEntries={["/customers/occasional"]}><OccasionalCustomerPage/><CurrentPath/></MemoryRouter>}
describe("occasional row actions",()=>{
  it("opens the specific historical day in read-only cash consultation",()=>{
    render(<Fixture/>);
    fireEvent.click(screen.getByRole("button",{name:"Ver caja de la operación"}));
    expect(screen.getByTestId("location")).toHaveTextContent("/cash?date=2026-12-20&view=1");
  });
  it("opens the precise document rather than an unfiltered list",()=>{
    render(<Fixture/>);
    fireEvent.click(screen.getByRole("button",{name:"Ver remito"}));
    expect(screen.getByTestId("location")).toHaveTextContent("/documents?document_id=fixture-remito");
  });
  it("disables cash action if the operation has no associated sale",()=>{
    const existing=operations[0];operations[0]={...existing,sale:null,closureStatus:"WITHOUT_CASH_SALE"};
    try{render(<Fixture/>);expect(screen.getByRole("button",{name:"Sin venta de caja asociada"})).toBeDisabled()}finally{operations[0]=existing}
  });
});
