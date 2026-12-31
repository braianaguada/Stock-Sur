import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { RowActionButton } from "@/components/common/RowActions";
import { TableEmptyState } from "@/components/common/TableEmptyState";
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Power, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { StatusBadge } from "@/components/common/VisualSystem";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { PageContainer, PageHeader } from "@/components/ui/page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { queryKeys } from "@/lib/query-keys";
import { getErrorMessage } from "@/lib/errors";
import { buildItemDisplayMeta, buildItemDisplayName } from "@/lib/item-display";
import type { ProductComboFormLine, ProductComboLine } from "@/features/combos/types";
import { createComboFormLineState, buildComboFormFromData, buildEmptyComboForm, type ComboFormState } from "@/features/combos/lib/comboForm";
import { EMPTY_COMBO_CATALOG, parseComboCatalog } from "@/features/combos/lib/comboCatalog";
import { clearComboCreate, parseComboCreateResult, persistComboCreate, recoverComboCreate, restoreComboCreateForm } from "@/features/combos/lib/comboCreateAttempt";
import { buildComboUpsertPayload } from "@/features/combos/lib/buildComboUpsertPayload";
import { filterComboProductOptions, hasComboProductLine } from "@/features/combos/lib/comboProductSearch";

type ItemOption = {
  id: string;
  sku: string;
  name: string;
  unit: string | null;
  brand: string | null;
  model: string | null;
  attributes: string | null;
  category: string | null;
  is_active: boolean;
};

const comboMobileMedia = "(max-width: 767px)";
function subscribeComboMobile(callback: () => void) {
  const media = typeof matchMedia === "function" ? matchMedia(comboMobileMedia) : null;
  media?.addEventListener("change", callback);
  return () => media?.removeEventListener("change", callback);
}
function isComboMobile() {
  return typeof matchMedia === "function" && matchMedia(comboMobileMedia).matches;
}

export default function CombosPage() {
  const { currentCompany, user, roles, companyPermissionCodes, switchingCompany, loading } = useAuth();
  const globalAdmin = roles.includes("superadmin") || roles.includes("admin");
  const canView = globalAdmin || companyPermissionCodes.includes("stock.view");
  const canEdit = canView && (globalAdmin || companyPermissionCodes.includes("stock.edit"));
  if (!currentCompany || switchingCompany || loading || !canView) {
    return <AppLayout><PageContainer archetype="workspace" className="page-shell">
      <PageHeader title="Combos" />
      <Card><CardContent className="p-6 text-sm text-muted-foreground" role="status">
        {switchingCompany || loading ? "Cargando empresa…" : "No tenés permiso para consultar el catálogo de combos de esta empresa."}
      </CardContent></Card>
    </PageContainer></AppLayout>;
  }
  return <CombosWorkspace key={currentCompany.id + ":" + (user?.id ?? "") + ":" + canEdit} canEdit={canEdit} />;
}

