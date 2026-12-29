import { render, screen, within } from "@testing-library/react";
import { DEFAULT_COMPANY_SETTINGS } from "@/contexts/company-brand-context";
import { ServiceDocumentPreviewDialog } from "./ServiceDocumentPreviewDialog";
import type { ServiceDocument, ServiceDocumentLine } from "../types";

const document: ServiceDocument={
  id:"d",company_id:"co",customer_id:null,type:"REMITO",status:"DRAFT",number:1,reference:null,
  issue_date:"2026-12-28",valid_until:null,delivery_time:null,payment_terms:null,delivery_location:null,
  intro_text:null,closing_text:null,subtotal:150.75,total:150.75,currency:"ARS",
  exchange_rate_source:null,exchange_rate:null,exchange_rate_date:null,exchange_rate_fetched_at:null,exchange_rate_snapshot_label:null,
  show_exchange_rate_note:false,pricing_mode:"DETAILED",global_total:null,hide_line_prices:false,created_at:"2026-12-28T13:00:00Z",created_by:null,
};
const lines: ServiceDocumentLine[]=[
  {id:"title",description:"Materiales",quantity:null,unit:null,unit_price:null,line_total:0,sort_order:1,line_type:"TITLE",is_bold:true,is_underlined:true},
  {id:"item",description:"Caño",quantity:1.5,unit:"m",unit_price:100.5,line_total:150.75,sort_order:2,line_type:"ITEM"},
];
const base={open:true,onClose:vi.fn(),previewLines:lines,selectedEvents:[],eventUserNamesById:new Map<string,string>(),settings:DEFAULT_COMPANY_SETTINGS,onOpenPrint:vi.fn()};
describe("ServiceDocumentPreviewDialog digital table",()=>{
  it("uses the common preview pattern and preserves headings, quantities, unit and amounts",()=>{
    render(<ServiceDocumentPreviewDialog {...base} previewDocument={document}/>);
    const table=screen.getByRole("table");
    expect(table).toHaveAttribute("data-table-id","service-preview-lines");
    expect(table).toHaveAttribute("data-table-pattern","preview");
    expect(within(table).getAllByRole("columnheader")).toHaveLength(6);
    expect(within(table).getByText("Materiales")).toHaveClass("font-bold","underline");
    expect(within(table).getByText("Materiales")).toHaveAttribute("colspan","5");
    expect(within(table).getByText("1.5")).toHaveAttribute("data-label","Cantidad");
    expect(within(table).getByText("m")).toHaveAttribute("data-label","Unidad");
    expect(within(table).getByText(/100,50/)).toBeVisible();
    expect(within(table).getByText(/150,75/)).toBeVisible();
  });
  it("keeps global-price lines unpriced and leaves the quotation A4 iframe path alone",()=>{
    const {rerender}=render(<ServiceDocumentPreviewDialog {...base} previewDocument={{...document,pricing_mode:"GLOBAL_TOTAL",global_total:150.75}}/>);
    const table=screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader")).toHaveLength(4);
    expect(within(table).queryByText(/100,50/)).not.toBeInTheDocument();
    expect(within(table).getByText("Materiales")).toHaveAttribute("colspan","3");
    rerender(<ServiceDocumentPreviewDialog {...base} previewDocument={{...document,type:"QUOTE"}}/>);
    expect(screen.getByTitle("Presupuesto de servicio para el cliente")).toBeInTheDocument();
  });
});
