import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ClipboardList, Plus, RefreshCw, Save, ScanBarcode, Search } from "lucide-react";
import { DataState } from "@/components/common/DataState";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { MetricCard, MetricGrid, StatusBadge } from "@/components/common/VisualSystem";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { FilterToolbar } from "@/components/ui/page";
import { invalidateStockQueries } from "@/lib/invalidate";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { matchesNaturalItemSearch } from "@/features/items/search";
import type { StockRow } from "../types";
import { applyInventory, cancelInventory, createInventory, listInventory, loadInventory, refreshInventoryBaselines, saveInventory } from "./api";
import { exactSku, formatQuantityText, INVENTORY_MAX_ITEMS, inventoryProgress, inventoryStatusLabels, isDifferent, parseCountInput, type InventoryDetail, type InventoryLine } from "./model";

type Props = {
  companyId: string; userId: string; canEdit: boolean;
  catalog: StockRow[]; catalogLoading: boolean; catalogError: unknown; retryCatalog: () => void;
};

function describeError(error: unknown) {
  if (typeof error === "object" && error !== null) {
    const { code, message } = error as { code?: string; message?: string };
    if (code === "PGRST202" || code === "42883") return "La función de inventario físico aún no está habilitada en esta base.";
    if (code === "55P03") return "Hay una operación de stock en curso. Actualizá y volvé a revisar antes de continuar.";
    if (code === "42501") return "No tenés acceso a este conteo o a esta empresa.";
    if (message) return message;
  }
  return error instanceof Error ? error.message : "No se pudo confirmar la operación. Volvé a consultar el conteo.";
}

const scopedKeys = (companyId: string, userId: string) => ["physical-inventory", companyId, userId] as const;
function getStored<T>(key: string): T | null {
  try { const raw = sessionStorage.getItem(key); return raw ? JSON.parse(raw) as T : null; }
  catch { return null; }
}
function setStored(key: string, value: unknown): boolean {
  try {
    const expected = value === null ? null : JSON.stringify(value);
    if (expected === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, expected);
    return sessionStorage.getItem(key) === expected;
  } catch { return false; }
}
type CreateRequest = { id: string; title: string; blind: boolean; ids: string[] };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function readPendingCreate(key: string): { request: CreateRequest | null; error: boolean } {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return { request: null, error: false };
    const r = JSON.parse(raw) as CreateRequest;
    if (!r || typeof r.id !== "string" || !uuidPattern.test(r.id) || typeof r.title !== "string" || !r.title.trim() || r.title.length > 120 ||
        typeof r.blind !== "boolean" || !Array.isArray(r.ids) || !r.ids.length || r.ids.length > INVENTORY_MAX_ITEMS ||
        !r.ids.every(id => typeof id === "string" && uuidPattern.test(id)) || new Set(r.ids).size !== r.ids.length) {
      return { request: null, error: true };
    }
    return { request: r, error: false };
  } catch { return { request: null, error: true }; }
}
const dateLabel = (date: string) => new Date(date).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });

