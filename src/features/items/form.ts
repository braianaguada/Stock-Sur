import type { Item } from './types';
import type { ProductCharacteristic } from './characteristics';
import { normalizedCharacteristicRows } from './characteristics';

export function createItemForm(item?: Item) {
  return {
    sku: item?.sku ?? '', name: item?.name ?? '', supplier: item?.supplier ?? '', supplier_id: item?.supplier_id ?? '',
    brand: item?.brand ?? '', model: item?.model ?? '', attributes: item?.attributes ?? '',
    unit: item?.unit || 'un', category: item?.category ?? '', demand_profile: item?.demand_profile ?? 'LOW',
    demand_monthly_estimate: item?.demand_monthly_estimate?.toString() ?? '',
    description: item?.description ?? '', technical_notes: item?.technical_notes ?? '',
    structured_attributes: Object.entries(item?.structured_attributes ?? {}).map(([key,value]) => key + ': ' + value).join('\n'),
    characteristics_v2: (item ? item.characteristics_v2 ?? null : []) as ProductCharacteristic[] | null | undefined,
    legacy_characteristics_confirmed: !item || item.characteristics_v2 != null,
    editor_step: 'identity' as 'identity' | 'characteristics' | 'operations' | 'review',
    weight: item?.weight?.toString() ?? '', weight_unit: item?.weight_unit ?? 'kg',
    length: item?.length?.toString() ?? '', width: item?.width?.toString() ?? '', height: item?.height?.toString() ?? '',
    dimension_unit: item?.dimension_unit ?? 'cm',
    duplicate_source_sku: '', initial_operation_id: '', initial_cost: '', initial_lot_cost: '' as string | undefined, initial_lot_supplier_id: '' as string | undefined, initial_lot_supplier_name: '', initial_stock: '', initial_aliases: '', initial_supplier_code: '', initial_unknown_cost_confirmed: false as boolean | undefined, initial_prices: {} as Record<string, string>,
  };
}
export type ItemFormState = ReturnType<typeof createItemForm>;

export function hydrateItemCreationForm(saved: Partial<ItemFormState>, isPending = false): ItemFormState {
  const hydrated = { ...createItemForm(), ...saved };
  // Preserve wire shape of a pending attempt created before these optional fields.
  if (isPending && !Object.prototype.hasOwnProperty.call(saved, 'characteristics_v2')) hydrated.characteristics_v2 = undefined;
  if (isPending && !Object.prototype.hasOwnProperty.call(saved, 'initial_unknown_cost_confirmed')) hydrated.initial_unknown_cost_confirmed = undefined;
  if (isPending && !Object.prototype.hasOwnProperty.call(saved, 'initial_lot_cost')) hydrated.initial_lot_cost = undefined;
  if (isPending && !Object.prototype.hasOwnProperty.call(saved, 'initial_lot_supplier_id')) hydrated.initial_lot_supplier_id = undefined;
  // An unsent legacy draft must retain its old commercial attributes.
  if (!isPending && !Object.prototype.hasOwnProperty.call(saved, 'characteristics_v2') && (saved.attributes?.trim() || saved.structured_attributes?.trim())) { hydrated.characteristics_v2 = null; hydrated.legacy_characteristics_confirmed = false; }
  return hydrated;
}

export function createDuplicateItemForm(item: Item, operationId: string): ItemFormState {
  // Copy identity/details only. New SKU, stock, costs, list overrides and aliases
  // must be entered explicitly for this distinct product.
  return { ...createItemForm(item), sku: "", duplicate_source_sku: item.sku, initial_operation_id: operationId };
}
export function productDetailsPayload(form: ItemFormState) {
  const nonNegative = (value: string, label: string) => {
    if (!value.trim()) return null;
    const number = Number(value.replace(',', '.'));
    if (!Number.isFinite(number) || number < 0) throw new Error(label + ' debe ser un numero mayor o igual a cero');
    return number;
  };
  const entries = form.structured_attributes.split('\n').filter(line => line.trim()).map(line => {
    const colon = line.indexOf(':');
    if (colon < 1 || !line.slice(0, colon).trim() || !line.slice(colon + 1).trim()) throw new Error('Cada caracteristica debe tener nombre: valor');
    return [line.slice(0,colon).trim(), line.slice(colon+1).trim()] as const;
  });
  if (new Set(entries.map(([key]) => key.toLocaleLowerCase())).size !== entries.length) throw new Error('Hay caracteristicas con el mismo nombre');
  if (Array.isArray(form.characteristics_v2) && !form.legacy_characteristics_confirmed) throw new Error('Confirmá la revisión de características anteriores antes de guardar.');
  const canonical = form.characteristics_v2 === undefined ? {} : { characteristics_v2: form.characteristics_v2 === null ? null : normalizedCharacteristicRows(form.characteristics_v2) };
  return {
    ...canonical,
    supplier_id: form.supplier_id || null,
    description: form.description.trim() || null, technical_notes: form.technical_notes.trim() || null,
    structured_attributes: Object.fromEntries(entries),
    weight: nonNegative(form.weight, 'El peso'), weight_unit: form.weight_unit,
    length: nonNegative(form.length, 'El largo'), width: nonNegative(form.width, 'El ancho'), height: nonNegative(form.height, 'El alto'),
    dimension_unit: form.dimension_unit,
  };
}
