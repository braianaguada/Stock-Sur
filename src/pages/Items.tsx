import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { normalizeSaleUnit } from "@/lib/stock-quantity";
import { useDeferredValue, useEffect, useMemo, useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { VisibilityState } from "@tanstack/react-table";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { useToast } from "@/hooks/use-toast";
import { isOneOf, isShortCatalogSearch, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { PackageX, Plus } from "lucide-react";
import { cleanText, normalizeAlias } from "@/lib/clean";
import { deleteByStrategy } from "@/lib/deleteStrategy";
import { invalidateItemQueries, invalidatePricingQueries, invalidateStockQueries } from "@/lib/invalidate";
import { queryKeys } from "@/lib/query-keys";
import { catalogPageKey, fetchCatalogPage } from "@/features/items/catalog-page";
import { type Item, type ItemAlias, type ItemOperationalMeta } from "@/features/items/types";
import { createDuplicateItemForm, createItemForm, hydrateItemCreationForm, productDetailsPayload } from "@/features/items/form";
import { validateItemCode } from "@/features/items/utils";
import { PageContainer, PageHeader } from "@/components/ui/page";
import { Card } from "@/components/ui/card";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { ItemOperationsDialog } from "@/features/items/components/ItemOperationsDialog";
import { InitialOperationsFields } from "@/features/items/components/InitialOperationsFields";
import { loadItemCreationAttempt, saveCompleteItem } from "@/features/items/complete-item";
import { ItemFormDialog } from "@/features/items/components/ItemFormDialog";
import { ItemNormalizationPanel } from "@/features/items/components/ItemNormalizationPanel";
import {
  ItemsDataTable,
  type ItemSortField,
  type SortDirection,
} from "@/features/items/components/ItemsDataTable";
import { catalogOperationalMeta } from "@/features/items/item-operations";
import { cn } from "@/lib/utils";
import { ItemsListFilters } from "@/features/items/components/ItemsListFilters";
import { CountBadge, MetricCard, MetricGrid } from "@/components/common/VisualSystem";

const PAGE_SIZE_OPTIONS = [10, 50, 100, 200] as const;
const NEW_ITEM_DRAFT_KEY = "items:new-item-draft";
const ITEM_TABLE_COLUMNS_KEY = "items:table-columns";

const DEFAULT_ITEM_COLUMN_VISIBILITY: VisibilityState = {
  sku: true,
  name: true,
  stock: true,
  base_cost: true,
  main_price: true,
  margin_pct: true,
  supplier: false,
  brand: true,
  model: false,
  attributes: false,
  category: false,
  unit: true,
  demand_profile: false,
  actions: true,
  select: true,
};
const ITEM_COLUMN_OPTIONS: Array<{ id: keyof typeof DEFAULT_ITEM_COLUMN_VISIBILITY; label: string; hideable?: boolean }> = [
  { id: "sku", label: "SKU", hideable: false },
  { id: "name", label: "Nombre", hideable: false },
  { id: "stock", label: "Stock" },
  { id: "base_cost", label: "Costo base" },
  { id: "main_price", label: "Precio de venta" },
  { id: "margin_pct", label: "Margen" },
  { id: "supplier", label: "Proveedor" },
  { id: "brand", label: "Marca" },
  { id: "model", label: "Modelo" },
  { id: "attributes", label: "Atributos" },
  { id: "category", label: "Categoría" },
  { id: "unit", label: "Unidad" },
  { id: "demand_profile", label: "Demanda" },
];

export default function ItemsPage() {
  const { currentCompany, user, companyPermissionCodes, roles, companyRoleCodes } = useAuth();
  const hasPermission = (code: string) => roles.includes("superadmin") || roles.includes("admin") || companyRoleCodes.includes("admin") || companyPermissionCodes.includes(code);
  const canManageCatalog = Boolean(currentCompany && hasPermission("stock.edit"));
  const { settings: companySettings } = useCompanyBrand();
  const preferences = tablePreferenceScope("items", currentCompany?.id, user?.id);
  const [search, setSearch] = useScopedTablePreference(preferences, "search", "", isShortCatalogSearch);
  const deferredScope = useDeferredValue(useMemo(() => ({ preferences, search }), [preferences, search]));
  const deferredSearch = deferredScope.preferences === preferences ? deferredScope.search : search;
  const trimmedSearch = deferredSearch.trim();
  const [statusFilter, setStatusFilter] = useScopedTablePreference(preferences, "status", "active", isOneOf(["active", "inactive", "all"] as const));
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [supplierFilter, setSupplierFilter] = useState<string>("all");
  const [stockFilter, setStockFilter] = useScopedTablePreference(preferences, "stock", "all", isOneOf(["all", "in_stock", "no_stock"] as const));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [operationsItem, setOperationsItem] = useState<{ companyId: string; item: Item } | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [bulkAction, setBulkAction] = useState<"demand" | "deactivate" | null>(null);
  const [itemToDelete, setItemToDelete] = useState<Item | null>(null);
  const [aliasToDelete, setAliasToDelete] = useState<ItemAlias | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useScopedTablePreference(preferences, "page-size", 10, isOneOf(PAGE_SIZE_OPTIONS));
  const [sortBy, setSortBy] = useScopedTablePreference<ItemSortField>(preferences, "sort-by", "name", isOneOf(["sku", "name", "supplier", "brand", "model", "attributes", "category", "is_active", "created_at", "stock"] as const));
  const [sortDirection, setSortDirection] = useScopedTablePreference<SortDirection>(preferences, "sort-direction", "asc", isOneOf(["asc", "desc"] as const));
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(DEFAULT_ITEM_COLUMN_VISIBILITY);
  const [columnsHydratedKey, setColumnsHydratedKey] = useState<string | null>(null);
  const [draftHydratedKey, setDraftHydratedKey] = useState<string | null>(null);
  const [form, setForm] = useState(createItemForm);
  const duplicatingSourceSku = form.duplicate_source_sku || null;
  const [aliasSupplierId, setAliasSupplierId] = useState("");
  const [newAlias, setNewAlias] = useState("");
  const [isSupplierCode, setIsSupplierCode] = useState(false);
  const [normalizationOpen, setNormalizationOpen] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [bulkDemandProfile, setBulkDemandProfile] = useState<Item["demand_profile"]>("LOW");
  const { toast } = useToast();
  const qc = useQueryClient();
  const aliasQueryKey = queryKeys.items.aliases(currentCompany?.id ?? null, editingItem?.id);
  const newItemDraftStorageKey = currentCompany && user
    ? `${NEW_ITEM_DRAFT_KEY}:${user.id}:${currentCompany.id}`
    : null;
  const attemptKey = newItemDraftStorageKey ? newItemDraftStorageKey+"::pending-operation" : null;
  const activeScope = useRef(newItemDraftStorageKey);
  const runningSave = useRef(false);
  activeScope.current = newItemDraftStorageKey;
  const itemTableColumnsStorageKey = currentCompany && user ? `${ITEM_TABLE_COLUMNS_KEY}:${user.id}:${currentCompany.id}` : null;
  const priceRoundingConfig = useMemo(() => ({
    enabled: companySettings.price_rounding_enabled,
    increment: companySettings.price_rounding_increment,
  }), [companySettings.price_rounding_enabled, companySettings.price_rounding_increment]);

  useEffect(() => {
    setPage(1);
  }, [currentCompany?.id, trimmedSearch, categoryFilter, supplierFilter, statusFilter, stockFilter, pageSize, sortBy, sortDirection]);

  useEffect(() => {
    setDraftHydratedKey(null);
    setDialogOpen(false);
    setEditingItem(null);
    setOperationsItem(null);
    setNormalizationOpen(false);
    setDiscardOpen(false);
    setBulkAction(null);
    if (!newItemDraftStorageKey) return;
    try {
      const pending = loadItemCreationAttempt(attemptKey);
      if (pending) {
        setForm(hydrateItemCreationForm(pending.form, true));
        setDialogOpen(true);
        setDraftHydratedKey(newItemDraftStorageKey);
        return;
      }
    } catch { /* A corrupt receipt will be surfaced at the next save. */ }
    const raw = sessionStorage.getItem(newItemDraftStorageKey);
    if (raw) {
      try {
        const draft = JSON.parse(raw) as { open?: boolean; form?: typeof form };
        if (draft.form) setForm({ ...hydrateItemCreationForm(draft.form), initial_operation_id: draft.form.initial_operation_id || crypto.randomUUID() });
        if (draft.open) setDialogOpen(true);
      } catch {
        sessionStorage.removeItem(newItemDraftStorageKey);
      }
    }
    setDraftHydratedKey(newItemDraftStorageKey);
  }, [newItemDraftStorageKey, attemptKey]);

  useEffect(() => {
    if (!newItemDraftStorageKey || draftHydratedKey !== newItemDraftStorageKey || editingItem) return;
    if (!dialogOpen) return;
    sessionStorage.setItem(
      newItemDraftStorageKey,
      JSON.stringify({ open: true, form }),
    );
  }, [dialogOpen, draftHydratedKey, editingItem, form, newItemDraftStorageKey]);

  useEffect(() => {
    setColumnsHydratedKey(null);
    let next = DEFAULT_ITEM_COLUMN_VISIBILITY;
    if (itemTableColumnsStorageKey) {
      try {
        const raw = localStorage.getItem(itemTableColumnsStorageKey);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            const known = Object.entries(parsed).filter(([key, value]) => key in DEFAULT_ITEM_COLUMN_VISIBILITY && typeof value === "boolean");
            next = { ...DEFAULT_ITEM_COLUMN_VISIBILITY, ...Object.fromEntries(known), actions: true, select: true, sku: true, name: true };
          }
        }
      } catch { /* Optional table preference must not prevent loading items. */ }
    }
    setColumnVisibility(next);
    setColumnsHydratedKey(itemTableColumnsStorageKey);
  }, [itemTableColumnsStorageKey]);

  useEffect(() => {
    if (!itemTableColumnsStorageKey || columnsHydratedKey !== itemTableColumnsStorageKey) return;
    try {
      localStorage.setItem(itemTableColumnsStorageKey, JSON.stringify({ ...columnVisibility, actions: true, select: true, sku: true, name: true }));
    } catch { /* optional local preference */ }
  }, [columnVisibility, columnsHydratedKey, itemTableColumnsStorageKey]);

  const catalogFilters = {
    search: trimmedSearch, status: statusFilter, category: categoryFilter,
    supplier: supplierFilter, stock: stockFilter, sort: sortBy, direction: sortDirection, page, pageSize,
  };
  const itemsQuery = useQuery({
    queryKey: catalogPageKey(currentCompany?.id ?? null, catalogFilters),
    enabled: Boolean(currentCompany),
    queryFn: () => fetchCatalogPage(currentCompany!.id, catalogFilters),
  });
  useEffect(() => {
    if (itemsQuery.data && itemsQuery.data.page !== page) setPage(itemsQuery.data.page);
  }, [itemsQuery.data, page]);
  useEffect(() => {
    setSelectedItemIds([]);
  }, [currentCompany?.id, page, pageSize, trimmedSearch, statusFilter, categoryFilter, supplierFilter, stockFilter]);
  const stockByItemId = useMemo(() => new Map((itemsQuery.data?.items ?? []).map(item => [item.id, item.stock])), [itemsQuery.data]);
  const operationalMetaByItemId = useMemo(() => {
    const map = new Map<string, ItemOperationalMeta>();
    for (const item of itemsQuery.data?.items ?? []) {
      map.set(item.id, catalogOperationalMeta(item, priceRoundingConfig));
    }
    return map;
  }, [itemsQuery.data, priceRoundingConfig]);
  const stockStats = itemsQuery.data?.stats;

  const hasActiveFilters = search.trim().length > 0
    || statusFilter !== "active"
    || stockFilter !== "all"
    || categoryFilter !== "all"
    || supplierFilter !== "all";

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("active");
    setStockFilter("all");
    setCategoryFilter("all");
    setSupplierFilter("all");
  };

  const isSearchSyncing = search.trim() !== deferredSearch.trim();
  const shouldHideResults = isSearchSyncing || itemsQuery.isLoading;
  const visibleItems = shouldHideResults ? [] : itemsQuery.data?.items ?? [];
  const visibleTotalItems = shouldHideResults ? 0 : itemsQuery.data?.total ?? 0;
  const visibleTotalPages = Math.max(1, Math.ceil(visibleTotalItems / pageSize));
  const isLoading = shouldHideResults;
  const categories = itemsQuery.data?.categories ?? [];
  const suppliers = itemsQuery.data?.suppliers ?? [];

  const aliasesQuery = useQuery({
    queryKey: aliasQueryKey,
    enabled: !!editingItem && Boolean(currentCompany),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("item_aliases")
        .select("id, company_id, item_id, alias, is_supplier_code, supplier_id, created_at")
        .eq("company_id", currentCompany!.id)
        .eq("item_id", editingItem!.id)
        .order("created_at");
      if (error) throw error;
      return data as ItemAlias[];
    },
  });
  const aliases = useMemo(() => aliasesQuery.data ?? [], [aliasesQuery.data]);
  const rangeStart = visibleTotalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, visibleTotalItems);

  const toggleSort = (field: ItemSortField) => {
    if (sortBy === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }

    setSortBy(field);
    setSortDirection(field === "is_active" ? "desc" : "asc");
  };

  const toggleColumnVisibility = (columnId: keyof typeof DEFAULT_ITEM_COLUMN_VISIBILITY, checked: boolean) => {
    setColumnVisibility((current) => ({
      ...current,
      [columnId]: checked,
      actions: true,
      select: true,
      sku: true,
      name: true,
    }));
  };

  const saveMutation = useMutation({
    meta: { uxFlow: "items.save" },
    mutationFn: async () => {
      if (!currentCompany) throw new Error("Seleccioná una empresa para gestionar ítems");
      const name = cleanText(form.name);
      const sku = validateItemCode(form.sku);
      const supplier = cleanText(form.supplier) || null;
      const brand = cleanText(form.brand) || null;
      const model = cleanText(form.model) || null;
      const attributes = cleanText(form.attributes) || null;
      const unit = normalizeSaleUnit(form.unit) || "un";

      if (!name) {
        throw new Error("Nombre obligatorio");
      }
      if (
        duplicatingSourceSku !== null
        && sku !== "" && sku === cleanText(duplicatingSourceSku).toUpperCase()
      ) {
        throw new Error("Ingresá un SKU nuevo para duplicar el ítem");
      }

      const monthlyEstimate = form.demand_monthly_estimate.trim() === "" ? null : Number(form.demand_monthly_estimate);
      if (monthlyEstimate !== null && (!Number.isFinite(monthlyEstimate) || monthlyEstimate < 0)) throw new Error("Ingresá un consumo mensual válido");
      const payload = {
        ...productDetailsPayload(form),
        name,
        supplier,
        brand,
        model,
        attributes,
        unit,
        category: cleanText(form.category) || null,
        demand_profile: form.demand_profile,
        demand_monthly_estimate: Number.isFinite(monthlyEstimate) ? monthlyEstimate : null,
      };

      const scope = newItemDraftStorageKey;
      const companyId = currentCompany.id;
      if (editingItem) {
        const { data, error } = await supabase
          .from("items")
          .update({
            ...payload,
            sku: sku || editingItem.sku,
          })
          .eq("company_id", currentCompany.id)
          .eq("id", editingItem.id)
          .select("*")
          .single();
        if (error) throw error;
        return { item: data as unknown as Item, scope, companyId, wasCreating: false };
      } else {
        if (!attemptKey || !user) throw new Error("No hay una sesión válida para iniciar el alta");
        const supplierCode = cleanText(form.initial_supplier_code);
        if(supplierCode && !form.supplier_id) throw new Error("Elegí el proveedor del código alternativo");
        const data = await saveCompleteItem(attemptKey,currentCompany.id,{ ...payload, sku, ...(supplierCode ? {initial_supplier_code:supplierCode} : {}) },form);
        return { item: data as unknown as Item, scope, companyId, wasCreating: true };
      }
    },
    onSuccess: async ({ item: savedItem, scope: savedScope, companyId, wasCreating }) => {
      await Promise.all([invalidateItemQueries(qc), invalidateStockQueries(qc), invalidatePricingQueries(qc)]);
      if (savedScope && wasCreating) {
        sessionStorage.removeItem(savedScope);
      }
      if (activeScope.current !== savedScope) return;
      setDialogOpen(false);
      setEditingItem(null);
      setNewAlias("");
      setIsSupplierCode(false);
    setAliasSupplierId("");
      if (wasCreating) setOperationsItem({ companyId, item: savedItem });
      toast({ title: wasCreating ? "Ítem creado" : "Ítem actualizado" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!currentCompany) throw new Error("Seleccioná una empresa para gestionar ítems");
      await deleteByStrategy({ table: "items", id, eq: { company_id: currentCompany.id } });
      const { error } = await supabase
        .from("price_list_items")
        .update({ is_active: false })
        .eq("company_id", currentCompany.id)
        .eq("item_id", id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([
        invalidateItemQueries(qc),
        invalidateStockQueries(qc),
        invalidatePricingQueries(qc),
      ]);
      toast({ title: "Ítem desactivado" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const restoreMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!currentCompany) throw new Error("Seleccioná una empresa para gestionar ítems");
      const { error } = await supabase.from("items").update({ is_active: true }).eq("company_id", currentCompany.id).eq("id", id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await invalidateItemQueries(qc);
      toast({ title: "Ítem reactivado" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const addAliasMutation = useMutation({
    mutationFn: async (alias: string) => {
      if (!editingItem) throw new Error("Seleccioná un ítem antes de agregar alias");

      const { data, error } = await supabase
        .from("item_aliases")
        .insert({ company_id: currentCompany!.id, item_id: editingItem.id, alias, is_supplier_code: isSupplierCode, supplier_id: isSupplierCode ? aliasSupplierId || null : null })
        .select("*")
        .single();
      if (error) throw error;
      return data as ItemAlias;
    },
    onSuccess: (createdAlias) => {
      qc.setQueryData<ItemAlias[]>(aliasQueryKey, (current = []) => [...current, createdAlias]);
      qc.invalidateQueries({ queryKey: aliasQueryKey });
      void invalidateItemQueries(qc);
      setNewAlias("");
      setIsSupplierCode(false);
    setAliasSupplierId("");
    },
    onError: (e: Error) => {
      const lowerMessage = e.message.toLowerCase();
      const duplicateAlias = lowerMessage.includes("duplicate") || lowerMessage.includes("unique");

      toast({
        title: duplicateAlias ? "Alias duplicado" : "Error",
        description: duplicateAlias ? "Ese alias ya existe. Probá con otro código." : e.message,
        variant: "destructive",
      });
    },
  });

  const bulkDemandProfileMutation = useMutation({
    mutationFn: async () => {
      if (!currentCompany) throw new Error("Seleccioná una empresa para gestionar ítems");
      if (selectedItemIds.length === 0) return;
      const { error } = await supabase
        .from("items")
        .update({ demand_profile: bulkDemandProfile })
        .eq("company_id", currentCompany.id)
        .in("id", selectedItemIds);
      if (error) throw error;
    },
    onSuccess: async () => {
      await invalidateItemQueries(qc);
      setSelectedItemIds([]);
      toast({ title: "Tipo de demanda actualizado" });
    },
    onError: (e: Error) => {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    },
  });

  const bulkDeactivateNoStockMutation = useMutation({
    mutationFn: async () => {
      if (!currentCompany) throw new Error("Seleccioná una empresa");
      // Filter only selected items that have stock <= 0 or not registered
      const toDeactivate = selectedItemIds.filter((id) => {
        const s = stockByItemId.get(id);
        return s !== undefined && s <= 0;
      });
      if (toDeactivate.length === 0) throw new Error("Ninguno de los seleccionados tiene stock = 0");
      const { error } = await supabase
        .from("items")
        .update({ is_active: false })
        .eq("company_id", currentCompany.id)
        .in("id", toDeactivate);
      if (error) throw error;
      return toDeactivate.length;
    },
    onSuccess: async (count) => {
      await Promise.all([
        invalidateItemQueries(qc),
        invalidateStockQueries(qc),
      ]);
      setSelectedItemIds([]);
      toast({ title: `${count} ítem(s) desactivados (sin stock)` });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const noStockSelectedCount = selectedItemIds.filter((id) => {
    const s = stockByItemId.get(id);
    return s !== undefined && s <= 0;
  }).length;

  const deleteAliasMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!currentCompany) throw new Error("Seleccioná una empresa para gestionar alias");
      await deleteByStrategy({ table: "item_aliases", id, eq: { company_id: currentCompany.id } });
      return id;
    },
    onSuccess: (deletedAliasId) => {
      qc.setQueryData<ItemAlias[]>(aliasQueryKey, (current = []) => current.filter((alias) => alias.id !== deletedAliasId));
      qc.invalidateQueries({ queryKey: aliasQueryKey });
      void invalidateItemQueries(qc);
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const hasUnsavedEdit = dialogOpen && editingItem !== null && (newAlias.trim() !== "" || JSON.stringify(form) !== JSON.stringify(createItemForm(editingItem)));
  const hasUnsavedCreation = dialogOpen && !editingItem && JSON.stringify(form) !== JSON.stringify({...createItemForm(), initial_operation_id: form.initial_operation_id});
  useNavigationRisk({ dirty: hasUnsavedCreation || hasUnsavedEdit, busy: saveMutation.isPending });
  useNavigationRisk({ dirty: hasUnsavedEdit, protectReload: true });

  const closeItemForm = () => {
    setDialogOpen(false); setDiscardOpen(false);
    if (newItemDraftStorageKey && !editingItem) sessionStorage.removeItem(newItemDraftStorageKey);
  };

  const openCreate = () => {
    saveMutation.reset();
    if (newItemDraftStorageKey) {
      sessionStorage.removeItem(newItemDraftStorageKey);
    }
    setEditingItem(null);
    setNewAlias("");
    setIsSupplierCode(false);
    setAliasSupplierId("");
    try {
      const pending = loadItemCreationAttempt(attemptKey);
      setForm(pending ? hydrateItemCreationForm(pending.form, true) : {...createItemForm(),initial_operation_id:crypto.randomUUID()});
      if (pending) toast({ title: "Alta pendiente", description: "Reintentá con los mismos datos para verificar o completar la operación." });
    } catch (e) { toast({ title: "No se pudo recuperar el alta", description: (e as Error).message, variant: "destructive" }); return; }
    setDialogOpen(true);
  };

  const openEdit = (item: Item) => {
    saveMutation.reset();
    if (newItemDraftStorageKey) {
      sessionStorage.removeItem(newItemDraftStorageKey);
    }
    setEditingItem(item);
    setNewAlias("");
    setIsSupplierCode(false);
    setAliasSupplierId("");
    setForm(createItemForm(item));
    setDialogOpen(true);
  };

  const openDuplicate = (item: Item) => {
    saveMutation.reset();
    if (newItemDraftStorageKey) {
      sessionStorage.removeItem(newItemDraftStorageKey);
    }
    setEditingItem(null);
    setNewAlias("");
    setIsSupplierCode(false);
    setAliasSupplierId("");
    try {
      const pending = loadItemCreationAttempt(attemptKey);
      if (pending) { setForm(hydrateItemCreationForm(pending.form, true)); toast({ title: "Alta pendiente", description: "Confirmá primero el intento anterior." }); }
      else setForm(createDuplicateItemForm(item, crypto.randomUUID()));
    } catch (e) { toast({ title: "No se pudo recuperar el alta", description: (e as Error).message, variant: "destructive" }); return; }
    setDialogOpen(true);
  };

  const addAlias = () => {
    const alias = cleanText(newAlias);
    if (!alias) {
      toast({ title: "Alias vacío", variant: "destructive" });
      return;
    }

    const normalized = normalizeAlias(alias);
    const isDuplicate = aliases.some((existing) => normalizeAlias(existing.alias) === normalized);
    if (isDuplicate) {
      toast({ title: "Alias duplicado", description: "Ese alias ya existe para este ítem.", variant: "destructive" });
      return;
    }

    addAliasMutation.mutate(alias);
  };

  return (
    <AppLayout>
      <PageContainer archetype="workspace" className="page-shell">
        {!currentCompany ? (
          <CompanyAccessNotice description="Necesitás una empresa activa para gestionar artículos, alias y catálogos de stock." />
        ) : null}
        <PageHeader
          eyebrow="Catálogo maestro"
          title="Ítems"
          actions={canManageCatalog && (
            <><Button data-ux-control="items.new" onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true"/> Nuevo ítem
            </Button><Button variant="outline" aria-label="Normalizar catálogo" title="Normalizar catálogo" disabled={!hasPermission("stock.view")} onClick={()=>setNormalizationOpen(true)}><span className="sm:hidden">Normalizar</span><span className="hidden sm:inline">Normalizar catálogo</span></Button></>
          )}
          meta={(
            <div className="flex gap-2">
              <CountBadge>{stockStats?.total ?? "—"} {stockStats?.total === 1 ? "registrado" : "registrados"}</CountBadge>
              {selectedItemIds.length > 0 ? <CountBadge>{selectedItemIds.length} seleccionados</CountBadge> : null}
            </div>
          )}
        />

        <MetricGrid columns={4}>
          <MetricCard label="Total ítems" value={(stockStats?.total ?? "—")} format="plain" />
          <MetricCard label="Activos en venta" value={(stockStats?.active ?? "—")} format="plain" tone="success" />
          <button
            type="button"
            className={cn(
              "h-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              stockFilter === "in_stock" && "ring-2 ring-info/50",
            )}
            onClick={() => setStockFilter("in_stock")}
            aria-pressed={stockFilter === "in_stock"}
          >
            <MetricCard label="Con stock" value={(stockStats?.inStock ?? "—")} format="plain" tone="info" />
          </button>
          <button
            type="button"
            className={cn(
              "h-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              stockFilter === "no_stock" && "ring-2 ring-destructive/50",
            )}
            onClick={() => setStockFilter("no_stock")}
            aria-pressed={stockFilter === "no_stock"}
          >
            <MetricCard label="Sin stock" value={(stockStats?.noStock ?? "—")} format="plain" tone="danger" />
          </button>
        </MetricGrid>

        <Collapsible open={columnsOpen} onOpenChange={setColumnsOpen}>
          <ItemsListFilters search={search} onSearchChange={setSearch}
            criteria={{ status: statusFilter, stock: stockFilter, category: categoryFilter, supplier: supplierFilter }}
            onChange={(next) => { setStatusFilter(next.status); setStockFilter(next.stock); setCategoryFilter(next.category); setSupplierFilter(next.supplier); }}
            categories={categories} suppliers={suppliers}>
            <CollapsibleTrigger asChild><Button variant="outline" type="button" className="hidden lg:inline-flex">Columnas</Button></CollapsibleTrigger>
          </ItemsListFilters>
            {canManageCatalog && selectedItemIds.length > 0 ? (
              <div className="flex items-center gap-2 flex-wrap">
                <div className="w-full md:w-52">
                  <Select value={bulkDemandProfile} onValueChange={(value) => setBulkDemandProfile(value as Item["demand_profile"])}>
                    <SelectTrigger>
                      <SelectValue placeholder="Demanda masiva" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="LOW">Baja rotación</SelectItem>
                      <SelectItem value="MEDIUM">Rotación media</SelectItem>
                      <SelectItem value="HIGH">Alta rotación</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  variant="outline"
                  disabled={bulkDemandProfileMutation.isPending}
                  onClick={() => setBulkAction("demand")}
                >
                  Actualizar demanda ({selectedItemIds.length})
                </Button>
                <Button
                  variant="outline"
                  className="border-destructive/40 text-destructive hover:bg-destructive/10"
                  disabled={noStockSelectedCount === 0 || bulkDeactivateNoStockMutation.isPending}
                  onClick={() => setBulkAction("deactivate")}
                  title={`Desactivar sólo los ${noStockSelectedCount} seleccionados sin stock`}
                >
                  <PackageX className="mr-2 h-4 w-4" />
                  Desactivar sin stock ({noStockSelectedCount})
                </Button>
              </div>
            ) : null}

          <CollapsibleContent>
            <Card className="mt-3 space-y-3 border-border/70 p-4 shadow-none">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold">Columnas visibles</h3>
                  <p className="text-sm text-muted-foreground">La preferencia se guarda por usuario.</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setColumnVisibility(DEFAULT_ITEM_COLUMN_VISIBILITY)}
                >
                  Restaurar
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {ITEM_COLUMN_OPTIONS.map((column) => (
                  <label key={column.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={columnVisibility[column.id] !== false}
                      disabled={column.hideable === false}
                      onCheckedChange={(checked) => toggleColumnVisibility(column.id, checked === true)}
                    />
                    <span>{column.label}</span>
                  </label>
                ))}
              </div>
            </Card>
          </CollapsibleContent>
        </Collapsible>

        {itemsQuery.isError && (
          <div role="alert" className="flex items-center gap-3 text-destructive">
            <span>No se pudieron cargar los ítems. {itemsQuery.data ? "Mostrando la última información disponible." : "Reintentá la consulta."}</span>
            <Button variant="outline" onClick={() => itemsQuery.refetch()}>Reintentar</Button>
          </div>
        )}
        {(!itemsQuery.isError || itemsQuery.data) && <Card className="min-w-0 border-0 bg-transparent shadow-none lg:border lg:border-border/70 lg:bg-card">
          <ItemsDataTable
            items={visibleItems}
            isLoading={isLoading}
            onClearFilters={hasActiveFilters ? clearFilters : undefined}
            pageSize={pageSize}
            selectedItemIds={selectedItemIds}
            columnVisibility={columnsHydratedKey === itemTableColumnsStorageKey ? columnVisibility : DEFAULT_ITEM_COLUMN_VISIBILITY}
            sortBy={sortBy}
            sortDirection={sortDirection}
            stockByItemId={stockByItemId}
            operationalMetaByItemId={operationalMetaByItemId}
            onSort={toggleSort}
            onSelectionChange={setSelectedItemIds}
            canManageCatalog={canManageCatalog}
            onEdit={openEdit}
            onOperations={item => currentCompany && setOperationsItem({ companyId: currentCompany.id, item })}
            onDelete={setItemToDelete}
            onRestore={(itemId) => restoreMutation.mutate(itemId)}
            onDuplicate={openDuplicate}
          />
        <DataTablePagination
          page={page}
          totalPages={visibleTotalPages}
          totalItems={visibleTotalItems}
          rangeStart={rangeStart}
          rangeEnd={rangeEnd}
          pageSize={pageSize}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          onPageChange={setPage}
          onPageSizeChange={(value) => setPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number])}
          itemLabel="ítems"
        />
        </Card>}
      </PageContainer>

      <ItemFormDialog
        companyId={currentCompany?.id ?? ""}
        aliasSupplierId={aliasSupplierId}
        onAliasSupplierChange={setAliasSupplierId}
        open={dialogOpen && canManageCatalog}
        editingItem={editingItem}
        isDuplicating={duplicatingSourceSku !== null}
        form={form}
        aliases={aliases}
        newAlias={newAlias}
        isSupplierCode={isSupplierCode}
        isSaving={saveMutation.isPending}
        errorMessage={saveMutation.isError ? saveMutation.error.message : undefined}
        aliasesError={aliasesQuery.isError}
        aliasesLoading={aliasesQuery.isLoading}
        onRetryAliases={() => void aliasesQuery.refetch()}
        onOpenChange={(open) => {
          if (saveMutation.isPending) return;
          if (open) { setDialogOpen(true); return; }
          const original = {...createItemForm(editingItem ?? undefined),initial_operation_id:form.initial_operation_id};
          if (newAlias.trim() || JSON.stringify(form) !== JSON.stringify(original)) { setDiscardOpen(true); return; }
          closeItemForm();
        }}
        onSubmit={() => {
          if (runningSave.current || saveMutation.isPending) return;
          runningSave.current = true;
          saveMutation.mutate(undefined, {onSettled: () => { runningSave.current = false; }});
        }}
        initialOperations={!editingItem && <InitialOperationsFields companyId={currentCompany?.id ?? ""} form={form} onChange={setForm} canPrice={hasPermission("price_lists.edit") && hasPermission("price_lists.view")} canCostStock={hasPermission("stock.edit")&&hasPermission("stock.view")} canSelectLotSupplier={hasPermission("suppliers.view")} rounding={priceRoundingConfig} />}
        onFormChange={setForm}
        onGenerateSku={() => setForm((prev) => ({ ...prev, sku: "" }))}
        onNewAliasChange={setNewAlias}
        onSupplierCodeChange={setIsSupplierCode}
        onAddAlias={addAlias}
        onDeleteAlias={setAliasToDelete}
      />

      {operationsItem && user && currentCompany?.id === operationsItem.companyId && (
        <ItemOperationsDialog
          key={`${user.id}:${operationsItem.companyId}:${operationsItem.item.id}`}
          item={operationsItem.item}
          userId={user.id}
          companyId={operationsItem.companyId}
          canReadAliases={hasPermission("stock.view")}
          canReadPurchaseSources={hasPermission("suppliers.view")}
          onEdit={hasPermission("stock.edit") ? () => { setOperationsItem(null); openEdit(operationsItem.item); } : undefined}
          canPrice={hasPermission("price_lists.view")}
          canPriceEdit={hasPermission("price_lists.edit")}
          canStock={hasPermission("stock.view")}
          canStockEdit={hasPermission("stock.edit")}
          stock={stockByItemId.get(operationsItem.item.id)}
          rounding={priceRoundingConfig}
          onClose={() => setOperationsItem(null)}
        />
      )}
      <ConfirmDeleteDialog
        open={!!bulkAction && canManageCatalog}
        onOpenChange={open => { if (!open) setBulkAction(null); }}
        title={bulkAction === "deactivate" ? "Desactivar productos sin stock" : "Actualizar demanda de los productos"}
        description={bulkAction === "deactivate" ? `Se desactivarán ${noStockSelectedCount} productos seleccionados con stock no positivo según la vista actual. Revisá la selección antes de confirmar.` : `Se cambiará la demanda de ${selectedItemIds.length} productos seleccionados. No se modificará el stock ni los precios.`}
        confirmLabel="Confirmar cambio"
        isPending={bulkDemandProfileMutation.isPending || bulkDeactivateNoStockMutation.isPending}
        onConfirm={() => {
          if (bulkAction === "demand") bulkDemandProfileMutation.mutate();
          if (bulkAction === "deactivate") bulkDeactivateNoStockMutation.mutate();
          setBulkAction(null);
        }}
      />
      <ConfirmDeleteDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title="¿Descartar cambios de la ficha?"
        description="Los datos de este formulario que no guardaste se perderán. Los alias guardados previamente no se modifican."
        confirmLabel="Descartar cambios"
        cancelLabel="Seguir editando"
        onConfirm={closeItemForm}
      />

      <ConfirmDeleteDialog
        open={!!itemToDelete && canManageCatalog}
        onOpenChange={(open) => {
          if (!open) setItemToDelete(null);
        }}
        title="¿Desactivar ítem?"
        confirmLabel="Desactivar ítem"
        description={itemToDelete ? `Se desactivará "${itemToDelete.name}" y sus precios activos. Revisá el producto seleccionado antes de confirmar.` : ""}
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (!itemToDelete) return;
          deleteMutation.mutate(itemToDelete.id);
          setItemToDelete(null);
        }}
      />

      <ConfirmDeleteDialog
        open={!!aliasToDelete && canManageCatalog}
        onOpenChange={(open) => {
          if (!open) setAliasToDelete(null);
        }}
        title="Eliminar alias"
        description={aliasToDelete ? `Esta acción eliminará el alias "${aliasToDelete.alias}".` : ""}
        isPending={deleteAliasMutation.isPending}
        onConfirm={() => {
          if (!aliasToDelete) return;
          deleteAliasMutation.mutate(aliasToDelete.id);
          setAliasToDelete(null);
        }}
      />
      {normalizationOpen&&canManageCatalog&&hasPermission("stock.view")&&currentCompany&&user&&<ItemNormalizationPanel key={currentCompany.id+":"+user.id} open companyId={currentCompany.id} actorId={user.id} onClose={()=>setNormalizationOpen(false)}/>}
    </AppLayout>
  );
}



