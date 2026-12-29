import { cleanText } from "@/lib/clean";

type ItemDisplayInput = {
  name: string | null | undefined;
  attributes?: string | null | undefined;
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
  return [input.brand, input.model, ...(input.attributes ?? "").split("|")]
    .map(cleanPart)
    .filter((part): part is string => {
      if (!part || seen.has(part.toLocaleLowerCase())) return false;
      seen.add(part.toLocaleLowerCase());
      return true;
    });
}

export function buildItemDisplayName(input: ItemDisplayInput) {
  const name = cleanPart(input.name) ?? "Item sin nombre";
  const details = buildDetailParts(input);
  return details.length > 0 ? `${name} - ${details.join(" | ")}` : name;
}

export function buildItemDisplayMeta(input: ItemDisplayInput) {
  const sku = cleanPart(input.sku);
  const details = buildDetailParts(input).join(" | ");

  if (sku && details) return `${sku} | ${details}`;
  if (sku) return sku;
  if (details) return details;
  return "";
}
