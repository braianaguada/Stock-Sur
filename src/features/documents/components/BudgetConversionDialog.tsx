import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { normalizeSaleUnit } from "@/lib/stock-quantity";
import { getErrorMessage } from "@/lib/errors";
import { formatMoney } from "@/lib/formatters";
import type { DocRow } from "../types";
import { buildBudgetConversionLinks, type BudgetConversionItem, type BudgetConversionLine, type BudgetConversionLink } from "../lib/budget-conversion-links";

type Props = {
  companyId: string;
  document: DocRow;
  lines: BudgetConversionLine[];
  onOpenChange: (open: boolean) => void;
  onConverted: (documentId: string) => void;
};

type ConvertResult = { data: string | null; error: { message: string } | null };

export function BudgetConversionDialog({ companyId, document, lines, onOpenChange, onConverted }: Props) {
  const [priceListId, setPriceListId] = useState(document.price_list_id ?? "");
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [searches, setSearches] = useState<Record<string, string>>({});
  const lists = useQuery({
    queryKey: ["budget-conversion-lists", companyId],
    queryFn: () => fetchAllPages(() => supabase.from("price_lists").select("id,name").eq("company_id", companyId).order("name").order("id")),
  });
  const items = useQuery({
    queryKey: ["budget-conversion-items", companyId, priceListId],
    enabled: Boolean(priceListId),
    queryFn: async () => {
      const [allItems, priceRows] = await Promise.all([
        fetchAllPages(() => supabase.from("items").select("id,sku,name,unit").eq("company_id", companyId).eq("is_active", true).order("id")),
        fetchAllPages(() => supabase.from("price_list_items").select("item_id").eq("company_id", companyId).eq("price_list_id", priceListId).eq("is_active", true).order("item_id")),
      ]);
      const ids = new Set(priceRows.map(row => row.item_id));
      return allItems.filter(item => ids.has(item.id)) as BudgetConversionItem[];
    },
  });
  const availableItems = useMemo(() => items.data ?? [], [items.data]);
  const availableById = useMemo(() => new Map(availableItems.map(item => [item.id, item])), [availableItems]);

  const mutation = useMutation({
    mutationFn: async (links: BudgetConversionLink[]) => {
      // API generated types will be refreshed by the ordinary schema sync, not this change.
      const rpc = supabase.rpc.bind(supabase) as unknown as (name: "approve_budget_create_remito_with_links", args: {
        p_company_id: string; p_document_id: string; p_price_list_id: string; p_links: BudgetConversionLink[];
      }) => PromiseLike<ConvertResult>;
      const { data, error } = await rpc("approve_budget_create_remito_with_links", {
        p_company_id: companyId, p_document_id: document.id, p_price_list_id: priceListId, p_links: links,
      });
      if (error) throw error;
      if (!data) throw new Error("No se pudo identificar el remito creado. Revisá Documentos antes de repetir.");
      return data;
    },
    onSuccess: onConverted,
  });

  let links: BudgetConversionLink[] | null = null;
  let validation = "";
  if (priceListId && items.isSuccess && !items.isFetching) {
    try { links = buildBudgetConversionLinks(lines, selected, availableItems); }
    catch (error) { validation = getErrorMessage(error); }
  }
  const manualLines = lines.filter(line => !line.item_id);
  const ready = Boolean(links && priceListId && !items.isFetching && !lists.isError && !items.isError);

  return (
    <Dialog open onOpenChange={open => { if (!mutation.isPending) onOpenChange(open); }}>
      <DialogContent className="max-h-[92vh] w-[min(96vw,850px)] max-w-[850px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Vincular productos y crear remito</DialogTitle>
          <DialogDescription>El presupuesto original conservará sus líneas, importes e IVA. Se creará un remito borrador, sin registrar stock ni Caja.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
            <span>{manualLines.length} líneas para vincular</span>
            <span>Total cotizado: <strong>{formatMoney(Number(document.total))}</strong></span>
          </div>
          <div className="space-y-1">
            <Label htmlFor="budget-conversion-list">Lista de precios</Label>
            <Select value={priceListId} onValueChange={value => { setPriceListId(value); setSelected({}); setSearches({}); mutation.reset(); }} disabled={mutation.isPending || lists.isLoading}>
              <SelectTrigger id="budget-conversion-list"><SelectValue placeholder="Seleccioná una lista" /></SelectTrigger>
              <SelectContent>{(lists.data ?? []).map(list => <SelectItem key={list.id} value={list.id}>{list.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {lists.isError || items.isError ? <div role="alert" className="space-y-2 text-sm text-destructive"><p>No se pudo cargar el catálogo de la empresa.</p><Button variant="outline" onClick={() => { void lists.refetch(); if (priceListId) void items.refetch(); }}>Reintentar</Button></div> : null}
          {priceListId && items.isFetching ? <p role="status" className="text-sm text-muted-foreground">Cargando productos de la lista...</p> : null}
          {lines.map(line => {
            const assigned = line.item_id ? availableById.get(line.item_id) : availableById.get(selected[line.id]);
            const term = (searches[line.id] ?? "").trim().toLowerCase();
            const sameUnit = normalizeSaleUnit(line.unit);
            const matches = term && !line.item_id && !assigned
              ? availableItems.filter(item => normalizeSaleUnit(item.unit) === sameUnit && `${item.sku} ${item.name}`.toLowerCase().includes(term)).slice(0, 8)
              : [];
            return (
              <div key={line.id} className="space-y-2 rounded-lg border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="min-w-0 break-words font-medium">{line.description}</div>
                  <span className="tabular-nums">{line.quantity} {line.unit} × {formatMoney(Number(line.unit_price))}</span>
                </div>
                {assigned ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
                    <span>Vinculado: {assigned.sku} · {assigned.name}</span>
                    {!line.item_id ? <Button size="sm" variant="ghost" disabled={mutation.isPending} onClick={() => setSelected(previous => ({ ...previous, [line.id]: "" }))}>Cambiar</Button> : null}
                  </div>
                ) : line.item_id ? <p className="text-sm text-muted-foreground">Producto ya vinculado. Debe estar activo en la lista seleccionada.</p> : (
                  <>
                    <Input aria-label={`Buscar catálogo para ${line.description}`} placeholder="Buscar por SKU o nombre"
                      disabled={!priceListId || items.isFetching || mutation.isPending} value={searches[line.id] ?? ""}
                      onChange={event => setSearches(previous => ({ ...previous, [line.id]: event.target.value }))} />
                    {term && !matches.length && items.isSuccess ? <p className="text-sm text-muted-foreground">No se encontraron coincidencias con la unidad {line.unit}. Creá o activá el producto en catálogo antes de convertir.</p> : null}
                    {matches.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1 text-sm">
                      <span>{item.sku} · {item.name} ({item.unit})</span>
                      <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => setSelected(previous => ({ ...previous, [line.id]: item.id }))}>Vincular</Button>
                    </div>)}
                  </>
                )}
              </div>
            );
          })}
          {validation ? <p className="text-sm text-muted-foreground">{validation}</p> : null}
          {mutation.isError ? <p role="alert" className="text-sm text-destructive">{getErrorMessage(mutation.error)}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>Cancelar</Button>
          <Button data-ux-control="documents.submit" disabled={!ready || mutation.isPending} onClick={() => { if (links) mutation.mutate(links); }}>
            {mutation.isPending ? "Creando borrador..." : "Aprobar y crear remito"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
