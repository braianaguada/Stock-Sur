import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, it, expect, vi } from "vitest";
import type { ComponentProps } from "react";
import { RemitoReturnStatusPanel } from "./RemitoReturnStatusPanel";
import type { ReturnContext } from "../lib/remito-workflow";
import type { DocRow } from "../types";

const mocks=vi.hoisted(()=>({query:vi.fn(),refund:vi.fn(),cancel:vi.fn(),refresh:vi.fn(),toast:vi.fn()}));
vi.mock("../hooks/useRemitoWorkflow",()=>({useRemitoReturnContext:(...args:unknown[])=>mocks.query(...args),registerReturnRefund:(...args:unknown[])=>mocks.refund(...args),cancelReturnRefund:(...args:unknown[])=>mocks.cancel(...args)}));
vi.mock("@/hooks/use-toast",()=>({useToast:()=>({toast:mocks.toast})}));
const capability={version:1 as const,can_create:true,can_edit:true,can_issue:true,can_annul:true,can_refund:true};
const originId="11111111-1111-4111-8111-111111111111", returnId="22222222-2222-4222-8222-222222222222";
const context:ReturnContext={origin:{id:originId,documentNumber:601,pointOfSale:7,issueDate:"2026-12-27",customerId:"customer",customerName:"Cliente demo",customerKind:"GENERAL",technicianId:null,technicianName:null,total:1210},rows:[{originLineId:"l1",itemId:"i1",sku:"SKU",description:"Caño",unit:"m",unitPrice:121,lineTotal:1210,taxPct:21,originalQty:10,returnedQty:3,availableQty:7,selectedQty:3,availableAmount:847,blockedReason:null}],returns:[{documentId:returnId,number:31,status:"EMITIDO",total:363,issueDate:"2026-12-29"}],capabilities:{create:true,edit:true,issue:true,annul:true,cash:true,cc:true},financial:{kind:"CASH_REFUND",creditAvailable:0,refundAvailable:363,refundRegistered:0,creditRegistered:0,can_refund:true,can_cancel_refund:false,adjustment_id:null},returnDraft:{id:returnId,updatedAt:"now",status:"EMITIDO",notes:null},return_document:{id:returnId,status:"EMITIDO",issue_date:"2026-12-29",total:363}};
const doc = {id:returnId,doc_type:"REMITO_DEVOLUCION",status:"EMITIDO",origin_document_id:originId,customer_kind:"GENERAL",issue_date:"2026-12-29",total:363} as DocRow;
function setup(overrides:Partial<ComponentProps<typeof RemitoReturnStatusPanel>>={}){
  const props={companyId:"company-a",scope:"user-a",document:doc,capability,cashView:true,customerView:true,onOpenDocument:vi.fn(),onNewReturn:vi.fn(),onAnnul:vi.fn(),onRefresh:vi.fn(),isCurrentScope:()=>true,...overrides};
  render(<MemoryRouter><RemitoReturnStatusPanel {...props}/></MemoryRouter>);return props;
}
describe("remito reconciliation panel",()=>{
  beforeEach(()=>{vi.clearAllMocks();mocks.query.mockReturnValue({data:context,isFetching:false,isLoading:false,error:null,refetch:mocks.refresh});mocks.refund.mockResolvedValue({adjustmentId:"adj",amount:363,status:"REGISTERED"});mocks.cancel.mockResolvedValue({cancelled_at:"now"});});
  it("registers an adjustment only after confirming real refund; no cash medium is implied",async()=>{
    const props=setup();
    fireEvent.click(screen.getByRole("button",{name:"Registrar ajuste por reintegro"}));
    expect(screen.getByText(/no registra salida de efectivo físico ni se atribuye/i)).toBeVisible();
    const button=screen.getByRole("button",{name:"Registrar ajuste confirmado"});
    expect(button).toBeDisabled();expect(mocks.refund).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox",{name:/Confirmo que el dinero ya fue efectivamente reintegrado/}));
    fireEvent.click(button);
    await waitFor(()=>expect(props.onRefresh).toHaveBeenCalledOnce());
    expect(mocks.refund).toHaveBeenCalledWith(expect.objectContaining({companyId:"company-a",documentId:returnId,amount:363,date:"2026-12-29"}));
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({title:"Ajuste de Caja registrado"}));
  });
  it("internal return has no refund/credit action and opens origin without writes",()=>{
    mocks.query.mockReturnValue({data:{...context,origin:{...context.origin,customerKind:"INTERNO"},financial:{kind:"INTERNAL",can_refund:true,refundAvailable:363,creditAvailable:0}},isFetching:false,isLoading:false,error:null,refetch:mocks.refresh});
    const p=setup();expect(screen.getByText("Sólo inventario",{exact:true})).toBeVisible();expect(screen.queryByRole("button",{name:"Registrar ajuste por reintegro"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Ver remito origen"}));expect(p.onOpenDocument).toHaveBeenCalledWith(originId);
  });
  it("active adjustment blocks annulling and requires confirmed cancellation reason",async()=>{
    mocks.query.mockReturnValue({data:{...context,financial:{...context.financial,can_refund:false,can_cancel_refund:true,adjustment_id:"a",refundRegistered:363,refundAvailable:0}},isFetching:false,isLoading:false,error:null,refetch:mocks.refresh});
    setup();expect(screen.queryByRole("button",{name:"Revisar anulación"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Revisar cancelación del ajuste"}));
    const action=screen.getByRole("button",{name:"Cancelar registro"});expect(action).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));expect(action).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Motivo de cancelación *"),{target:{value:"Registro duplicado"}});
    fireEvent.click(action);
    await waitFor(()=>expect(mocks.cancel).toHaveBeenCalledWith("a","Registro duplicado"));
  });
  it("requires cash view as well as create capability to offer an adjustment",()=>{
    setup({cashView:false});
    expect(screen.queryByRole("button",{name:"Registrar ajuste por reintegro"})).not.toBeInTheDocument();
    expect(mocks.refund).not.toHaveBeenCalled();
  });
  it("disabled workflow never exposes unsafe actions",()=>{
    setup({capability:null}); expect(screen.getByText(/no se ofrecen acciones de devolución o reintegro/i)).toBeVisible();
    expect(screen.queryByRole("button",{name:"Registrar ajuste por reintegro"})).not.toBeInTheDocument();
  });
});
