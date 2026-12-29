import type { UxEvent, UxRoute, UxViewport } from "./catalog";
import { supabase } from "@/integrations/supabase/client";
import { uxAnalyticsBuildEnabled } from "./gate";
import { z } from "zod";

const stateSchema = z.object({ available: z.boolean(), enabled: z.boolean(), generation: z.number().int().nonnegative() }).strict();
export type UxState = z.infer<typeof stateSchema>;
export async function readUxState(companyId: string): Promise<UxState> {
  if (!uxAnalyticsBuildEnabled) return { available: false, enabled: false, generation: 0 };
  const { data, error } = await supabase.rpc("ux_analytics_state", { p_company_id: companyId });
  if (error) throw error;
  return stateSchema.parse(data);
}
/** Separate from participant state: only the designated global superadmin can read/toggle metrics. */
export async function canManageUxAnalytics(companyId: string): Promise<boolean> {
  if (!uxAnalyticsBuildEnabled) return false;
  const { data, error } = await supabase.rpc("ux_analytics_can_manage", { p_company_id: companyId });
  if (error) throw error;
  return data === true;
}
export async function writeUxState(companyId: string, enabled: boolean): Promise<UxState> {
  if (!uxAnalyticsBuildEnabled) throw new Error("Piloto de medición no habilitado.");
  const { data, error } = await supabase.rpc("ux_analytics_set_enabled", { p_company_id: companyId, p_enabled: enabled });
  if (error) throw error;
  return stateSchema.parse(data);
}
export async function sendUxBatch(companyId: string, generation: number, events: UxEvent[]) {
  if (!uxAnalyticsBuildEnabled || events.length === 0) return;
  // Only fields defined by UxEvent are serialized.
  const p_events = events.map(({ route, control, kind, viewport, cell }) => ({ route, control, kind, viewport, cell }));
  const { error } = await supabase.rpc("ux_analytics_record", { p_company_id: companyId, p_generation: generation, p_events });
  if (error) throw error;
}
const rowSchema = z.object({
  control: z.string(), kind: z.enum(["view", "click", "start", "success", "error"]),
  cell: z.number().int().min(-1).max(35), count: z.number().int().nonnegative(),
}).strict();
export type UxSummaryRow = z.infer<typeof rowSchema>;
export async function readUxSummary(companyId: string, route: UxRoute, viewport: UxViewport, days: number) {
  if (!uxAnalyticsBuildEnabled) return [];
  const { data, error } = await supabase.rpc("ux_analytics_summary", { p_company_id: companyId, p_route: route, p_viewport: viewport, p_days: days });
  if (error) throw error;
  return z.array(rowSchema).parse(data);
}
