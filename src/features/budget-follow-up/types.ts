import type { DocStatus } from "@/features/documents/types";

export type BudgetPriority = "LOW" | "NORMAL" | "HIGH";
export type BudgetTrackingState = "OVERDUE" | "DUE_TODAY" | "EXPIRED" | "UPCOMING" | "UNSCHEDULED" | "DRAFT" | "RESOLVED";

export interface BudgetFollowUp {
  id: string;
  company_id: string;
  document_id: string;
  priority: BudgetPriority;
  next_contact_on: string | null;
  last_contacted_at: string | null;
  contact_count: number;
  notes: string | null;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface BudgetDocument {
  id: string;
  status: DocStatus;
  point_of_sale: number;
  document_number: number | null;
  issue_date: string;
  valid_until: string | null;
  customer_name: string | null;
  total: number;
}

export interface TrackedBudget extends BudgetDocument {
  followUp: BudgetFollowUp | null;
  trackingState: BudgetTrackingState;
}

export interface AgendaBudget extends TrackedBudget {
  customer_id: string | null;
  customer_kind: string;
  price_list_id: string | null;
  price_list_activity_after_quote: boolean | null;
}

export type AgendaFilter = BudgetTrackingState | "ALL" | "PENDING" | "DUE";

export interface AgendaSummary {
  overdue: number;
  due_today: number;
  expired: number;
  upcoming: number;
  unscheduled: number;
  pending_amount: number;
}

export interface AgendaPage {
  today: string;
  total: number;
  page: number;
  can_edit: boolean;
  summary: AgendaSummary;
  selected: AgendaBudget | null;
  rows: AgendaBudget[];
}

export interface FollowUpDraft {
  priority: BudgetPriority;
  nextContactOn: string;
  notes: string;
}

export interface FollowUpRequest extends FollowUpDraft {
  companyId: string;
  documentId: string;
  requestId: string;
  expectedUpdatedAt: string | null;
  recordContact: boolean;
}
