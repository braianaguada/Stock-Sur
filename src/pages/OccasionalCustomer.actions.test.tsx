import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { buildOccasionalOperations, type OccasionalRemito, type OccasionalSale } from "@/features/customers/occasional/operations";
import OccasionalCustomerPage from "./OccasionalCustomer";

const operationsFixture: OccasionalRemito = {
  id: "fixture-remito", doc_type: "REMITO", customer_id: null, customer_kind: "GENERAL",
  internal_remito_type: null, customer_name: "Consumidor final", point_of_sale: 1, document_number: 8,
  issue_date: "2026-12-20", created_at: "2026-12-20", status: "EMITIDO", total: 500,
  origin_document_id: null, source_document_number_snapshot: null, technician_id: null,
  external_invoice_number: null, external_invoice_status: null,
};
const saleFixture: OccasionalSale = {
  id: "fixture-sale", sold_at: "2026-12-20T12:00:00Z", business_date: "2026-12-20",
  amount_total: 500, payment_method: "EFECTIVO", receipt_kind: "REMITO", status: "REGISTRADA",
  document_id: "fixture-remito", customer_id: null, closure_id: null, receipt_reference: null,
  customer_name_snapshot: null, notes: null,
};
const operations = buildOccasionalOperations({remitos:[operationsFixture], sales:[saleFixture], billingDocuments:[]});
const mocks = vi.hoisted(() => ({ query: vi.fn(), refetch: vi.fn(), auth: vi.fn() }));
vi.mock("@/components/AppLayout",()=>({AppLayout:({children}:{children:ReactNode})=><>{children}</>}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>mocks.auth()}));
vi.mock("@/hooks/use-toast",()=>({useToast:()=>({toast:vi.fn()})}));
vi.mock("@/features/billing/hooks/useBillingData",()=>({useBillingSettings:()=>({billingEnabled:false,data:null})}));
vi.mock("@/features/billing/hooks/useBillingActions",()=>({useBillingActions:()=>({createBillingDraftMutation:{mutate:vi.fn(),isPending:false}})}));
vi.mock("@/features/customers/occasional/useOccasionalCustomerOperations",()=>({
  useOccasionalCustomerOperations:(...args:unknown[])=>mocks.query(...args),
  validOccasionalRange:(from:string,to:string)=>Boolean(from&&to&&from<=to),
}));
function CurrentPath(){const location=useLocation();return <output data-testid="location">{location.pathname+location.search}</output>}
function Fixture(){return <MemoryRouter initialEntries={["/customers/occasional"]}><OccasionalCustomerPage/><CurrentPath/></MemoryRouter>}

beforeEach(()=>{
  mocks.auth.mockReturnValue({roles:["admin"],currentCompany:{id:"fixture-company"},companyRoleCodes:["admin"],companyPermissionCodes:[],user:{id:"fixture-user"}});
  mocks.query.mockReturnValue({operations,isLoading:false,isError:false,refetch:mocks.refetch});
  mocks.refetch.mockClear();
});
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
    mocks.query.mockReturnValue({operations:[{...operations[0],sale:null,closureStatus:"WITHOUT_CASH_SALE"}],isLoading:false,isError:false});
    render(<Fixture/>);
    expect(screen.getByRole("button",{name:"Sin venta de caja asociada"})).toBeDisabled();
  });
  it("hides stale or zero figures after a 403; allows retry and restores complete results",()=>{
    mocks.query.mockReturnValue({operations,isLoading:false,isError:true,error:{message:"HTTP 403"},refetch:mocks.refetch});
    const view=render(<Fixture/>);
    expect(screen.getByText(/No se pudieron verificar las operaciones.*HTTP 403/)).toBeInTheDocument();
    expect(screen.queryByText("Neto documental")).not.toBeInTheDocument();
    expect(screen.queryByText(/Sin operaciones comerciales/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Reintentar"}));
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
    mocks.query.mockReturnValue({operations,isLoading:false,isError:false,refetch:mocks.refetch});
    view.rerender(<Fixture/>);
    expect(screen.getByText("Neto documental")).toBeInTheDocument();
  });
  it("shows no false zeros when access to Caja or Fiscal is unavailable",()=>{
    mocks.auth.mockReturnValue({roles:["user"], currentCompany:{id:"fixture-company"}, companyPermissionCodes:["documents.view"], user:{id:"fixture-user"}});
    mocks.query.mockReturnValue({operations:buildOccasionalOperations({remitos:[operationsFixture],sales:[],billingDocuments:[],cashAvailable:false,fiscalAvailable:false}),isLoading:false,isError:false});
    render(<Fixture/>);
    expect(screen.getByText("Neto documental")).toBeInTheDocument();
    expect(screen.getByText(/No tenés acceso a Caja/)).toBeInTheDocument();
    expect(screen.getByText(/No se puede verificar la información fiscal/)).toBeInTheDocument();
    expect(screen.queryByText("Facturas B autorizadas")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox",{name:"Estado fiscal"})).not.toBeInTheDocument();
  });
  it("shows a readable return label and unbroken date in mobile layout",()=>{
    const prior = window.matchMedia;
    const mockedMatchMedia = vi.fn().mockImplementation((media:string)=>({
      matches:media==="(max-width: 767px)",media,addEventListener:vi.fn(),removeEventListener:vi.fn(),
      addListener:vi.fn(),removeListener:vi.fn(),dispatchEvent:vi.fn(),onchange:null,
    }));
    window.matchMedia=mockedMatchMedia;
    const returned: OccasionalRemito={...operationsFixture,id:"ret",doc_type:"REMITO_DEVOLUCION",document_number:9,origin_document_id:operationsFixture.id,total:100};
    mocks.query.mockReturnValue({operations:buildOccasionalOperations({remitos:[returned],origins:[operationsFixture],sales:[],billingDocuments:[]}),isLoading:false,isError:false});
    try {
      const {container}=render(<Fixture/>);
      const cards=container.querySelector('[data-table-layout="cards"]')!;
      expect(cards).not.toBeNull();
      expect(within(cards as HTMLElement).getByText("Devolución de remito")).toBeInTheDocument();
      expect(within(cards as HTMLElement).getByText("20/12/2026")).toHaveClass("whitespace-nowrap");
      expect(within(cards as HTMLElement).queryByText("REMITO_DEVOLUCION")).not.toBeInTheDocument();
      fireEvent.click(within(cards as HTMLElement).getByRole("button",{name:"Ver devolución"}));
      expect(screen.getByTestId("location")).toHaveTextContent("/documents?document_id=ret");
    } finally { window.matchMedia=prior; }
  });
  it("paginates rows while keeping totals scoped to the full filtered dataset",()=>{
    const rows=Array.from({length:26},(_,i)=>({...operationsFixture,id:`doc-${i}`,document_number:i+1}));
    mocks.query.mockReturnValue({operations:buildOccasionalOperations({remitos:rows,sales:[],billingDocuments:[]}),isLoading:false,isError:false});
    render(<Fixture/>);
    expect(screen.getByText("26 de 26 operaciones del período. Los totales corresponden a los filtros activos, no sólo a la página.")).toBeInTheDocument();
    expect(screen.getAllByRole("button",{name:"Ver remito"})).toHaveLength(25);
    fireEvent.click(screen.getByRole("button",{name:"Página siguiente"}));
    expect(screen.getAllByRole("button",{name:"Ver remito"})).toHaveLength(1);
    expect(screen.getByText(/2 de 2/)).toBeInTheDocument();
    expect(screen.getByText("26 de 26 operaciones del período. Los totales corresponden a los filtros activos, no sólo a la página.")).toBeInTheDocument();
  });
});