function CombosWorkspace({ canEdit }: { canEdit: boolean }) {
  const { currentCompany, user } = useAuth();
  const mobileEditor = useSyncExternalStore(subscribeComboMobile, isComboMobile, () => false);
  const { toast } = useToast();
  const qc = useQueryClient();
  const [creationRecovery] = useState(() => recoverComboCreate(currentCompany?.id ?? "", user?.id ?? ""));
  const [pendingCreation, setPendingCreation] = useState(creationRecovery.attempt);
  const pendingCreationRef = useRef(creationRecovery.attempt);
  const saveClickLock = useRef(false);
  const [search, setSearch] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const deferredProductSearch = useDeferredValue(productSearch);
  const [selectedComboId, setSelectedComboId] = useState<string | null>(null);
  const [formMode, setFormMode] = useState<"create" | "edit">(creationRecovery.attempt ? "create" : "edit");
  const [formLoadedForComboId, setFormLoadedForComboId] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [form, setForm] = useState<ComboFormState>(() => creationRecovery.attempt ? restoreComboCreateForm(creationRecovery.attempt) : buildEmptyComboForm());
  const editorRef = useRef<HTMLDivElement>(null);
  const catalogRef = useRef<HTMLDivElement>(null);
  const focusEditor = () => requestAnimationFrame(() => { editorRef.current?.focus({ preventScroll: true }); editorRef.current?.scrollIntoView?.({ block: "nearest" }); });
  const [pendingSelection, setPendingSelection] = useState<string | "new" | "reload" | null>(null);

  const {
    data: catalog = EMPTY_COMBO_CATALOG, isLoading: combosLoading,
    isFetching: combosFetching, isError: combosError, refetch: retryCombos,
  } = useQuery({
    queryKey: [...queryKeys.combos.list(currentCompany?.id ?? null), "inventory", user?.id],
    enabled: Boolean(currentCompany?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_product_combo_catalog_v2", {
        p_company_id: currentCompany!.id, p_include_inactive: true,
      });
      if (error) throw error;
      return parseComboCatalog(data, currentCompany!.id);
    },
  });
  const { combos, lines } = catalog;

  const { data: items = [], isLoading: itemsLoading, isError: itemsError, refetch: retryItems } = useQuery({
    queryKey: ["combos", "items", currentCompany?.id ?? null, user?.id],
    enabled: Boolean(currentCompany?.id),
    queryFn: () => fetchAllPages(() => supabase
      .from("items")
      .select("id, sku, name, unit, brand, model, attributes, category, is_active")
      .eq("company_id", currentCompany!.id)
      .order("name").order("id"), 200) as Promise<ItemOption[]>,
  });

  const linesByComboId = useMemo(() => {
    const map = new Map<string, ProductComboLine[]>();
    for (const line of lines) {
      const current = map.get(line.combo_id) ?? [];
      current.push(line);
      map.set(line.combo_id, current);
    }
    return map;
  }, [lines]);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  useEffect(() => {
    if (formMode === "create") return;
    if (selectedComboId || combos.length === 0) return;
    setSelectedComboId(combos[0].id);
  }, [combos, formMode, selectedComboId]);

  useEffect(() => {
    if (formMode === "create") {
      return;
    }

    if (!selectedComboId) {
      setFormLoadedForComboId(null);
      return;
    }

    if (combosLoading || combosFetching || combosError) return;
    if (isDirty && formLoadedForComboId === selectedComboId) return;
    const combo = combos.find((entry) => entry.id === selectedComboId);
    if (!combo) return;
    if (formLoadedForComboId === selectedComboId && form.expectedUpdatedAt === combo.updated_at) return;
    setForm(buildComboFormFromData(combo, linesByComboId.get(selectedComboId) ?? []));
    setFormLoadedForComboId(selectedComboId);
    setIsDirty(false);
  }, [combos, form.expectedUpdatedAt, formLoadedForComboId, formMode, isDirty, linesByComboId, combosLoading, combosFetching, combosError, selectedComboId]);

  const selectedCombo = combos.find(combo => combo.id === selectedComboId);
  const snapshotReady = !combosLoading && !combosFetching && !combosError
    && (formMode === "create" || Boolean(selectedCombo && form.id === selectedComboId && formLoadedForComboId === selectedComboId));
  const staleDraft = isDirty && formMode === "edit" && snapshotReady && selectedCombo?.updated_at !== form.expectedUpdatedAt;

  const filteredProductResults = useMemo(() => {
    const query = deferredProductSearch.trim();
    return filterComboProductOptions(items, query);
  }, [deferredProductSearch, items]);

  const comboSummaries = useMemo(() => {
    const summaryById = new Map<string, ProductComboLine[]>();
    for (const combo of combos) {
      summaryById.set(combo.id, linesByComboId.get(combo.id) ?? []);
    }

    if (formMode === "edit" && selectedComboId && form.id === selectedComboId) {
      summaryById.set(
        selectedComboId,
        form.lines
          .filter((line) => line.item_id)
          .map((line, index) => ({
            id: line.clientId,
            combo_id: selectedComboId,
            item_id: line.item_id,
            quantity: Number(line.quantity),
            line_order: index + 1,
            notes: line.notes || null,
            created_at: "",
          })),
      );
    }

    return combos.map((combo) => ({
      combo,
      lines: summaryById.get(combo.id) ?? [],
    }));
  }, [combos, form.id, form.lines, formMode, linesByComboId, selectedComboId]);

  const saveMutation = useMutation({
    mutationFn: async (cancelIfMissing: boolean) => {
      if (!currentCompany?.id || !canEdit || !user?.id) throw new Error("No tenés permiso para guardar este combo.");
      let attempt = pendingCreationRef.current;
      if (!attempt) {
        if (cancelIfMissing || !snapshotReady || staleDraft) throw new Error("No se puede guardar esta versión del combo. Volvé a cargarlo.");
        const normalizedLines = form.lines
          .map(({ clientId: _clientId, ...line }, index) => ({ ...line, line_order: index + 1 }))
          .filter((line) => line.item_id);
        if (!form.name.trim()) throw new Error("El combo necesita un nombre");
        if (normalizedLines.length === 0) throw new Error("El combo necesita al menos un producto");
        if (normalizedLines.some((line) => !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0)) throw new Error("Las cantidades deben ser mayores a cero");
        if (new Set(normalizedLines.map((line) => line.item_id)).size !== normalizedLines.length) throw new Error("No se permiten productos duplicados en el combo");
        const payload = buildComboUpsertPayload({
          companyId: currentCompany.id, comboId: form.id, name: form.name, description: form.description,
          isActive: form.is_active, lines: normalizedLines, expectedUpdatedAt: form.expectedUpdatedAt, expectedLineIds: form.expectedLineIds,
        });
        if (form.id) {
          const { data, error } = await supabase.rpc("upsert_product_combo_with_lines_v2", payload);
          if (error) throw error;
          if (typeof data !== "string" || !data) throw new Error("No se pudo confirmar la edición del combo.");
          return data;
        }
        if (creationRecovery.broken) throw new Error("No se pudo recuperar una creación anterior. No vamos a crear otro combo.");
        // Store the immutable payload and UUID before the first request.
        attempt = persistComboCreate(payload, user.id);
        pendingCreationRef.current = attempt;
        setPendingCreation(attempt);
        setIsDirty(false);
      }
      if (attempt.actorId !== user.id || attempt.payload.p_company_id !== currentCompany.id) throw new Error("La solicitud no corresponde a la empresa o usuario actual.");
      const { data, error } = await supabase.rpc("create_product_combo_atomic_v3", {
        ...attempt.payload, p_cancel_if_missing: cancelIfMissing,
      });
      if (error) throw error;
      const result = parseComboCreateResult(data);
      clearComboCreate(attempt);
      pendingCreationRef.current = null;
      setPendingCreation(null);
      return result.comboId;
    },
    onSuccess: async (comboId) => {
      if (comboId === null) {
        setIsDirty(true);
        toast({ title: "Intento cancelado", description: "No se creó otro combo. Podés revisar los datos y volver a guardar." });
        return;
      }
      await qc.invalidateQueries({ queryKey: queryKeys.combos.all() });
      await qc.invalidateQueries({ queryKey: queryKeys.combos.linesAll() });
      setSelectedComboId(comboId);
      setFormMode("edit");
      setFormLoadedForComboId(null);
      setIsDirty(false);
      toast({ title: "Combo guardado", description: "Los cambios quedaron registrados." });
    },
    onError: (error) => {
      void qc.invalidateQueries({ queryKey: queryKeys.combos.all() });
      toast({ title: pendingCreationRef.current ? "Creación pendiente de confirmación" : "No se pudo guardar", description: getErrorMessage(error), variant: "destructive" });
    },
    onSettled: () => { saveClickLock.current = false; },
  });
  const submitCombo = (cancelIfMissing: boolean) => {
    if (saveClickLock.current) return;
    saveClickLock.current = true;
    saveMutation.mutate(cancelIfMissing);
  };

  const toggleActiveMutation = useMutation({
    mutationFn: async ({ comboId, nextValue }: { comboId: string; nextValue: boolean }) => {
      const combo = combos.find(row => row.id === comboId);
      if (!currentCompany?.id || !canEdit || combosLoading || combosFetching || combosError || !combo) throw new Error("No se pudo confirmar el estado del combo.");
      const { error } = await supabase.rpc("set_product_combo_active_v2", {
        p_company_id: currentCompany.id, p_combo_id: comboId, p_is_active: nextValue, p_expected_updated_at: combo.updated_at,
      });
      if (error) throw error;
    },
    onSuccess: async (_, { comboId, nextValue }) => {
      await qc.invalidateQueries({ queryKey: queryKeys.combos.all() });
      setForm(previous => previous.id === comboId ? { ...previous, is_active: nextValue } : previous);
      toast({ title: nextValue ? "Combo activado" : "Combo desactivado" });
    },
    onError: (error) => {
      void qc.invalidateQueries({ queryKey: queryKeys.combos.all() });
      toast({ title: "No se pudo cambiar el estado", description: getErrorMessage(error), variant: "destructive" });
    },
  });

  useNavigationRisk({ dirty: isDirty, busy: saveMutation.isPending || toggleActiveMutation.isPending, protectReload: true });
  const busy = saveMutation.isPending || toggleActiveMutation.isPending;
  const editingDisabled = !canEdit || !snapshotReady || busy || staleDraft || Boolean(pendingCreation);
  const reloadVersion = () => {
    setIsDirty(false);
    setFormLoadedForComboId(null);
    void retryCombos();
  };

  const updateLine = (index: number, patch: Partial<ProductComboFormLine>) => {
    setIsDirty(true);
    setForm((previous) => ({
      ...previous,
      lines: previous.lines.map((line, lineIndex) => (lineIndex === index ? { ...line, ...patch } : line)),
    }));
  };

  const addProductToCombo = (itemId: string) => {
    if (hasComboProductLine(form.lines, itemId)) {
      toast({ title: "El producto ya está en el combo", description: "Editá la cantidad en la línea existente." });
      return;
    }
    setIsDirty(true);
    setForm((previous) => ({
      ...previous,
      lines: [
        ...previous.lines.filter((line) => line.item_id),
        createComboFormLineState({ item_id: itemId, quantity: 1, notes: "", line_order: previous.lines.length + 1 }),
      ],
    }));
    setProductSearch("");
  };

  const removeLine = (index: number) => {
    setIsDirty(true);
    setForm((previous) => ({
      ...previous,
      lines: previous.lines.filter((_, lineIndex) => lineIndex !== index),
    }));
  };

  const applyNewComboSelection = () => {
    setSelectedComboId(null);
    setFormMode("create");
    setFormLoadedForComboId(null);
    setIsDirty(false);
    setForm(buildEmptyComboForm());
  };

  const applyExistingComboSelection = (comboId: string) => {
    if (selectedComboId === comboId && formMode === "edit") return;
    setFormMode("edit");
    setSelectedComboId(comboId);
    setFormLoadedForComboId(null);
    setIsDirty(false);
  };

  const requestSelection = (selection: string | "new") => {
    if (busy || pendingCreation || (selection === "new" && (!canEdit || creationRecovery.broken))) return;
    if (selection === "new" && formMode === "create" && !isDirty) { focusEditor(); return; }
    if (selection === selectedComboId && formMode === "edit") { focusEditor(); return; }
    if (isDirty) {
      setPendingSelection(selection);
      return;
    }
    if (selection === "new") applyNewComboSelection();
    else applyExistingComboSelection(selection);
    focusEditor();
  };

  const confirmSelection = () => {
    if (!pendingSelection) return;
    if (pendingSelection === "reload") reloadVersion();
    else if (pendingSelection === "new") applyNewComboSelection();
    else applyExistingComboSelection(pendingSelection);
    setPendingSelection(null);
    focusEditor();
  };

  const visibleComboSummaries = comboSummaries.filter(({ combo, lines: comboLines }) => {
    if (!search.trim()) return true;
    const lineText = comboLines
      .map((line) => {
        const item = itemsById.get(line.item_id);
        return [item?.name ?? "", item?.sku ?? "", line.notes ?? ""].join(" ");
      })
      .join(" ");
    return [combo.name, lineText].join(" ").toLowerCase().includes(search.trim().toLowerCase());
  });

  const activeComboCount = combos.filter((combo) => combo.is_active).length;
  const emptyLinesTitle = snapshotReady ? "Todavía no agregaste productos al combo" : "Seleccioná un combo para consultar su composición";
  const renderLineIdentity = (line: ProductComboFormLine) => {
    const item = itemsById.get(line.item_id);
    return <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 text-sm font-medium leading-5 break-words">{item ? buildItemDisplayName(item) : "Producto no encontrado"}</span>
        {item && !item.is_active && <StatusBadge tone="muted">Inactivo</StatusBadge>}
      </div>
      {item && <div className="text-xs text-muted-foreground break-words">
        {buildItemDisplayMeta(item) || "Sin identificadores"}{" | "}{item.category || "Sin categoría"}
      </div>}
      {line.notes && <div className="text-xs text-muted-foreground break-words">{line.notes}</div>}
    </div>;
  };
  const renderLineQuantity = (line: ProductComboFormLine, index: number) => (
    <Input className="h-11 w-full md:h-10 md:w-24" type="number"
      aria-label={"Cantidad de producto " + (index + 1)} disabled={editingDisabled} min={0.001} step="any"
      value={line.quantity} onChange={(event) => updateLine(index, { quantity: Number(event.target.value) || 0 })} />
  );
  const renderRemoveLine = (index: number) => (
    <RowActionButton disabled={editingDisabled} tone="danger" label={"Quitar producto " + (index + 1)} onClick={() => removeLine(index)}>
      <Trash2 className="h-4 w-4" />
    </RowActionButton>
  );

  return (
    <AppLayout>
      <PageContainer archetype="workspace" className="page-shell domain-inventory">
      <PageHeader title="Combos" meta={combosError || combosLoading ? undefined : <span className="text-sm text-muted-foreground tabular-nums">{activeComboCount} combo{activeComboCount === 1 ? "" : "s"} activo{activeComboCount === 1 ? "" : "s"}</span>} actions={canEdit ? <Button type="button" disabled={busy || combosLoading || combosFetching || combosError || Boolean(pendingCreation) || creationRecovery.broken} onClick={() => requestSelection("new")}><Plus /> Nuevo combo</Button> : undefined} />
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
        <Card ref={catalogRef} tabIndex={-1} aria-label="Catálogo de combos" className="overflow-hidden border-border/70 shadow-none xl:sticky xl:top-[4.5rem]">
          <CardHeader className="space-y-2 border-b p-3 sm:p-4">
            <CardTitle className="text-base">Catálogo</CardTitle>
            <div className="relative"><ClearableSearchInput aria-label="Buscar combos" placeholder="Buscar combo o producto…" value={search} onValueChange={setSearch} /></div>
          </CardHeader>

          <CardContent className="max-h-[min(38dvh,20rem)] space-y-2 overflow-y-auto p-3 xl:max-h-[calc(100dvh-16rem)]">
            {combosError ? <div role="alert" className="space-y-2 rounded-lg border p-3 text-sm"><p>No se pudo cargar el catálogo de combos.</p><Button variant="outline" onClick={() => { void retryCombos(); }}>Reintentar</Button></div> : combosLoading ? (
              <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Cargando combos...
              </div>
            ) : combos.length === 0 ? (
              <div className="rounded-lg border border-dashed px-4 py-8 text-sm text-muted-foreground">
                No hay combos.
              </div>
            ) : visibleComboSummaries.length === 0 ? (
              <div className="rounded-lg border border-dashed px-4 py-8 text-sm text-muted-foreground">
                No encontramos combos ni productos que coincidan con la búsqueda.
              </div>
            ) : (
              visibleComboSummaries.map(({ combo, lines: comboLines }) => (
                <div
                    key={combo.id}
                    className={`rounded-lg border p-3 transition-colors ${selectedComboId === combo.id && formMode === "edit" ? "border-primary bg-primary/5 shadow-sm" : "border-border/60 bg-background hover:border-border"}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button type="button" disabled={Boolean(pendingCreation) || busy} onClick={() => requestSelection(combo.id)} className="min-w-0 flex-1 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                        <span className="block break-words font-medium">{combo.name}</span>
                        <span className="block text-sm text-muted-foreground">
                          {comboLines.length} producto{comboLines.length === 1 ? "" : "s"}
                        </span>
                      </button>
                      <div className="flex flex-col items-end gap-2">
                        <StatusBadge tone={combo.is_active ? "success" : "muted"}>{combo.is_active ? "Activo" : "Inactivo"}</StatusBadge>
                        {canEdit ? <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-11 px-2 md:h-9"
                          disabled={busy || combosFetching || Boolean(pendingCreation) || (isDirty && form.id === combo.id)}
                          onClick={() => toggleActiveMutation.mutate({ comboId: combo.id, nextValue: !combo.is_active })}
                        >
                          {combo.is_active ? "Desactivar" : "Activar"}
                        </Button> : null}
                      </div>
                    </div>
                    <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                      {comboLines.slice(0, 3).map((line) => {
                        const item = itemsById.get(line.item_id);
                        return (
                          <div key={line.id} className="break-words tabular-nums">
                            {item?.name ?? "Producto"} x {line.quantity}
                          </div>
                        );
                      })}
                      {comboLines.length > 3 ? <div className="text-xs text-muted-foreground">y {comboLines.length - 3} más</div> : null}
                    </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card ref={editorRef} tabIndex={-1} aria-label="Editor de combo" className="min-w-0 overflow-hidden border-border/70 shadow-none">
          <CardHeader className="flex flex-col gap-3 border-b p-3 sm:flex-row sm:items-start sm:justify-between sm:p-4">
            <div>
              <Button type="button" variant="ghost" className="xl:hidden" onClick={() => { catalogRef.current?.focus({ preventScroll: true }); catalogRef.current?.scrollIntoView?.({ block: "start" }); }}>Volver al catálogo</Button>
              <CardTitle>{form.id ? (canEdit ? "Editar combo" : "Detalle del combo") : (canEdit && formMode === "create" ? "Nuevo combo" : "Seleccioná un combo")}</CardTitle>
            </div>
            {form.id ? (
              <div className="flex flex-wrap items-center gap-2">
                {isDirty ? <StatusBadge tone="warning">Cambios sin guardar</StatusBadge> : null}
                <StatusBadge tone={form.is_active ? "success" : "muted"}>{form.is_active ? "Activo" : "Inactivo"}</StatusBadge>
                {canEdit ? <Button
                  type="button"
                  variant="outline"
                  disabled={editingDisabled}
                  onClick={() => {
                    setIsDirty(true);
                    setForm((previous) => ({ ...previous, is_active: !previous.is_active }));
                  }}
                >
                  <Power className="mr-2 h-4 w-4" />
                  {form.is_active ? "Desactivar" : "Activar"}
                </Button> : null}
              </div>
            ) : null}
          </CardHeader>

          <CardContent className="space-y-5 p-4 sm:p-6">
            {pendingCreation && <div role="alert" className="space-y-3 rounded-lg border border-warning/50 p-3 text-sm">
              <strong>Creación pendiente de confirmación</strong>
              <p>El intento quedó guardado en este navegador. Reintentá la misma solicitud sin duplicar el combo. Si elegís cancelar, primero se verifica si ya quedó creado; un combo guardado nunca se elimina.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={!canEdit || busy} onClick={() => submitCombo(false)}>Verificar / reintentar</Button>
                <Button type="button" variant="outline" disabled={!canEdit || busy} onClick={() => submitCombo(true)}>Verificar y cancelar intento</Button>
              </div>
            </div>}
            {creationRecovery.broken && <div role="alert" className="text-sm text-destructive">No se pudo recuperar un intento de creación anterior. No se permiten nuevas creaciones desde este navegador hasta revisar el estado.</div>}
            {!canEdit && <div role="status" className="text-sm text-muted-foreground">Solo lectura. Podés consultar el catálogo, pero no modificarlo.</div>}
            {staleDraft && <div role="alert" className="space-y-2 rounded-lg border border-warning/50 p-3 text-sm">El combo fue modificado desde que lo abriste. Tus cambios siguen en este formulario; volvé a cargar la versión actual antes de editar.
              <div><Button type="button" variant="outline" onClick={() => setPendingSelection("reload")}>Recargar versión</Button></div>
            </div>}
            {combosError && <div role="alert" className="text-sm text-destructive">La versión del catálogo no se pudo confirmar. No se pueden guardar cambios.</div>}
            <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="combo-name">Nombre *</Label>
              <Input id="combo-name" disabled={editingDisabled} value={form.name} onChange={(event) => {
                setIsDirty(true);
                setForm((previous) => ({ ...previous, name: event.target.value }));
              }} placeholder="Kit aire acondicionado 1/4 - 1/2" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="combo-state">Estado</Label>
              <Select disabled={editingDisabled} value={form.is_active ? "active" : "inactive"} onValueChange={(value) => {
                setIsDirty(true);
                setForm((previous) => ({ ...previous, is_active: value === "active" }));
              }}>
                <SelectTrigger id="combo-state"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Activo</SelectItem>
                  <SelectItem value="inactive">Inactivo</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="combo-description">Descripción (opcional)</Label>
              <Textarea id="combo-description" className="min-h-16" disabled={editingDisabled} value={form.description} onChange={(event) => {
                setIsDirty(true);
                setForm(previous => ({ ...previous, description: event.target.value }));
              }} placeholder="Para qué sirve el combo" />
            </div>
          </div>

          <div className="space-y-3 rounded-xl border bg-muted/10 p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-medium">Productos del combo</div>
              </div>
            </div>

            {itemsError ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">No se pudieron cargar los productos.<Button type="button" variant="outline" onClick={() => void retryItems()}>Reintentar</Button></div> : itemsLoading ? (
              <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Cargando productos...
              </div>
            ) : null}

            {canEdit && <div className="space-y-3 rounded-lg border bg-background p-3">
              <div className="min-w-0"><ClearableSearchInput aria-label="Buscar productos del combo" value={productSearch} onValueChange={setProductSearch} placeholder="SKU, nombre o marca…" /></div>
              {productSearch.trim() ? (
                <div className="space-y-2">
                  {filteredProductResults.length === 0 ? (
                    <div className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">No hay productos activos para esa búsqueda.</div>
                  ) : filteredProductResults.map((item) => (
                    <div key={item.id} className="flex flex-col gap-3 rounded-lg border border-border/60 px-3 py-3 md:flex-row md:items-center md:justify-between">
                      <div className="min-w-0">
                        <div className="text-sm font-medium break-words">{buildItemDisplayName(item)}</div>
                        <div className="text-xs text-muted-foreground break-words">
                          {buildItemDisplayMeta(item) || "Sin identificadores"}
                          {" | "}
                          {item.category || "Sin categoría"}
                          {" | Unidad: "}
                          {item.unit || "Sin unidad"}
                        </div>
                      </div>
                      <Button type="button" size="sm" disabled={editingDisabled} onClick={() => addProductToCombo(item.id)}>
                        <Plus className="mr-2 h-4 w-4" />
                        Agregar
                      </Button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>}

            {mobileEditor ? (
              <div className="space-y-2" aria-label="Productos del combo">
                {!form.lines.some(line => line.item_id) ? (
                  <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{emptyLinesTitle}</p>
                ) : form.lines.map((line, index) => line.item_id ? (
                  <div key={line.clientId} className="rounded-lg border bg-background p-3 space-y-3" data-combo-mobile-line>
                    {renderLineIdentity(line)}
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-3">
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs font-medium text-muted-foreground">Cantidad</p>
                        {renderLineQuantity(line, index)}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs font-medium text-muted-foreground">Unidad</p>
                        <div className="flex h-11 items-center text-sm break-words">{itemsById.get(line.item_id)?.unit || "Sin unidad"}</div>
                      </div>
                      {canEdit && renderRemoveLine(index)}
                    </div>
                  </div>
                ) : null)}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border bg-background">
                <Table tableId="combo-editor-lines" pattern="editor">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Producto</TableHead>
                      <TableHead className="w-32">Cantidad</TableHead>
                      <TableHead className="w-20">Unidad</TableHead>
                      {canEdit && <TableHead className="text-right">Acciones</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!form.lines.some(line => line.item_id) ? (
                      <TableEmptyState colSpan={canEdit ? 4 : 3} title={emptyLinesTitle} />
                    ) : form.lines.map((line, index) => line.item_id ? (
                      <TableRow key={line.clientId}>
                        <TableCell className="py-3">{renderLineIdentity(line)}</TableCell>
                        <TableCell className="py-3 align-middle">{renderLineQuantity(line, index)}</TableCell>
                        <TableCell className="py-3 text-sm align-middle">{itemsById.get(line.item_id)?.unit || "Sin unidad"}</TableCell>
                        {canEdit && <TableCell className="py-3 text-right align-middle">{renderRemoveLine(index)}</TableCell>}
                      </TableRow>
                    ) : null)}
                  </TableBody>
                </Table>
              </div>
            )}
            </div>

            {canEdit && <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="outline" disabled={busy || combosError || combosFetching || Boolean(pendingCreation) || creationRecovery.broken} onClick={() => requestSelection("new")}>
                Limpiar
              </Button>
              <Button type="button" onClick={() => submitCombo(false)} disabled={editingDisabled || (formMode === "create" && creationRecovery.broken) || itemsError || itemsLoading || !form.name.trim() || !form.lines.some(line => line.item_id) || form.lines.some(line => line.item_id && (!Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0))}>
                {saveMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Guardar combo
              </Button>
            </div>}
          </CardContent>
        </Card>
      </div>
      </PageContainer>

      <AlertDialog open={Boolean(pendingSelection)} onOpenChange={(open) => { if (!open) setPendingSelection(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Descartar cambios sin guardar?</AlertDialogTitle>
            <AlertDialogDescription>
              Los cambios realizados en este combo se perderán. Esta acción no modifica la versión guardada.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Seguir editando</AlertDialogCancel>
            <AlertDialogAction onClick={confirmSelection}>Descartar cambios</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
