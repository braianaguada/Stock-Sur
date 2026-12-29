import { render,screen,fireEvent } from "@testing-library/react";
import { CashClosurePreviewDialog } from "./CashClosurePreviewDialog";
import type { CashClosureHistoryRow } from "../types";

const closure = {id:"closure",business_date:"2026-12-28",status:"CERRADO",closed_at:"2026-12-28T20:00:00Z",
 expected_cash_remito_total:1500,expected_cash_facturable_total:500,expected_services_remito_total:300,expected_sales_total:2900,
 expected_cash_to_render:1800,expected_cash_expenses_total:200,expected_account_expenses_total:30,expected_point_sales_total:300,
 expected_transfer_sales_total:300,expected_account_sales_total:0,counted_cash_total:1800,counted_point_total:300,counted_transfer_total:null,
 cash_difference:0,point_difference:0,transfer_difference:null,notes:null} as CashClosureHistoryRow;

it("shows saved point and transfer reconciliation separately and consults without writing",()=>{
 const consult=vi.fn();
 render(<CashClosurePreviewDialog open onOpenChange={vi.fn()} onPrint={vi.fn()} selectedClosurePreview={closure} selectedClosureMovements={[]} onConsultDay={consult}/>);
 expect(screen.getByText("Point conciliado")).toBeInTheDocument();
 expect(screen.getByText("Diferencia Point")).toBeInTheDocument();
 expect(screen.getByText("Transferencias conciliadas")).toBeInTheDocument();
 expect(screen.getAllByText("Sin dato")).toHaveLength(2);
 fireEvent.click(screen.getByRole("button",{name:"Consultar jornada"}));expect(consult).toHaveBeenCalledExactlyOnceWith("2026-12-28");
});
it("does not expose a partial closing snapshot on query failure",()=>{
 const retry=vi.fn();
 render(<CashClosurePreviewDialog open onOpenChange={vi.fn()} onPrint={vi.fn()} selectedClosurePreview={closure} selectedClosureMovements={[]} error={new Error("fixture")} onRetry={retry}/>);
 expect(screen.getByRole("button",{name:"Imprimir resumen"})).toBeDisabled();
 expect(screen.queryByText("Point conciliado")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Reintentar"}));expect(retry).toHaveBeenCalledOnce();
});