export function PhysicalInventoryWorkspace(props: Props) {
  const { companyId, userId, canEdit } = props;
  const selectionKey = `stock-sur:physical-inventory:${companyId}:${userId}:selected`;
  const [selected, setSelected] = useState<string | null>(() => {
    const id = getStored<string>(selectionKey);
    return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  });
  const pendingKey = `stock-sur:physical-inventory:${companyId}:${userId}:pending-create`;
  const [pendingCreate, setPendingCreate] = useState(() => readPendingCreate(pendingKey));
  const [creating, setCreating] = useState(() => Boolean(pendingCreate.request));
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: [...scopedKeys(companyId, userId), "list", page],
    queryFn: () => listInventory(companyId, page), retry: false,
  });
  const selectCount = (id: string | null) => {
    setSelected(id); setCreating(false); setStored(selectionKey, id);
  };
  const finishCreate = (id: string) => {
    setStored(pendingKey, null);
    setPendingCreate(readPendingCreate(pendingKey));
    selectCount(id);
  };
  if (creating && canEdit) return <CreateCount {...props} pendingKey={pendingKey} initialRequest={pendingCreate.request}
    onPending={r => setPendingCreate({ request: r, error: false })}
    onBack={() => { setCreating(false); setPendingCreate(readPendingCreate(pendingKey)); void query.refetch(); }} onCreated={finishCreate} />;
  if (selected) return <InventoryDetailLoader {...props} countId={selected} onBack={() => selectCount(null)} />;
  const result = query.data;
  return (
    <div className="min-w-0 space-y-4 py-1">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1"><h2 className="text-lg font-semibold">Inventario físico</h2><p className="text-sm text-muted-foreground">Retomá, revisá o consultá conteos parciales. Guardar cantidades no mueve existencias.</p></div>
        {canEdit ? <Button disabled={pendingCreate.error || (query.isError && !pendingCreate.request) || query.isLoading}
          onClick={() => setCreating(true)}><Plus className="mr-2 h-4 w-4" /> {pendingCreate.request ? "Resolver creación pendiente" : "Nuevo conteo"}</Button> : null}
      </div>
      {pendingCreate.error ? <div role="alert" className="rounded-md border border-destructive/30 p-3 text-sm">No se pudo verificar el almacenamiento de solicitudes pendientes. Podés consultar los borradores del servidor, pero la creación se bloquea hasta restaurar el almacenamiento de esta sesión.</div> : pendingCreate.request ? <div role="status" className="rounded-md border p-3 text-sm">Hay una solicitud de creación pendiente. Resolvela con el mismo identificador antes de crear otro lote.</div> : null}
      <Card className="space-y-3 border-border/70 p-3 shadow-none sm:p-4">
        {query.isLoading ? <DataState variant="loading" title="Cargando conteos" /> : query.isError ?
          <DataState variant="error" title="No se pudieron consultar los conteos" description={describeError(query.error)} actionLabel="Reintentar" onAction={() => void query.refetch()} /> :
          !result?.items.length ? <DataState variant="empty" title="Todavía no hay conteos" description={canEdit ? "Creá un lote de hasta 200 productos para comenzar." : "No hay conteos guardados en la empresa."} /> :
          <div className="space-y-2" aria-label="Conteos de inventario">
            {result.items.map(row => (
              <div key={row.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0 flex-1 space-y-1"><p className="break-words font-semibold">{row.title}</p><p className="text-xs text-muted-foreground">{dateLabel(row.created_at)} · {row.counted} de {row.total} contados{row.blind ? " · Ciego" : ""}</p></div>
                <StatusBadge tone={row.status === "APPLIED" ? "success" : row.status === "DRAFT" ? "warning" : "muted"}>{inventoryStatusLabels[row.status]}</StatusBadge>
                <Button variant="outline" size="sm" onClick={() => selectCount(row.id)}>{row.status === "DRAFT" && canEdit ? "Retomar" : "Ver detalle"}</Button>
              </div>
            ))}
            <DataTablePagination page={result.page} totalPages={Math.max(1, Math.ceil(result.total / 20))}
              totalItems={result.total} rangeStart={result.total ? (result.page - 1) * 20 + 1 : 0}
              rangeEnd={Math.min(result.page * 20, result.total)} pageSize={20}
              pageSizeOptions={[20]} onPageChange={setPage} onPageSizeChange={() => {}} itemLabel="conteos" />
          </div>}
      </Card>
    </div>
  );
}

