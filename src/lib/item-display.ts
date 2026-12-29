import { cleanText } from "@/lib/clean";
import { commercialCharacteristicParts, formatCharacteristicValue, type ProductCharacteristic } from "@/features/items/characteristics";

type ItemDisplayInput = {
  name: string | null | undefined;
  attributes?: string | null | undefined;
  characteristics_v2?: ProductCharacteristic[] | null;
  sku?: string | null | undefined;
  brand?: string | null | undefined;
  model?: string | null | undefined;
};

function cleanPart(value: string | null | undefined) {
  const normalized = cleanText(value);
  return normalized ? normalized : null;
}

function buildDetailParts(input: ItemDisplayInput) {
  // Exact normalized duplicates only; do not guess whether two measurements
  // or free-text descriptions refer to the same commercial detail.
  const seen = new Set([cleanPart(input.name)?.toLocaleLowerCase()]);
  const canonical = Array.isArray(input.characteristics_v2)
    ? input.characteristics_v2.filter(row => row?.commercial === true && typeof row.value === "string" && typeof row.label === "string")
      .slice().sort((a,b)=>a.order-b.order||a.key.localeCompare(b.key))
      .filter(row => {
        // Do not repeat the exact value and unit already present as complete tokens in the name.
        const value = formatCharacteristicValue(row).toLocaleLowerCase();
        const normalizedName = (cleanPart(input.name) ?? "").toLocaleLowerCase();
        return !(" "+normalizedName+" ").includes(" "+value+" ");
      })
      .map(row => row.label.trim()+": "+formatCharacteristicValue(row))
    : (input.attributes ?? "").split("|");
  return [input.brand, input.model, ...canonical]
    .map(cleanPart)
    .filter((part): part is string => {
      if (!part || seen.has(part.toLocaleLowerCase())) return false;
      seen.add(part.toLocaleLowerCase());
      return true;
    });
}

export function itemCommercialAttributesText(input: Pick<ItemDisplayInput,"attributes"|"characteristics_v2">) {
  return Array.isArray(input.characteristics_v2) ? commercialCharacteristicParts(input.characteristics_v2).join(" · ") : input.attributes ?? "";
}

export function buildItemDisplayName(input: ItemDisplayInput) {
  const name = cleanPart(input.name) ?? "Item sin nombre";
  const details = buildDetailParts(input);
  if(Array.isArray(input.characteristics_v2)) return [name,...details].join(" · ");
  return details.length > 0 ? `${name} - ${details.join(" | ")}` : name;
}

export function buildItemDisplayMeta(input: ItemDisplayInput) {
  const sku = cleanPart(input.sku);
  const separator=Array.isArray(input.characteristics_v2)?" · ":" | ";
  const details = buildDetailParts(input).join(separator);

  if (sku && details) return sku + separator + details;
  if (sku) return sku;
  if (details) return details;
  return "";
}
