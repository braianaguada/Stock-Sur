import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import type { ComponentProps } from "react";
import { RemitoReturnEditor } from "./RemitoReturnEditor";
import type { ReturnContext } from "../lib/remito-workflow";

const mocked = vi.hoisted(() => ({ query: vi.fn(), save: vi.fn(), refetch: vi.fn() }));
vi.mock("../hooks/useRemitoWorkflow", () => ({
  useRemitoReturnContext: (...args: unknown[]) => mocked.query(...args),
  saveRemitoReturn: (...args: unknown[]) => mocked.save(...args),
}));
const originId="11111111-1111-4111-8111-111111111111", returnId="22222222-2222-4222-8222-222222222222", requestId="33333333-3333-4333-8333-333333333333";
const capability = { version:1 as const,can_create:true,can_edit:true,can_issue:true,can_annul:true,can_refund:true };
const sampleContext: ReturnContext = {
  origin:{id:originId,documentNumber:601,pointOfSale:7,issueDate:"2026-12-27",customerId:"customer",customerName:"Cliente demo",customerKind:"GENERAL",technicianId:null,technicianName:null,total:768350},
  rows:[
    {originLineId:"line-cobre",itemId:"cobre",sku:"10002",description:"Caño",unit:"m",unitPrice:12100,lineTotal:151250,taxPct:21,originalQty:12.5,returnedQty:2.5,availableQty:10,selectedQty:0,availableAmount:121000,blockedReason:null},
    {originLineId:"line-comp",itemId:"comp",sku:"10001",description:"Compresor",unit:"un",unitPrice:242000,lineTotal:484000,taxPct:21,originalQty:2,returnedQty:0,availableQty:2,selectedQty:0,availableAmount:484000,blockedReason:null}
  ],
  returns:[],capabilities:{create:true,edit:true,issue:true,annul:true,cash:true,cc:true},
  financial:{kind:"ACCOUNT_CREDIT", creditAvailable:605000, refundAvailable:0},returnDraft:null,
};
function setup(overrides: Partial<ComponentProps<typeof RemitoReturnEditor>> = {}) {
  const props: ComponentProps<typeof RemitoReturnEditor>={companyId:"company",scope:"user",originId,returnId:null,requestId,capability,isCurrentScope:()=>true,onClose:vi.fn(),onSaved:vi.fn(),...overrides};
  render(<RemitoReturnEditor {...props}/>);
  return props;
}
describe("remito return selector",()=>{
  beforeEach(()=>{vi.clearAllMocks();mocked.query.mockReturnValue({data:sampleContext,isLoading:false,isFetching:false,error:null,refetch:mocked.refetch});mocked.save.mockResolvedValue({documentId:returnId,status:"EMITIDO",total:42350});});
  it("opens read-only at zero and never saves before confirmed selection",async()=>{
    const props=setup();
    expect(screen.getByLabelText("Devolver Caño")).toHaveValue("0");
    expect(screen.getByRole("button",{name:"Guardar borrador"})).toBeDisabled();
    expect(mocked.save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Devolver Caño"),{target:{value:"3,5"}});
    fireEvent.click(screen.getByRole("button",{name:"Revisar devolución"}));
    expect(screen.getByRole("alertdialog")).toBeVisible();
    expect(mocked.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Emitir devolución"}));
    await waitFor(()=>expect(props.onSaved).toHaveBeenCalledOnce());
    expect(mocked.save).toHaveBeenCalledWith(expect.objectContaining({originId,returnId:null,requestId,issue:true,quantities:[{origin_line_id:"line-cobre",quantity:3.5}]}));
  });
  it("selects only remaining quantities, and blocks excess or fractional unit",()=>{
    setup();fireEvent.click(screen.getByRole("button",{name:"Seleccionar todo disponible"}));
    expect(screen.getByLabelText("Devolver Caño")).toHaveValue("10");
    expect(screen.getByLabelText("Devolver Compresor")).toHaveValue("2");
    fireEvent.change(screen.getByLabelText("Devolver Compresor"),{target:{value:"1.5"}});
    expect(screen.getByText("La unidad requiere una cantidad entera.")).toBeVisible();
    expect(screen.getByRole("button",{name:"Revisar devolución"})).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Devolver Caño"),{target:{value:"11"}});
    expect(screen.getByText("Máximo disponible: 10 m.")).toBeVisible();
    expect(mocked.save).not.toHaveBeenCalled();
  });
  it("reloads a saved draft selection and sends expected version when saving",async()=>{
    mocked.query.mockReturnValue({data:{...sampleContext,rows:sampleContext.rows.map((r,i)=>({...r,selectedQty:i===0?3.5:0})),returnDraft:{id:returnId,status:"BORRADOR",updatedAt:"2026-12-29T12:00:00Z",notes:"Guardado"}},isLoading:false,isFetching:false,error:null,refetch:mocked.refetch});
    mocked.save.mockResolvedValue({documentId:returnId,status:"BORRADOR",total:42350});
    const props=setup({returnId});
    expect(screen.getByLabelText("Devolver Caño")).toHaveValue("3.5");
    expect(screen.getByLabelText("Motivo / observaciones")).toHaveValue("Guardado");
    fireEvent.click(screen.getByRole("button",{name:"Guardar borrador"}));
    await waitFor(()=>expect(props.onSaved).toHaveBeenCalledOnce());
    expect(mocked.save).toHaveBeenCalledWith(expect.objectContaining({returnId,issue:false,expectedUpdatedAt:"2026-12-29T12:00:00Z"}));
  });
  it("leaves selection on stale availability error and asks refetch",async()=>{
    mocked.save.mockRejectedValue({code:"P0001",message:"Cantidad cambió"});
    setup();fireEvent.change(screen.getByLabelText("Devolver Caño"),{target:{value:"3.5"}});
    fireEvent.click(screen.getByRole("button",{name:"Revisar devolución"}));fireEvent.click(screen.getByRole("button",{name:"Emitir devolución"}));
    await waitFor(()=>expect(mocked.refetch).toHaveBeenCalled());
    expect(screen.getByLabelText("Devolver Caño")).toHaveValue("3.5");
    expect(screen.getByText("Cantidad cambió")).toBeVisible();
  });
  it("retries the exact same idempotent request after unknown transport result",async()=>{
    mocked.save.mockRejectedValueOnce(new Error("transport")).mockResolvedValueOnce({documentId:returnId,status:"BORRADOR",total:42350});
    const props=setup();fireEvent.change(screen.getByLabelText("Devolver Caño"),{target:{value:"3.5"}});
    fireEvent.click(screen.getByRole("button",{name:"Guardar borrador"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Reintentar mismo intento"})).toBeEnabled());
    expect(screen.getByLabelText("Devolver Caño")).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"Reintentar mismo intento"}));
    await waitFor(()=>expect(props.onSaved).toHaveBeenCalledOnce());
    expect(mocked.save.mock.calls[0][0]).toEqual(mocked.save.mock.calls[1][0]);
  });
  it("never writes or enables a legacy path without secure capability",()=>{
    setup({capability:null});
    expect(screen.getByText("Flujo seguro de devolución no disponible")).toBeVisible();
    expect(screen.queryByRole("button",{name:"Guardar borrador"})).not.toBeInTheDocument();
    expect(mocked.save).not.toHaveBeenCalled();
  });
});
