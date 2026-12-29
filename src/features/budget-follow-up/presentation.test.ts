import {describe,expect,it} from "vitest";
import {agendaPageCsv,followUpDraft,followUpMessage} from "./presentation";
import type {AgendaBudget} from "./types";
const row:AgendaBudget={id:"doc",status:"ENVIADO",point_of_sale:7,document_number:12,issue_date:"2026-12-29",valid_until:null,customer_id:"c",customer_name:"=1+1",customer_kind:"GENERAL",total:100,price_list_id:null,price_list_activity_after_quote:null,followUp:null,trackingState:"UNSCHEDULED"};
describe("agenda presentation",()=>{
 it("uses saved quote number, no price promise or sending side effect",()=>{
   expect(followUpMessage(row)).toContain("0007-00000012");
   expect(followUpMessage(row)).not.toContain("100");
   expect(followUpDraft(row)).toEqual({priority:"NORMAL",nextContactOn:"",notes:""});
 });
 it("exports explicitly passed rows and guards formula injection",()=>{
   const csv=agendaPageCsv([row]);
   expect(csv).toContain("0007-00000012");
   expect(csv).toContain("\"'=1+1\"");
   expect(csv.split("\r\n")).toHaveLength(2);
 });
});
