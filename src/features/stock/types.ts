import type { ProductCharacteristic } from "@/features/items/characteristics";
export type MovementType = "IN" | "OUT" | "ADJUSTMENT";
export type StockHealth = "GREEN" | "YELLOW" | "RED" | "GRAY";
export type DemandProfile = "LOW" | "MEDIUM" | "HIGH";

export interface StockRow {
  item_id: string;
  item_name: string;
  item_sku: string;
  item_unit: string;
  item_supplier: string | null;
  item_brand: string | null;
  item_model: string | null;
  item_attributes: string | null;
  item_characteristics_v2?: ProductCharacteristic[] | null;
  item_legacy_name?: string | null;
  item_category: string | null;
  total: number;
  avg_daily_out_30d: number;
  avg_daily_out_90d: number;
  avg_daily_out_365d: number;
  demand_daily: number;
  days_of_cover: number | null;
  months_of_cover_low_rotation: number | null;
  health: StockHealth;
  low_rotation: boolean;
  demand_profile: DemandProfile;
  demand_monthly_estimate: number | null;
}

export interface Movement {
  id: string;
  item_id: string;
  type: MovementType;
  quantity: number;
  reference: string | null;
  created_by: string | null;
  created_by_name?: string;
  created_at: string;
  items?: {
    name: string;
    sku: string;
    unit?: string | null;
    brand?: string | null;
    model?: string | null;
    attributes?: string | null;
    characteristics_v2?: ProductCharacteristic[] | null;
  } | null;
}

export interface SearchableItem {
  id: string;
  name: string;
  sku: string;
  unit: string | null;
  supplier?: string | null;
  brand?: string | null;
  model?: string | null;
  attributes?: string | null;
  characteristics_v2?: ProductCharacteristic[] | null;
  category?: string | null;
}

export interface StockMovementForm {
  item_id: string;
  type: MovementType;
  adjustment_direction: "ADD" | "REMOVE";
  quantity: string;
  reference: string;
  unit_cost_ars?: string;
  purchase_supplier?: string;
}
