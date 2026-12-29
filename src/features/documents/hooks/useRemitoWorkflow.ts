import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRemitoRpc, type RemitoCapability, type ReturnContext, type ReturnQuantity } from "../lib/remito-workflow";

const runRpc = (name: string, args: Record<string, unknown>) => (supabase.rpc as unknown as (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)(name, args);

export function useRemitoWorkflowCapability(companyId: string | null, scope: string) {
  return useQuery({
    queryKey: ["documents", "remito-workflow", companyId, scope],
    enabled: Boolean(companyId),
    retry: false, staleTime: 60_000,
    queryFn: async () => {
      const name = "get_remito_workflow_capability";
      const { data, error } = await runRpc(name, { p_company_id: companyId! });
      if (error) {
        if (isMissingRemitoRpc(error, name)) return null;
        throw error;
      }
      const capability = data as RemitoCapability | null;
      if (capability?.version !== 1 || !["can_create", "can_edit", "can_issue", "can_annul", "can_refund"].every(key => typeof (capability as unknown as Record<string, unknown>)[key] === "boolean")) throw Error("No se pudo verificar la capacidad de remitos.");
      return capability;
    },
  });
}
export function useRemitoReturnContext(companyId: string | null, originId: string | null, returnId: string | null, enabled: boolean, scope: string) {
  return useQuery({
    queryKey: ["documents", "remito-return", companyId, scope, originId, returnId],
    enabled: Boolean(enabled && companyId && originId),
    retry: false, staleTime: 0,
    queryFn: async () => {
      const name = "get_remito_return_context";
      const { data, error } = await runRpc(name, { p_company_id: companyId!, p_origin_document_id: originId!, p_return_document_id: returnId });
      if (error) {
        if (isMissingRemitoRpc(error, name)) return null;
        throw error;
      }
      const context = data as ReturnContext | null;
      if (!context || context.origin?.id !== originId || !Array.isArray(context.rows) || !Array.isArray(context.returns) || !context.capabilities || !context.financial) throw Error("No se pudo verificar el remito de origen.");
      if (returnId && context.returnDraft?.id !== returnId && context.return_document?.id !== returnId) throw Error("No se pudo verificar la devolución seleccionada.");
      for (const row of context.rows) {
        if (!row.originLineId || typeof row.description !== "string" || ![row.originalQty, row.returnedQty, row.availableQty, row.selectedQty, row.lineTotal, row.unitPrice].every(value => typeof value === "number" && Number.isFinite(value))) throw Error("No se pudo verificar el detalle de las cantidades originales.");
      }
      return context;
    },
  });
}
export async function saveRemitoReturn({ companyId, originId, returnId, quantities, notes, issue, requestId, expectedUpdatedAt }: { companyId: string; originId: string; returnId: string | null; quantities: ReturnQuantity[]; notes: string; issue: boolean; requestId: string; expectedUpdatedAt: string | null }) {
  const { data, error } = await runRpc("save_remito_return_atomic", {
    p_company_id: companyId, p_origin_document_id: originId, p_return_document_id: returnId, p_quantities: quantities, p_notes: notes.trim() || null, p_issue: issue, p_request_id: requestId, p_expected_updated_at: expectedUpdatedAt,
  });
  if (error) throw error;
  const result = data as { documentId?: string; status?: string; total?: number } | null;
  if (!result?.documentId || result.status !== (issue ? "EMITIDO" : "BORRADOR") || !Number.isFinite(result.total)) throw Error("La respuesta no confirmó el estado del documento. Volvé a consultar antes de repetir.");
  return { documentId: result.documentId, status: result.status, total: result.total! };
}
export async function registerReturnRefund({ companyId, documentId, amount, date, notes, requestId }: { companyId: string; documentId: string; amount: number; date: string; notes: string; requestId: string }) {
  const { data, error } = await runRpc("register_remito_return_refund", { p_company_id: companyId, p_document_id: documentId, p_amount: amount, p_business_date: date, p_notes: notes.trim() || null, p_request_id: requestId });
  if (error) throw error;
  const result = data as { adjustmentId?: string; amount?: number; status?: string } | null;
  if (!result?.adjustmentId || result.amount !== amount) throw Error("No se confirmó el registro del reintegro. Consultá su estado antes de repetir.");
  return result;
}
export async function cancelReturnRefund(adjustmentId: string, reason: string) {
  const { data, error } = await supabase.rpc("cancel_cash_adjustment", { p_adjustment_id: adjustmentId, p_reason: reason.trim() });
  if (error) throw error;
  if (!data?.cancelled_at) throw Error("No se pudo confirmar la cancelación. Consultá Caja antes de repetir.");
  return data;
}