function CreateCount({ companyId, userId, catalog, catalogLoading, catalogError, retryCatalog, onCreated, onBack, pendingKey, initialRequest, onPending }: Props & {
  onCreated: (id: string) => void; onBack: () => void; pendingKey: string;
  initialRequest: CreateRequest | null; onPending: (r: CreateRequest) => void;
}) {
  const client = useQueryClient();
  const [title, setTitle] = useState(initialRequest?.title ?? "");
  const [blind, setBlind] = useState(initialRequest?.blind ?? false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initialRequest?.ids ?? []));
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState("");
  const [onlySelected, setOnlySelected] = useState(false);
  const request = useRef<CreateRequest | null>(initialRequest);
  const attempted = useRef(Boolean(initialRequest));
  const [durable, setDurable] = useState(Boolean(initialRequest));
  const [canDiscardRequest, setCanDiscardRequest] = useState(false);
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const create = useMutation({
    mutationFn: async () => {
      const persisted = readPendingCreate(pendingKey);
      if (persisted.error) throw new Error("No se pudo verificar el almacenamiento de solicitudes. No se envió una nueva creación.");
      // If a request is already durable, only that exact UUID+payload may be retried.
      const data = persisted.request ?? request.current ?? { id: crypto.randomUUID(), title: title.trim(), blind, ids: [...selected] };
      if (request.current && persisted.request && JSON.stringify(request.current) !== JSON.stringify(persisted.request)) {
        throw new Error("Hay otra solicitud pendiente en esta sesión. Volvé a conteos y resolvela.");
      }
      request.current = data;
      if (!setStored(pendingKey, data)) {
        setDurable(false);
        setCanDiscardRequest(!attempted.current);
        throw new Error("No se pudo guardar y verificar la solicitud local. No se envió una nueva creación; habilitá el almacenamiento antes de reintentar.");
      }
      setDurable(true);
      onPending(data);
      attempted.current = true;
      setCanDiscardRequest(false);
      try {
        return await createInventory(companyId, data.id, data.title, data.blind, data.ids);
      } catch (error) {
        // This exact canonical error occurs only AFTER the locked idempotency lookup
        // found no prior count; a permission/network error never proves absence.
        const issue = error as { code?: string; message?: string };
        if (issue?.code === "22023" && issue.message === "Hay productos que no están disponibles en esta empresa") setCanDiscardRequest(true);
        throw error;
      }
    },
    onSuccess: id => { void client.invalidateQueries({ queryKey: scopedKeys(companyId, userId) }); onCreated(id); },
  });
  // No new request is generated when the previous answer could have been lost.
  const frozen = durable || create.isPending || create.isError;
  const localRisk = !durable && Boolean(title.trim() || selected.size);
  useNavigationRisk({ dirty: localRisk, busy: create.isPending, protectReload: true });
  const requestBack = () => { if (localRisk) setLeaveConfirm(true); else onBack(); };
  const discardRequest = () => {
    if (!canDiscardRequest || !setStored(pendingKey, null)) {
      setNotice("No se pudo limpiar el estado guardado de la solicitud; no se creará otro lote.");
      return;
    }
    onBack();
  };
  const filtered = useMemo(() => catalog.filter(row => (!onlySelected || selected.has(row.item_id)) &&
    (!search.trim() || matchesNaturalItemSearch({ id: row.item_id, sku: row.item_sku, name: [row.item_name,row.item_legacy_name].filter(Boolean).join(" "), unit: row.item_unit,
      category: row.item_category, supplier: row.item_supplier, brand: row.item_brand, model: row.item_model, attributes: row.item_attributes, characteristics_v2:row.item_characteristics_v2 }, search.trim()))),
  [catalog, onlySelected, selected, search]);
  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / 12)));
  const toggle = (id: string) => {
    if (frozen) return;
    if (!selected.has(id) && selected.size >= INVENTORY_MAX_ITEMS) {
      setNotice("Máximo 200 productos por lote. Podés crear otro conteo después."); return;
    }
    setNotice("");
    setSelected(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  };
  const addExactSku = () => {
    if (frozen) return;
    const row = exactSku(catalog, search);
    if (!row) { setNotice("No hay un SKU exacto y único. Elegí un producto del listado."); return; }
    if (selected.has(row.item_id)) { setNotice("Este producto ya está incluido."); return; }
    if (selected.size >= INVENTORY_MAX_ITEMS) { setNotice("El lote ya tiene 200 productos."); return; }
    toggle(row.item_id); setSearch(""); setPage(1);
    setNotice(`${row.item_sku} agregado al lote.`);
  };
  return <div className="min-w-0 space-y-3">
    <Button variant="ghost" onClick={requestBack} disabled={create.isPending}><ArrowLeft className="mr-2 h-4 w-4" /> Volver a conteos</Button>
    <Card className="space-y-4 p-3 shadow-none sm:p-4">
      <div><h2 className="text-lg font-semibold">Nuevo conteo de inventario</h2><p className="text-sm text-muted-foreground">Elegí los productos del lote. La referencia inicial se calcula en el servidor cuando guardás.</p></div>
      <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <div className="space-y-1"><Label htmlFor="physical-count-title">Nombre del lote</Label><Input id="physical-count-title" maxLength={120} value={title} onChange={e => setTitle(e.target.value)} placeholder="Ej. Sector motores" disabled={frozen} /></div>
        <div className="flex items-center gap-2 rounded-md border p-3"><Checkbox id="physical-blind" checked={blind} disabled={frozen} onCheckedChange={checked => setBlind(checked === true)} /><Label htmlFor="physical-blind">Conteo ciego (sin mostrar stock al contar)</Label></div>
      </div>
      <p className="text-xs text-muted-foreground">Podés usar un lector que escribe el SKU como teclado. No agrega cantidades ni supone códigos de barras ajenos.</p>
      <FilterToolbar>
        <form className="flex min-w-0 flex-1 gap-2" onSubmit={e => { e.preventDefault(); addExactSku(); }}>
          <div className="min-w-0 flex-1"><ClearableSearchInput aria-label="Buscar producto para conteo" placeholder="Buscar nombre o SKU · Escanear y Enter" value={search} disabled={frozen} onValueChange={v => { if (!frozen) { setSearch(v); setPage(1); } }} /></div>
          <Button type="submit" variant="outline" disabled={frozen || !search.trim()} aria-label="Agregar SKU exacto"><ScanBarcode className="mr-1 h-4 w-4" /> Incluir SKU</Button>
        </form>
        <Button variant={onlySelected ? "default" : "outline"} onClick={() => { setOnlySelected(v => !v); setPage(1); }}>{onlySelected ? "Todos" : "Ver seleccionados"} ({selected.size})</Button>
      </FilterToolbar>
      {notice ? <p role="status" className="text-sm text-muted-foreground">{notice}</p> : null}
      <p className="text-sm font-medium">{selected.size} de {INVENTORY_MAX_ITEMS} productos en el lote</p>
      {catalogLoading ? <DataState variant="loading" title="Cargando catálogo" /> : catalogError ?
       <DataState variant="error" title="No se pudo cargar el catálogo" description={describeError(catalogError)} actionLabel="Reintentar" onAction={retryCatalog} /> :
       !filtered.length ? <DataState variant="empty" title="Sin productos para este filtro" /> :
       <div className="grid gap-2 md:grid-cols-2">
         {filtered.slice((safePage - 1) * 12, safePage * 12).map(row => <label key={row.item_id} className="flex min-w-0 cursor-pointer items-center gap-3 rounded-md border p-3">
           <Checkbox checked={selected.has(row.item_id)} disabled={frozen} onCheckedChange={() => toggle(row.item_id)} aria-label={`Incluir ${row.item_sku}`} />
           <span className="min-w-0 break-words"><span className="block text-sm font-medium">{row.item_name}</span><span className="block text-xs text-muted-foreground">{row.item_sku} · {row.item_unit}</span></span>
         </label>)}
       </div>}
      {filtered.length > 12 ? <DataTablePagination page={safePage} totalPages={Math.ceil(filtered.length / 12)} totalItems={filtered.length} rangeStart={(safePage - 1) * 12 + 1}
         rangeEnd={Math.min(safePage * 12, filtered.length)} pageSize={12} pageSizeOptions={[12]} onPageChange={setPage} onPageSizeChange={() => {}} itemLabel="productos" /> : null}
      {durable && !create.isError && !create.isPending ? <div role="status" className="rounded-md border p-3 text-sm">Se recuperó una solicitud pendiente de esta sesión. Reintentá exactamente el mismo lote para verificar si ya fue creado.</div> : null}
      {create.isError ? <div role="alert" className="rounded-md border border-destructive/30 p-3 text-sm"><strong>No se confirmó la creación.</strong> {describeError(create.error)} Reintentá el mismo identificador. {canDiscardRequest ? <Button variant="outline" size="sm" type="button" onClick={discardRequest}>Descartar solicitud verificada sin crear</Button> : null}</div> : null}
      <div className="flex flex-wrap justify-end gap-2 border-t pt-3"><Button variant="outline" onClick={requestBack} disabled={create.isPending}>Volver</Button>
        <Button onClick={() => create.mutate()} disabled={create.isPending || (!request.current && (!title.trim() || !selected.size || Boolean(catalogError) || catalogLoading))}>{create.isPending ? "Creando…" : create.isError || durable ? "Reintentar creación" : "Crear borrador"}</Button></div>
    </Card>
    <ConfirmDeleteDialog open={leaveConfirm} onOpenChange={setLeaveConfirm} title="¿Salir de la selección?" description="Los cambios de esta selección no se guardaron. El servidor no confirmó un borrador nuevo." confirmLabel="Salir sin guardar selección" cancelLabel="Seguir editando" onConfirm={onBack} />
  </div>;
}

