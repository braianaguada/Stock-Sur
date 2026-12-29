import { formatStockBalance } from "@/lib/stock-existence";
import { useState, useRef } from "react";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EntityDialog } from "@/components/common/EntityDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { invalidatePricingQueries, invalidateStockQueries } from "@/lib/invalidate";
import type { Item } from "../types";
import { parsePriceDraft } from "@/features/price-lists/utils";
import { getOperationalPrice } from "@/features/pricing/operational-price";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";
import { previewListPrice, registerItemStockEntry, type ItemListSnapshot, type StockEntryAttempt } from "../item-operations";
import { validateSaleQuantity, normalizeSaleUnit } from "@/lib/stock-quantity";
import { calculateGrossMargin } from "@/features/price-lists/margin";
import { formatDateTime } from "@/lib/formatters";
import { ItemReadOnlyDetails } from "./ItemReadOnlyDetails";
import { ItemPurchaseCostsTab } from "./ItemPurchaseCostsTab";

const money = (value: number | null | undefined) => value == null ? "Sin dato" : value.toLocaleString("es-AR", { style: "currency", currency: "ARS" });

type Props = {
  item: Item; companyId: string; userId: string; canPrice: boolean; canPriceEdit: boolean; canStock: boolean; canStockEdit: boolean;
  stock: number | undefined; rounding: PriceRoundingConfig; onClose: () => void;
  canReadAliases?: boolean; canReadPurchaseSources?: boolean; onEdit?: () => void;
};

