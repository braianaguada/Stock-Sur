import { supabase } from "@/integrations/supabase/client";
import { appliedSchema, inventoryDetailSchema, inventoryListSchema } from "./model";

export async function listInventory(companyId: string, page: number) {
  const { data, error } = await supabase.rpc("list_physical_inventory_counts", {
    p_company_id: companyId, p_page: page, p_page_size: 20,
  });
  if (error) throw error;
  return inventoryListSchema.parse(data);
}
export async function loadInventory(companyId: string, countId: string) {
  const { data, error } = await supabase.rpc("get_physical_inventory_count", { p_company_id: companyId, p_count_id: countId });
  if (error) throw error;
  return inventoryDetailSchema.parse(data);
}
export async function createInventory(companyId: string, countId: string, title: string, blind: boolean, ids: string[]) {
  const { data, error } = await supabase.rpc("create_physical_inventory_count", {
    p_company_id: companyId, p_count_id: countId, p_title: title, p_blind: blind, p_item_ids: ids,
  });
  if (error) throw error;
  if (data !== countId) throw new Error("No se confirmó el identificador exacto del conteo.");
  return data;
}
export async function saveInventory(companyId: string, countId: string, revision: number, quantities: Record<string, string | null>) {
  const { data, error } = await supabase.rpc("save_physical_inventory_count", {
    p_company_id: companyId, p_count_id: countId, p_revision: revision, p_quantities: quantities,
  });
  if (error) throw error;
  return data;
}
export async function refreshInventoryBaselines(companyId: string, countId: string, revision: number) {
  const { data, error } = await supabase.rpc("refresh_physical_inventory_baselines", {
    p_company_id: companyId, p_count_id: countId, p_revision: revision,
  });
  if (error) throw error;
  return data;
}
export async function applyInventory(companyId: string, countId: string, revision: number, reason: string) {
  const { data, error } = await supabase.rpc("apply_physical_inventory_count", {
    p_company_id: companyId, p_count_id: countId, p_revision: revision, p_reason: reason,
  });
  if (error) throw error;
  return appliedSchema.parse(data);
}
export async function cancelInventory(companyId: string, countId: string, revision: number, reason: string) {
  const { error } = await supabase.rpc("cancel_physical_inventory_count", {
    p_company_id: companyId, p_count_id: countId, p_revision: revision, p_reason: reason,
  });
  if (error) throw error;
}
