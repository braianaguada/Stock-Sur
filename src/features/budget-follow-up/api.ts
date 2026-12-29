import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { AgendaFilter, AgendaPage, BudgetFollowUp, FollowUpRequest } from "./types";

const followUpSchema = z.object({
  id: z.string(), company_id: z.string(), document_id: z.string(),
  priority: z.enum(["HIGH", "NORMAL", "LOW"]), next_contact_on: z.string().nullable(),
  last_contacted_at: z.string().nullable(), contact_count: z.number().int().nonnegative(),
  notes: z.string().nullable(), created_by: z.string(), updated_by: z.string(),
  created_at: z.string(), updated_at: z.string(),
});
const budgetSchema = z.object({
  id: z.string(), status: z.enum(["BORRADOR", "ENVIADO", "APROBADO", "RECHAZADO", "EMITIDO", "ANULADO"]),
  point_of_sale: z.number(), document_number: z.number().nullable(),
  issue_date: z.string(), valid_until: z.string().nullable(), customer_id: z.string().nullable(),
  customer_name: z.string().nullable(), customer_kind: z.string(), total: z.number().finite(),
  price_list_id: z.string().nullable(), price_list_activity_after_quote: z.boolean().nullable(),
  followUp: followUpSchema.nullable(),
  trackingState: z.enum(["OVERDUE", "DUE_TODAY", "EXPIRED", "UPCOMING", "UNSCHEDULED", "DRAFT", "RESOLVED"]),
});
const count = z.number().int().nonnegative();
const pageSchema = z.object({
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), total: count, page: z.number().int().positive(),
  can_edit: z.boolean(), selected: budgetSchema.nullable(), rows: z.array(budgetSchema),
  summary: z.object({ overdue: count, due_today: count, expired: count, upcoming: count,
    unscheduled: count, pending_amount: z.number().finite() }),
});

export async function loadAgenda(p: {
  companyId: string; search: string; state: AgendaFilter; from: string; to: string;
  page: number; pageSize: number; selectedId: string | null;
}, signal?: AbortSignal): Promise<AgendaPage> {
  const request = supabase.rpc("list_budget_follow_up_agenda", {
    p_company_id: p.companyId, p_search: p.search.trim(), p_state: p.state,
    p_date_from: p.from || null, p_date_to: p.to || null, p_page: p.page,
    p_page_size: p.pageSize, p_selected_id: p.selectedId,
  });
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) throw error;
  return pageSchema.parse(data) as AgendaPage;
}

export async function saveAgendaFollowUp(p: FollowUpRequest) {
  const { data, error } = await supabase.rpc("save_budget_follow_up", {
    p_company_id: p.companyId, p_document_id: p.documentId, p_request_id: p.requestId,
    p_expected_updated_at: p.expectedUpdatedAt, p_priority: p.priority,
    p_next_contact_on: p.nextContactOn || null, p_notes: p.notes.trim() || null,
    p_record_contact: p.recordContact,
  });
  if (error) throw error;
  return z.object({ followUp: followUpSchema, replayed: z.boolean() }).parse(data) as {followUp: BudgetFollowUp; replayed: boolean};
}

export async function checkAgendaOperation(companyId: string, documentId: string, requestId: string) {
  const { data, error } = await supabase.rpc("budget_follow_up_request_applied", {
    p_company_id: companyId, p_document_id: documentId, p_request_id: requestId,
  });
  if (error) throw error;
  return z.boolean().parse(data);
}