function InventoryDetailLoader({ companyId, userId, canEdit, countId, onBack }: Props & { countId: string; onBack: () => void }) {
  const query = useQuery({ queryKey: [...scopedKeys(companyId, userId), "detail", countId], queryFn: () => loadInventory(companyId, countId), retry: false });
  if (query.isLoading || query.isError || !query.data) return <div className="space-y-3"><Button variant="ghost" onClick={onBack}><ArrowLeft className="mr-2 h-4 w-4" /> Volver a conteos</Button>
    <Card className="p-4 shadow-none"><DataState variant={query.isError ? "error" : "loading"} title={query.isError ? "No se pudo consultar el conteo" : "Cargando conteo"}
      description={query.isError ? describeError(query.error) : undefined} actionLabel={query.isError ? "Reintentar" : undefined} onAction={() => void query.refetch()} /></Card></div>;
  return <CountDetail key={`${countId}:${query.data.revision}`} count={query.data} companyId={companyId} userId={userId} canEdit={canEdit} onBack={onBack}
    onReload={async () => (await query.refetch()).isSuccess} />;
}

type LocalEdit = { revision: number; values: Record<string, string> };
function readLocalEdit(key: string, count: InventoryDetail) {
  const raw = getStored<LocalEdit>(key);
  if (!raw || typeof raw.revision !== "number" || typeof raw.values !== "object" || !raw.values || Array.isArray(raw.values)) return { values: {}, mismatch: false, persisted: true };
  if (raw.revision !== count.revision) return { values: {}, mismatch: Object.keys(raw.values).length > 0, persisted: true };
  const values = Object.fromEntries(Object.entries(raw.values).filter(([id, value]) => typeof value === "string" && count.lines.some(line => line.item_id === id)));
  return { values, mismatch: false, persisted: true };
}