export function ItemOperationsDialog({ item, companyId, userId, canPrice, canPriceEdit, canStock, canStockEdit, stock, rounding, onClose, canReadAliases = false, canReadPurchaseSources = false, onEdit }: Props) {
  const qc = useQueryClient();
  const [activeSection,setActiveSection]=useState<"operations"|"costs">("operations");
  const operationsRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  const key = ["item-operational-sheet", companyId, item.id] as const;
  const [costDraft, setCostDraft] = useState("");
  const [priceDraft, setPriceDraft] = useState<{listId: string; value: string; manual: boolean} | null>(null);
  const entryKey = `item-entry-attempt:${userId}:${companyId}:${item.id}`;
  const [attempt, setAttempt] = useState<StockEntryAttempt | null>(() => {
    try {
      const candidate = JSON.parse(sessionStorage.getItem(entryKey) || "null") as StockEntryAttempt | null;
      return candidate && candidate.companyId === companyId && candidate.itemId === item.id && candidate.userId === userId && candidate.quantity > 0 ? candidate : null;
    } catch { return null; }
  });
  const [quantity, setQuantity] = useState(attempt ? String(attempt.quantity) : "");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const prices = useQuery({
    queryKey: [...key, "prices"], enabled: canPrice,
    queryFn: async () => {
      const [base, rows, history] = await Promise.all([
        supabase.from("item_pricing_base").select("base_cost,updated_at").eq("company_id", companyId).eq("item_id", item.id).maybeSingle(),
        supabase.from("price_list_items").select("price_list_id, calculated_price, base_cost, final_price_override, manual_price_enabled, manual_price_note, needs_recalculation, price_lists!inner(name, flete_pct, utilidad_pct, impuesto_pct)").eq("company_id", companyId).eq("price_lists.company_id", companyId).eq("item_id", item.id).eq("is_active", true).order("price_list_id"),
        supabase.from("item_pricing_base_history").select("id, changed_at, previous_base_cost, new_base_cost").eq("company_id", companyId).eq("item_id", item.id).order("changed_at", { ascending: false }).limit(10),
      ]);
      if (base.error) throw base.error;
      if (rows.error) throw rows.error;
      if (history.error) throw history.error;
      return { base: base.data, lists: (rows.data ?? []) as unknown as ItemListSnapshot[], history: history.data ?? [] };
    },
  });
  const movements = useQuery({
    queryKey: [...key, "movements"], enabled: canStock,
    queryFn: async () => {
      const { data, error } = await supabase.from("stock_movements").select("id, type, quantity, reference, created_at").eq("company_id", companyId).eq("item_id", item.id).order("created_at", { ascending: false }).limit(10);
      if (error) throw error;
      return data ?? [];
    },
  });
  const execute = async (fn: () => Promise<void>, message: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(true); setError(""); setSuccess("");
    try { await fn(); setSuccess(message); }
    catch { setError("No se pudo confirmar la operación. Los datos ingresados se conservaron; revisá el estado antes de continuar."); }
    finally { running.current = false; setBusy(false); }
  };
  const parsedCost = parsePriceDraft(costDraft);
  const parsedQuantity = parsePriceDraft(quantity);
  const parsedOverride = priceDraft && parsePriceDraft(priceDraft.value);
  const currentCost = prices.data?.base?.base_cost;
  async function saveCost() {
    if (!canPriceEdit || parsedCost === null) return;
    await execute(async () => {
      const { error } = await supabase.rpc("update_item_base_cost", { p_company_id: companyId, p_item_id: item.id, p_base_cost: parsedCost });
      if (error) throw error;
      setCostDraft("");
      await Promise.all([invalidatePricingQueries(qc), prices.refetch()]);
    }, "Costo base actualizado automáticamente en las listas por fórmula. Los precios particulares se conservan.");
  }
  async function saveOverride() {
    if (!canPriceEdit || !priceDraft || (priceDraft.manual && parsedOverride === null)) return;
    const draft = priceDraft;
    await execute(async () => {
      const { error, data } = await supabase.from("price_list_items").update({
        manual_price_enabled: draft.manual, final_price_override: draft.manual ? parsedOverride : null,
        manual_price_updated_at: new Date().toISOString(), manual_price_updated_by: userId,
      }).eq("company_id", companyId).eq("item_id", item.id).eq("price_list_id", draft.listId).eq("is_active", true).select("item_id").single();
      if (error || !data) throw error ?? new Error("Precio no disponible");
      setPriceDraft(null);
      await Promise.all([invalidatePricingQueries(qc), prices.refetch()]);
    }, "Precio de lista actualizado.");
  }
  async function saveStock() {
    if (!canStockEdit || !parsedQuantity || parsedQuantity <= 0) return;
    // Persist before any request to protect against reload or uncertain commit.
    const operation = attempt ?? { id: crypto.randomUUID(), companyId, itemId: item.id, userId, quantity: parsedQuantity };
    await execute(async () => {
      validateSaleQuantity(operation.quantity, item.unit);
      sessionStorage.setItem(entryKey, JSON.stringify(operation)); setAttempt(operation);
      await registerItemStockEntry(operation, item.unit);
      sessionStorage.removeItem(entryKey); setAttempt(null); setQuantity("");
      await Promise.all([invalidateStockQueries(qc), movements.refetch()]);
    }, "Entrada de stock registrada.");
  }
  const hasDraft = Boolean(costDraft || priceDraft || quantity);
  const hasUnsavedDraft = Boolean(costDraft || priceDraft || (quantity && !attempt));
  useNavigationRisk({ dirty: hasUnsavedDraft, busy, protectReload: true });
  const [confirmClose, setConfirmClose] = useState(false);
  function close(force = false) {
    if (busy) return;
    if (hasDraft && !force) { setConfirmClose(true); return; }
    onClose();
  }
  return (
    <EntityDialog open onOpenChange={open => { if (!open) close(); }}
      title={item.name} description={`${item.sku} · ${item.unit} · La ficha está guardada. Cada operación se confirma por separado.`}
      contentClassName={activeSection==="costs"?"sm:max-w-[1240px]":"sm:max-w-[1040px]"} mobileFullScreen focusHeading busy={busy} footer={<>
        {!confirmClose && onEdit && <Button className="mr-auto" variant="outline" disabled={busy || hasDraft} onClick={onEdit}>Editar ficha</Button>}
        {confirmClose && <p role="alert" className="mr-auto text-sm text-muted-foreground">Hay datos pendientes. {attempt ? "La entrada pendiente se conservará para verificar al volver." : "Los valores sin guardar se perderán."}</p>}
        {confirmClose && <Button variant="outline" disabled={busy} onClick={() => setConfirmClose(false)}>Continuar editando</Button>}
        <Button disabled={busy} onClick={() => close(confirmClose)}>{confirmClose ? "Salir de ficha" : "Terminar"}</Button>
      </>}>
      <div className="space-y-4">
        {error && <div role="alert" className="rounded-lg border border-destructive p-3 text-sm text-destructive">{error}</div>}
        {success && <div role="status" className="rounded-lg border p-3 text-sm">{success}</div>}
        {(canPrice||canStock)&&<div className="flex flex-wrap gap-2 border-b pb-2" aria-label="Secciones del producto"><Button size="sm" variant={activeSection==="operations"?"default":"outline"} type="button" aria-pressed={activeSection==="operations"} disabled={busy} onClick={()=>setActiveSection("operations")}>Ficha y operaciones</Button><Button size="sm" variant={activeSection==="costs"?"default":"outline"} type="button" aria-pressed={activeSection==="costs"} disabled={busy} onClick={()=>setActiveSection("costs")}>Compras, costos y precios</Button></div>}
        {activeSection==="costs"&&<ItemPurchaseCostsTab item={item} companyId={companyId} stock={stock??null} canStock={canStock} canPrice={canPrice} canReadPurchaseSources={canReadPurchaseSources} lists={prices.data?.lists??[]} priceStatus={prices.isLoading?"loading":prices.isError?"error":"ready"} rounding={rounding} onRetryPrices={()=>void prices.refetch()}/>}
        <div hidden={activeSection!=="operations"}>
        <div className="flex flex-wrap items-start justify-between gap-2 lg:hidden">
          <div className="space-y-1 text-sm">
            {canStock && <p><span className="text-muted-foreground">Stock: </span><strong>{stock == null ? "Sin datos" : `${formatStockBalance(stock)} ${item.unit}`}</strong></p>}
            {canPrice && <p><span className="text-muted-foreground">Costo base: </span><strong>{prices.isLoading ? "Consultando…" : prices.isError ? "Sin verificar" : money(currentCost)}</strong></p>}
          </div>
          {(canPrice || canStock) && <Button variant="outline" className="min-h-11" onClick={() => operationsRef.current?.scrollIntoView({ block: "start" })}>Ver operaciones</Button>}
        </div>
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div ref={detailsRef} className="min-w-0"><ItemReadOnlyDetails item={item} companyId={companyId} canReadAliases={canReadAliases} /></div>
        <div ref={operationsRef} className="min-w-0 space-y-6 lg:border-l lg:pl-6">
        <Button variant="outline" className="min-h-11 lg:hidden" onClick={() => detailsRef.current?.scrollIntoView({ block: "start" })}>Ver datos del producto</Button>
        <section className="space-y-3">
          <h3 className="text-lg font-semibold">Costo y precios de venta</h3>
          {!canPrice ? <p className="text-sm text-muted-foreground">Sin permiso para consultar precios.</p> : prices.isLoading ? <p role="status" className="text-sm">Cargando precios…</p> : prices.isError ? <div role="alert"><p>No se pudieron consultar los precios.</p><Button variant="outline" onClick={() => void prices.refetch()}>Reintentar</Button></div> : <>
            <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
              <div className="mr-auto"><p className="text-sm text-muted-foreground">Costo base vigente / {item.unit}</p><p className="font-semibold tabular-nums">{money(currentCost)}</p></div>
              {canPriceEdit && item.is_active && <><div className="space-y-1"><Label htmlFor="item-new-cost">Nuevo costo</Label><Input id="item-new-cost" type="number" min={0} step="any" value={costDraft} disabled={busy} onChange={e => setCostDraft(e.target.value)} /></div><Button data-ux-control="items.cost" disabled={busy || parsedCost === null} onClick={() => void saveCost()}>Guardar costo</Button></>}
            </div>
            {parsedCost !== null && <p role="status" className="text-sm text-muted-foreground">Vista previa de fórmulas con el nuevo costo. Los precios particulares se conservan. Las listas sin verificar no muestran un precio por fórmula definitivo.</p>}
            {(prices.data?.lists ?? []).map(row => {
              const saved = getOperationalPrice({ calculatedPrice: row.calculated_price, manualOverridePrice: row.final_price_override, manualPriceEnabled: row.manual_price_enabled, config: rounding });
              const preview = parsedCost === null ? null : previewListPrice(row, parsedCost, rounding);
              const margin = row.needs_recalculation || currentCost == null ? null : calculateGrossMargin({ baseCost: currentCost, grossPrice: saved.price, freightPct: row.price_lists.flete_pct, taxPct: row.price_lists.impuesto_pct });
              const editing = priceDraft?.listId === row.price_list_id;
              return <div key={row.price_list_id} className="space-y-2 border-b pb-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="font-medium">{row.price_lists.name}</p><p className="text-xs text-muted-foreground">Flete {row.price_lists.flete_pct}% · Ganancia {row.price_lists.utilidad_pct}% · IVA {row.price_lists.impuesto_pct}% · ARS / {item.unit}</p></div>
                  <div className="text-right"><p className="font-semibold tabular-nums">{money(row.needs_recalculation && !saved.isProductOverride ? null : saved.price)}</p><p className="text-xs text-muted-foreground">{saved.isProductOverride ? "Particular" : "Fórmula"}{row.needs_recalculation ? " · Sin verificar" : ""}</p><p className="text-xs text-muted-foreground">Margen neto {margin === null ? "sin dato" : `${margin.toFixed(1)}%`}</p></div>
                  {canPriceEdit && item.is_active && !editing && <Button size="sm" variant="outline" disabled={busy || priceDraft !== null} onClick={() => setPriceDraft({ listId: row.price_list_id, value: row.final_price_override == null ? "" : String(row.final_price_override), manual: row.manual_price_enabled })}>Cambiar precio</Button>}
                </div>
                <p className="text-xs text-muted-foreground">Fórmula de lista: {money(row.calculated_price)}{row.needs_recalculation ? " · Pendiente" : ""}</p>
                {preview && <p className="text-sm">Proyectado: <strong>{money(preview.effective)}</strong> · {preview.isManual ? "Particular protegido" : `Fórmula ${money(preview.formula)}`} · Margen neto {preview.margin === null ? "sin dato" : `${preview.margin.toFixed(1)}%`}</p>}
                {editing && priceDraft && <div className="flex flex-wrap items-end gap-2 rounded-lg bg-muted/40 p-3">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={priceDraft.manual} disabled={busy} onChange={e => setPriceDraft({...priceDraft, manual: e.target.checked})}/> Precio particular</label>
                  {priceDraft.manual && <div className="space-y-1"><Label htmlFor="item-particular">Importe particular</Label><Input id="item-particular" type="number" min={0} step="any" value={priceDraft.value} disabled={busy} onChange={e => setPriceDraft({...priceDraft, value:e.target.value})}/></div>}
                  {!priceDraft.manual && <span className="text-sm text-muted-foreground">Volver a fórmula de lista</span>}
                  <Button variant="outline" disabled={busy} onClick={() => setPriceDraft(null)}>Cancelar</Button><Button data-ux-control="items.price" disabled={busy || (priceDraft.manual && parsedOverride === null)} onClick={() => void saveOverride()}>Guardar precio</Button>
                </div>}
              </div>;
            })}
            {!prices.data?.lists.length && <p className="text-sm text-muted-foreground">No hay precios activos para este producto.</p>}
            <details className="text-sm"><summary className="cursor-pointer font-medium">Últimos cambios de costo</summary>
              {(prices.data?.history ?? []).map(row => <p key={row.id} className="py-1">{formatDateTime(row.changed_at)} · {money(row.previous_base_cost)} → {money(row.new_base_cost)}</p>)}
              {!prices.data?.history.length && <p className="py-2 text-muted-foreground">Sin cambios registrados.</p>}
            </details>
          </>}
        </section>
        <section className="space-y-3 border-t pt-4">
          <div className="flex flex-wrap justify-between gap-2"><h3 className="text-lg font-semibold">Stock y movimientos</h3>{canStock && <span className="text-sm">Stock en catálogo: {stock == null ? "Sin datos" : `${formatStockBalance(stock)} ${item.unit}`}</span>}</div>
          {!canStock ? <p className="text-sm text-muted-foreground">Sin permiso para consultar stock.</p> : <>
            {canStockEdit && item.is_active && <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
              <div className="space-y-1"><Label htmlFor="item-entry-quantity">Cantidad de entrada ({item.unit})</Label><Input id="item-entry-quantity" type="number" min={0} step={normalizeSaleUnit(item.unit) === "un" ? 1 : "any"} value={quantity} disabled={busy || !!attempt} onChange={e => setQuantity(e.target.value)} /></div>
              <Button data-ux-control="items.stock" disabled={busy || !parsedQuantity || (normalizeSaleUnit(item.unit) === "un" && !Number.isInteger(parsedQuantity))} onClick={() => void saveStock()}>{attempt ? "Verificar / reintentar entrada" : "Registrar entrada"}</Button>
              <p className="w-full text-xs text-muted-foreground">{attempt ? "Hay una operación pendiente de confirmación. Se comprobará el mismo identificador para evitar duplicados." : "La entrada suma unidades; no sustituye la existencia actual ni modifica el costo base."}</p>
            </div>}
            {movements.isLoading ? <p role="status" className="text-sm">Consultando movimientos…</p> : movements.isError ? <div role="alert"><p>No se pudieron consultar los movimientos.</p><Button variant="outline" onClick={() => void movements.refetch()}>Reintentar</Button></div> : <div>
              <p className="text-sm font-medium">Últimos 10 movimientos</p>
              {(movements.data ?? []).map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm"><span>{formatDateTime(row.created_at)} · {row.reference ?? "Sin referencia"}</span><span className="tabular-nums">{row.type === "IN" ? "Entrada" : row.type === "OUT" ? "Salida" : "Ajuste"} · {row.quantity.toLocaleString("es-AR")} {item.unit}</span></div>)}
              {!movements.data?.length && <p className="py-2 text-sm text-muted-foreground">Sin movimientos registrados.</p>}
            </div>}
          </>}
        </section>
        </div>
        </div>
        </div>
      </div>
    </EntityDialog>
  );
}