function CountDetail({ companyId, userId, canEdit, count, onBack, onReload }: { companyId: string; userId: string; canEdit: boolean; count: InventoryDetail; onBack: () => void; onReload: () => Promise<boolean> }) {
  const client = useQueryClient();
  const key = `stock-sur:physical-inventory:${companyId}:${userId}:${count.id}:local-edits`;
  const [local, setLocal] = useState(() => readLocalEdit(key, count));
  const edits = local.values;
  const [review, setReview] = useState(false);
  const [confirm, setConfirm] = useState<"apply" | "cancel" | "refresh" | "discard" | "leave" | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "missing" | "stale">("all");
  const [linePage, setLinePage] = useState(1);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const draft = count.status === "DRAFT";
  const editEnabled = draft && canEdit;
  const dirty = Object.keys(edits).length > 0;
  const progress = inventoryProgress(count.lines);
  const hideReference = count.blind && draft && !review;
  const refresh = async () => {
    setReloading(true); setError("");
    try { if (!await onReload()) { setError("No se pudo actualizar. No se aplicarán cambios."); return false; } return true; }
    finally { setReloading(false); }
  };
  const mutation = useMutation({
    mutationFn: async (action: "save" | "apply" | "refresh" | "cancel") => {
      if (action === "save") {
        const payload: Record<string, string | null> = {};
        for (const [id, value] of Object.entries(edits)) {
          const line = count.lines.find(item => item.item_id === id);
          if (line) { try { payload[id] = parseCountInput(value, line.unit); } catch (error) { throw new Error(`${line.item_sku}: ${describeError(error)}`); } }
        }
        await saveInventory(companyId, count.id, count.revision, payload);
      } else if (action === "apply") await applyInventory(companyId, count.id, count.revision, reason);
      else if (action === "refresh") await refreshInventoryBaselines(companyId, count.id, count.revision);
      else await cancelInventory(companyId, count.id, count.revision, reason);
      return action;
    },
    onSuccess: async action => {
      setError(""); setConfirm(null); setStored(key, null); setLocal({ values: {}, mismatch: false, persisted: true });
      await client.invalidateQueries({ queryKey: scopedKeys(companyId, userId) });
      if (action === "apply") await invalidateStockQueries(client);
      setStatus(action === "save" ? "Borrador guardado. No se movió stock." : action === "refresh" ? "Referencias actualizadas. Volvé a contar los productos que cambiaron." : "Operación confirmada.");
    },
    onError: error => { setError(describeError(error)); setConfirm(null); if (!dirty) void onReload(); },
  });
  const pending = mutation.isPending || reloading;
  useNavigationRisk({ dirty: dirty && !local.persisted, busy: pending, protectReload: true });
  const requestBack = () => { if (dirty && !local.persisted) setConfirm("leave"); else onBack(); };
  useEffect(() => {
    if (!focusId) return;
    const nodes = document.querySelectorAll<HTMLInputElement>(`input[data-inventory-item="${focusId}"]`);
    const input = Array.from(nodes).find(n => n.getClientRects().length > 0);
    input?.focus(); input?.select(); setFocusId(null);
  }, [focusId]);
  const update = (line: InventoryLine, value: string) => {
    if (!editEnabled || pending || local.mismatch) return;
    setLocal(prev => {
      const values = { ...prev.values };
      if (value === (line.counted_quantity?.replace(".", ",") ?? "")) delete values[line.item_id]; else values[line.item_id] = value;
      const persisted = setStored(key, { revision: count.revision, values });
      return { values, mismatch: false, persisted };
    });
    setReview(false);
  };
  const doReview = async () => { if (!dirty && !local.mismatch && await refresh()) setReview(true); };
  const scan = () => {
    const row = exactSku(count.lines, search);
    if (!row) { setStatus("No hay un SKU exacto y único en este lote."); return; }
    setFilter("all"); setLinePage(1); setSearch(row.item_sku); setFocusId(row.item_id); setStatus("Producto localizado; ingresá la cantidad física.");
  };
  const visible = count.lines.filter(line => (filter !== "missing" || line.counted_quantity === null) &&
    (filter !== "stale" || line.stale) && (!search.trim() || `${line.item_name} ${line.item_sku}`.toLocaleLowerCase("es-AR").includes(search.toLocaleLowerCase("es-AR").trim())));
  const safeLinePage = Math.min(linePage, Math.max(1, Math.ceil(visible.length / 20)));
  const displayedLines = visible.slice((safeLinePage - 1) * 20, safeLinePage * 20);
  const input = (line: InventoryLine) => editEnabled ?
    <Input className="min-w-0" data-inventory-item={line.item_id} aria-label={`Cantidad física ${line.item_sku}`}
      value={edits[line.item_id] ?? line.counted_quantity?.replace(".", ",") ?? ""} inputMode="decimal" maxLength={20} placeholder="Sin contar"
      disabled={pending || local.mismatch || line.stale} autoComplete="off" onChange={e => update(line, e.target.value)} /> :
    <span>{formatQuantityText(line.counted_quantity)}</span>;
  const difference = (line: InventoryLine) => line.stale ?
    <StatusBadge tone="warning">Recontar</StatusBadge> : hideReference ? <span className="text-muted-foreground">Oculto</span> :
    line.difference === null ? <span className="text-muted-foreground">—</span> :
    <StatusBadge tone={isDifferent(line) ? "warning" : "success"}>{formatQuantityText(line.difference)}</StatusBadge>;
  return <div className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <Button variant="ghost" size="sm" className="mb-1 -ml-2" onClick={requestBack} disabled={pending}><ArrowLeft className="mr-2 h-4 w-4" /> Volver a conteos</Button>
        <h2 className="break-words text-xl font-semibold">{count.title}</h2>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><StatusBadge tone={draft ? "warning" : count.status === "APPLIED" ? "success" : "muted"}>{inventoryStatusLabels[count.status]}</StatusBadge>{dateLabel(count.created_at)}{count.blind ? " · Ciego" : ""}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {editEnabled ? <><Button variant="outline" disabled={pending || !dirty || local.mismatch} onClick={() => { setError(""); mutation.mutate("save"); }}><Save className="mr-2 h-4 w-4" /> Guardar borrador</Button>
          <Button disabled={pending || dirty || local.mismatch} onClick={() => void doReview()}><ClipboardList className="mr-2 h-4 w-4" /> Revisar diferencias</Button></> : null}
        <Button variant="ghost" size="icon" disabled={pending} aria-label="Actualizar conteo" onClick={() => void refresh()}><RefreshCw className="h-4 w-4" /></Button>
      </div>
    </div>
    {dirty ? <div role="status" className="rounded-md border border-warning/40 p-3 text-sm">Hay {Object.keys(edits).length} cantidades sin guardar en el servidor. Guardá antes de revisar. <Button size="sm" variant="ghost" type="button" disabled={pending} onClick={() => setConfirm("discard")}>Descartar cambios locales</Button></div> : null}
    {dirty && !local.persisted ? <div role="alert" className="rounded-md border border-destructive/30 p-3 text-sm">El navegador no pudo conservar tus valores locales. Guardá el borrador en el servidor antes de recargar o cambiar de sección, o descartá los cambios.</div> : null}
    {local.mismatch ? <div className="flex flex-wrap gap-2 rounded-md border p-3 text-sm" role="alert">Hay cambios locales de una versión anterior. Revisá la versión guardada; no se sobrescribió.<Button size="sm" variant="outline" onClick={() => { setStored(key, null); setLocal({ values: {}, mismatch: false, persisted: true }); }}>Descartar borrador local antiguo</Button></div> : null}
    {status ? <p role="status" className="text-sm text-muted-foreground">{status}</p> : null}
    {error ? <div role="alert" className="rounded-md border border-destructive/30 p-3 text-sm"><strong>No se confirmó la operación.</strong> {error}</div> : null}
    {draft && progress.stale ? <div className="space-y-2 rounded-md border border-warning/40 bg-warning/5 p-3" role="alert">
      <p className="text-sm font-semibold">{progress.stale} productos cambiaron desde la referencia inicial. No se puede ajustar stock a partir de esas cantidades.</p>
      <p className="text-xs text-muted-foreground">Actualizar referencias limpia únicamente las cantidades de esos productos. Contalos de nuevo. Si un producto se desactivó, cancelá y creá otro lote.</p>
      {editEnabled ? <Button variant="outline" size="sm" disabled={pending || dirty || local.mismatch || count.lines.some(l => l.stale && !l.item_available)} onClick={() => setConfirm("refresh")}>Actualizar referencias de los afectados</Button> : null}
    </div> : null}
    <MetricGrid columns={4}>
      <MetricCard label="Artículos del lote" value={progress.total} format="plain" />
      <MetricCard label="Contados guardados" value={progress.counted} format="plain" helper={`${Math.round(progress.counted / Math.max(1, progress.total) * 100)}% del lote`} />
      <MetricCard label="Diferencias" value={hideReference ? "Ocultas" : progress.differences} format="plain" tone={!hideReference && progress.differences ? "warning" : "default"} />
      <MetricCard label="Sin contar" value={progress.missing} format="plain" helper="Cero cuenta como valor" />
    </MetricGrid>
    <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,2.3fr)_minmax(17rem,1fr)]">
      <Card className="min-w-0 space-y-3 p-3 shadow-none">
        <FilterToolbar>
          <form className="flex min-w-0 flex-1 gap-2" onSubmit={event => { event.preventDefault(); scan(); }}>
            <div className="min-w-0 flex-1"><ClearableSearchInput aria-label="Buscar producto del conteo" value={search} onValueChange={value => { setSearch(value); setLinePage(1); }} placeholder="Producto o SKU · Escanear y Enter" /></div>
            <Button type="submit" variant="outline" disabled={!search.trim()} aria-label="Localizar SKU"><Search className="h-4 w-4" /></Button>
          </form>
          <select aria-label="Filtrar productos del conteo" className="min-w-0 rounded-md border bg-background px-2 py-2 text-sm" value={filter} onChange={e => { setFilter(e.target.value as typeof filter); setLinePage(1); }}><option value="all">Todos</option><option value="missing">Sin contar</option><option value="stale">Recontar</option></select>
        </FilterToolbar>
        {visible.length === 0 ? <DataState variant="empty" title="Sin productos para este filtro" actionLabel="Limpiar filtros" onAction={() => { setSearch(""); setFilter("all"); setLinePage(1); }} /> : null}
        <div className="hidden md:block">
          <Table tableId="physical-inventory-lines" pattern="editor">
            <TableHeader><TableRow><TableHead>Producto</TableHead><TableHead>Unidad</TableHead><TableHead className="text-right">Sistema</TableHead><TableHead>Contado</TableHead><TableHead className="text-right">Diferencia guardada</TableHead></TableRow></TableHeader>
            <TableBody>{displayedLines.map(line => <TableRow key={line.item_id}>
              <TableCell className="min-w-28"><p className="break-words font-semibold">{line.item_name}</p><p className="text-xs text-muted-foreground">{line.item_sku}</p></TableCell>
              <TableCell>{line.unit}</TableCell><TableCell className="text-right tabular-nums">{hideReference ? "—" : formatQuantityText(line.baseline_quantity)}</TableCell>
              <TableCell className="min-w-28">{input(line)}</TableCell><TableCell className="text-right">{difference(line)}</TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </div>
        <div className="space-y-2 md:hidden">
          {displayedLines.map(line => <div key={line.item_id} className="min-w-0 space-y-2 rounded-md border p-3">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{line.item_name}</p><p className="text-xs text-muted-foreground">{line.item_sku} · {line.unit}</p></div>{difference(line)}</div>
            <div className="grid grid-cols-2 gap-2"><div><p className="text-xs text-muted-foreground">Sistema</p><p className="font-medium tabular-nums">{hideReference ? "—" : formatQuantityText(line.baseline_quantity)}</p></div><div className="min-w-0"><p className="mb-1 text-xs text-muted-foreground">Cantidad física</p>{input(line)}</div></div>
          </div>)}
        </div>
        {visible.length > 20 ? <DataTablePagination page={safeLinePage} totalPages={Math.ceil(visible.length / 20)} totalItems={visible.length}
          rangeStart={(safeLinePage - 1) * 20 + 1} rangeEnd={Math.min(safeLinePage * 20, visible.length)}
          pageSize={20} pageSizeOptions={[20]} onPageChange={setLinePage} onPageSizeChange={() => {}} itemLabel="productos" /> : null}
      </Card>
      <Card className={`h-fit min-w-0 space-y-3 p-3 shadow-none sm:p-4 ${review ? "order-first xl:order-last" : ""}`}>
        <h3 className="font-semibold">Control del conteo</h3>
        <div role="progressbar" aria-label="Productos contados y guardados" aria-valuenow={progress.counted} aria-valuemax={Math.max(1, progress.total)} aria-valuemin={0} className="h-2 w-full overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${progress.counted / Math.max(1, progress.total) * 100}%` }} /></div>
        <p className="text-sm text-muted-foreground">{progress.counted} de {progress.total} revisados y guardados.</p>
        {draft ? <ul className="space-y-2 border-y py-3 text-sm"><li>1. Seleccionar productos del lote</li><li>2. Contar y guardar cantidades físicas</li><li className={review ? "font-semibold text-primary" : "text-muted-foreground"}>3. Revisar diferencias y confirmar</li></ul> :
          <div className="space-y-2 rounded-md border p-3 text-sm"><p><strong>{inventoryStatusLabels[count.status]}</strong> · {count.closed_at && dateLabel(count.closed_at)}</p><p className="break-words">{count.reason}</p>{count.status === "APPLIED" ? <p>{count.lines.filter(l => l.movement_id).length} ajustes asociados. Consultalos en Movimientos por referencia INV:{count.id}.</p> : <p>No se generaron ajustes.</p>}</div>}
        {draft && review ? <div className="space-y-2">
          <p className="text-sm font-semibold">Revisión de cantidades guardadas</p>
          {progress.ready ? <p className="text-sm">{progress.differences} productos con diferencias. Los iguales no generarán movimientos.</p> : <p className="text-sm text-muted-foreground">Faltan cantidades o hay referencias desactualizadas. Completá el conteo primero.</p>}
          {editEnabled ? <>
            <Label htmlFor="inventory-reason">Motivo de cierre</Label><Textarea id="inventory-reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} placeholder="Ej. Control físico del sector…" disabled={pending} />
            <Button className="w-full" disabled={pending || dirty || local.mismatch || !progress.ready || !reason.trim()} onClick={() => setConfirm("apply")}>Confirmar aplicación</Button>
          </> : null}
        </div> : draft ? <p className="rounded-md bg-muted p-3 text-sm">No se ajusta stock automáticamente. Coordiná el conteo físico con el equipo para registrar las ventas e ingresos a tiempo. Antes de aplicar se validan nuevamente los movimientos registrados.</p> : null}
        {editEnabled ? <div className="space-y-2 border-t pt-3">
          {!review ? <><Label htmlFor="inventory-cancel-reason">Motivo (si cancelás el lote)</Label><Input id="inventory-cancel-reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} disabled={pending} /></> : null}
          <Button variant="outline" className="w-full" disabled={pending || dirty || !reason.trim()} onClick={() => setConfirm("cancel")}>Cancelar borrador</Button>
        </div> : null}
      </Card>
    </div>
    <ConfirmDeleteDialog open={confirm !== null} onOpenChange={open => { if (!open) setConfirm(null); }} isPending={mutation.isPending} waitForResult tone={confirm === "apply" || confirm === "refresh" ? "neutral" : "danger"}
      title={confirm === "apply" ? "¿Aplicar el inventario físico?" : confirm === "refresh" ? "¿Actualizar referencias?" : confirm === "discard" || confirm === "leave" ? "¿Descartar cambios locales?" : "¿Cancelar este conteo?"}
      description={confirm === "apply" ? `Se crearán hasta ${progress.differences} ajustes de stock, después de comprobar que no hubo movimientos posteriores. No cambia Caja ni precios.` :
        confirm === "refresh" ? "Se borrarán únicamente las cantidades físicas de productos que cambiaron. Volvé a contarlos; no se modifica stock." : confirm === "discard" || confirm === "leave" ? "Solo se eliminarán los valores locales sin guardar. El borrador del servidor no cambia." : "Se conserva el historial del borrador cancelado, sin modificar stock."}
      confirmLabel={confirm === "apply" ? "Aplicar ajustes" : confirm === "refresh" ? "Actualizar y recontar" : confirm === "discard" || confirm === "leave" ? "Descartar valores locales" : "Cancelar conteo"} cancelLabel="Volver"
      onConfirm={() => { if (confirm === "discard" || confirm === "leave") { setStored(key, null); setLocal({ values: {}, mismatch: false, persisted: true }); setConfirm(null); if (confirm === "leave") onBack(); } else if (confirm) { setError(""); mutation.mutate(confirm); } }} />
  </div>;
}
