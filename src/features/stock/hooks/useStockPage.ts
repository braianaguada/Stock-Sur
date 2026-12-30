import { isPositiveIngress } from "../purchase-cost";
import { makeMovementAttempt, persistMovementAttempt, readMovementAttempt, resolveMovementAttempt, MovementPendingError, type MovementAttempt } from "../movement-attempt";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isShortCatalogSearch, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { clearSessionDraft, useSessionDraft } from "@/hooks/use-session-draft";
import { invalidateStockQueries } from "@/lib/invalidate";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

import { normalizedCharacteristicRows } from "@/features/items/characteristics";
import { matchesNaturalItemSearch } from "@/features/items/search";
import type {
  Movement,
  SearchableItem,
  StockMovementForm,
  StockRow,
} from "@/features/stock/types";

const NEW_STOCK_MOVEMENT_DRAFT_KEY = "stock:new-movement-draft";
const DEFAULT_STOCK_MOVEMENT_FORM: StockMovementForm = {
  item_id: "",
  type: "IN",
  adjustment_direction: "ADD",
  quantity: "",
  reference: "",
  unit_cost_ars: "",
  purchase_supplier: "",
};

type StockMovementDraft = {
  open: boolean;
  form: StockMovementForm;
  /** Last confirmed clean state, retained while the editor stays open. */
  cleanForm?: StockMovementForm;
  itemSearch: string;
  selectedItem: SearchableItem | null;
};

export function sanitizeStockMovementItemSearch(value: string | null | undefined) {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === "undefined - undefined" || trimmed === "Item sin nombre") return "";

  return trimmed
    .replace(/^undefined\s*-\s*/i, "")
    .replace(/\s*-\s*undefined$/i, "")
    .replace(/^Item sin nombre\s*-\s*/i, "")
    .trim();
}

export function getStockMovementDraftKey(userId?: string | null, companyId?: string | null) {
  return userId && companyId ? `${NEW_STOCK_MOVEMENT_DRAFT_KEY}:${userId}:${companyId}` : null;
}

export function buildStockByItemId(rows: Pick<StockRow, "item_id" | "total">[]) {
  return new Map(rows.map((row) => [row.item_id, row.total]));
}

function readStoredDraft(storageKey: string | null) {
  if (!storageKey) return null;
  if (typeof window === "undefined") return null;

  const raw = sessionStorage.getItem(storageKey);
  if (!raw) return null;

  try {
    const draft = JSON.parse(raw) as StockMovementDraft;
    return {
      ...draft,
      itemSearch: sanitizeStockMovementItemSearch(draft.itemSearch),
    };
  } catch {
    sessionStorage.removeItem(storageKey);
    return null;
  }
}

export function normalizeStockMovementItem(item: SearchableItem | null | undefined) {
  let characteristics = item?.characteristics_v2;
  if (characteristics != null) {
    try { characteristics = normalizedCharacteristicRows(characteristics); } catch { characteristics = []; }
  }
  return item && typeof item.id === "string" && item.id.length > 0
    ? {
        id: item.id,
        name: item.name,
        sku: item.sku,
        unit: item.unit,
        supplier: item.supplier ?? null,
        brand: item.brand ?? null,
        model: item.model ?? null,
        attributes: item.attributes ?? null,
        characteristics_v2: characteristics,
        category: item.category ?? null,
      }
    : null;
}

function normalizeMovementForm(form: Partial<StockMovementForm> | null | undefined): StockMovementForm {
  const normalized: StockMovementForm = {
    ...DEFAULT_STOCK_MOVEMENT_FORM,
    ...(form ?? {}),
    adjustment_direction: form?.adjustment_direction === "REMOVE" ? "REMOVE" : "ADD",
  };
  return isPositiveIngress(normalized) ? normalized : { ...normalized, unit_cost_ars: "", purchase_supplier: "" };
}

export function useStockPage({ movementsEnabled = false, movementsPage = 1, movementsPageSize = 10, canRegisterMovement = true, canVerifyMovement = true } = {}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user, currentCompany } = useAuth();
  const [search, setSearch] = useScopedTablePreference(tablePreferenceScope("stock", currentCompany?.id, user?.id), "catalog-search", "", isShortCatalogSearch);
  const deferredSearch = useDeferredValue(search);
  const [movementSearch, setMovementSearch] = useState("");
  const deferredMovementSearch = useDeferredValue(movementSearch);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<StockMovementForm>(DEFAULT_STOCK_MOVEMENT_FORM);
  const [cleanForm, setCleanForm] = useState<StockMovementForm>(DEFAULT_STOCK_MOVEMENT_FORM);
  const [pendingMovement,setPendingMovement] = useState<MovementAttempt|null>(null);
  const [attemptStorageError,setAttemptStorageError] = useState<string|null>(null);
  const submitLock = useRef(false);
  const editorGeneration = useRef(0);
  const [itemSearch, setItemSearch] = useState("");
  const deferredItemSearch = useDeferredValue(itemSearch);
  const [selectedItem, setSelectedItem] = useState<SearchableItem | null>(null);
  const [hydratedDraftKey, setHydratedDraftKey] = useState<string | null>(null);
  const draftStorageKey = useMemo(
    () => getStockMovementDraftKey(user?.id, currentCompany?.id),
    [currentCompany?.id, user?.id],
  );

  const movementScope = useMemo(()=>user?.id&&currentCompany?.id ? {userId:user.id,companyId:currentCompany.id}:null,[user?.id,currentCompany?.id]);
  const restorePending = useCallback((attempt:MovementAttempt)=>{setPendingMovement(attempt);setForm(normalizeMovementForm(attempt.form));setSelectedItem(normalizeStockMovementItem(attempt.selectedItem));setItemSearch("");setAttemptStorageError(null);setDialogOpen(true);},[]);
  const activeScope = useRef(draftStorageKey);
  activeScope.current = draftStorageKey;

  useEffect(() => {
    editorGeneration.current++;
    setMovementSearch("");
    setHydratedDraftKey(null);
    setDialogOpen(false);
    setForm(DEFAULT_STOCK_MOVEMENT_FORM);
    setCleanForm(DEFAULT_STOCK_MOVEMENT_FORM);
    setItemSearch("");
    setSelectedItem(null);

    const draft = readStoredDraft(draftStorageKey);
    if (draft) {
      setDialogOpen(draft.open === true);
      setForm(normalizeMovementForm(draft.form));
      // A restored unsaved form must not become its own clean baseline.
      setCleanForm(normalizeMovementForm(draft.cleanForm));
      setItemSearch(draft.itemSearch);
      setSelectedItem(normalizeStockMovementItem(draft.selectedItem));
    }
    setPendingMovement(null);setAttemptStorageError(null);
    if(movementScope&&canVerifyMovement){
      try {const attempt=readMovementAttempt(movementScope);if(attempt)restorePending(attempt);}
      catch(error){setAttemptStorageError(getErrorMessage(error,"No se pudo leer una solicitud pendiente."));setDialogOpen(true);}
    }
    setHydratedDraftKey(draftStorageKey);
  }, [draftStorageKey,movementScope,canVerifyMovement,restorePending]);

  const draftValue = useMemo<StockMovementDraft>(() => ({
    open: dialogOpen,
    form, cleanForm,
    itemSearch,
    selectedItem: normalizeStockMovementItem(selectedItem),
  }), [dialogOpen, form, cleanForm, itemSearch, selectedItem]);

  useSessionDraft({
    enabled: dialogOpen && hydratedDraftKey === draftStorageKey,
    storageKey: draftStorageKey,
    value: draftValue,
    read: () => {},
  });

  const resetMovementForm = useCallback(() => {
    editorGeneration.current++;
    setDialogOpen(false);
    setForm(DEFAULT_STOCK_MOVEMENT_FORM);
    setCleanForm(DEFAULT_STOCK_MOVEMENT_FORM);
    setItemSearch("");
    setSelectedItem(null);
    clearSessionDraft(draftStorageKey);
  }, [draftStorageKey]);

  const openCreateMovement = useCallback((item?: SearchableItem) => {
    editorGeneration.current++;
    if(movementScope&&canVerifyMovement){
      try {const attempt=readMovementAttempt(movementScope);if(attempt){restorePending(attempt);return;}}
      catch(error){setAttemptStorageError(getErrorMessage(error,"No se pudo leer una solicitud pendiente."));setDialogOpen(true);return;}
    }
    if(!canRegisterMovement)return;
    setPendingMovement(null);setAttemptStorageError(null);
    clearSessionDraft(draftStorageKey);
    setDialogOpen(true);
    const next = { ...DEFAULT_STOCK_MOVEMENT_FORM, item_id: item?.id ?? "" };
    setForm(next);
    setCleanForm(next);
    setItemSearch("");
    setSelectedItem(normalizeStockMovementItem(item));
  }, [draftStorageKey,movementScope,canVerifyMovement,canRegisterMovement,restorePending]);

  const { data: searchedItems = [], isFetching: searchingItems, error: itemSearchError, refetch: retryItemSearch } = useQuery({
    queryKey: queryKeys.stock.itemSearch(currentCompany?.id ?? null, deferredItemSearch),
    enabled: Boolean(currentCompany && deferredItemSearch.trim()),
    queryFn: async () => {
      const searchTerm = deferredItemSearch.trim();
      const { data, error } = await supabase.rpc("search_items_v2", {
        p_company_id: currentCompany!.id,
        p_query: searchTerm,
        p_limit: 20,
      });
      if (error) throw error;

      return (data ?? []).map(item=>({...item, characteristics_v2: normalizedCharacteristicRows(item.characteristics_v2)})) as SearchableItem[];
    },
  });

  const availableItems = useMemo(() => {
    if (!deferredItemSearch.trim()) return [];
    return searchedItems;
  }, [deferredItemSearch, searchedItems]);

  const itemsById = useMemo(
    () => new Map([...availableItems, ...(selectedItem ? [selectedItem] : [])].map((item) => [item.id, item])),
    [availableItems, selectedItem],
  );

  const { data: allStockRows = [], isLoading: loadingStock, isFetching: refreshingStock, error: stockError, refetch: retryStock } = useQuery({
    queryKey: queryKeys.stock.current(currentCompany?.id ?? null, ""),
    enabled: Boolean(currentCompany),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_stock_overview", {
        p_company_id: currentCompany!.id,
      });
      if (error) throw error;
      return (data ?? []) as unknown as StockRow[];
    },
  });

  const stockRows = useMemo(() => {
    const normalizedSearch = deferredSearch.trim();
    if (!normalizedSearch) return allStockRows;

    return allStockRows.filter((row) =>
      matchesNaturalItemSearch({
        id: row.item_id,
        name: [row.item_name,row.item_legacy_name].filter(Boolean).join(" "),
        sku: row.item_sku,
        unit: row.item_unit,
        supplier: row.item_supplier,
        brand: row.item_brand,
        model: row.item_model,
        attributes: row.item_attributes,
        characteristics_v2: row.item_characteristics_v2,
        category: row.item_category,
      }, normalizedSearch),
    );
  }, [allStockRows, deferredSearch]);

  const { data: movementPage, isFetching: loadingMovements, error: movementsError, refetch: retryMovements } = useQuery({
    queryKey: [...queryKeys.stock.movements(currentCompany?.id ?? null), deferredMovementSearch, movementsPage, movementsPageSize],
    enabled: Boolean(currentCompany) && movementsEnabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_stock_movements_page", {
        p_company_id: currentCompany!.id, p_search: deferredMovementSearch,
        p_page: movementsPage, p_page_size: movementsPageSize,
      });
      if (error) throw error;
      return data as unknown as { items: Movement[]; total: number; page: number };
    },
  });
  const filteredMovements = movementPage?.items ?? [];

  const stockByItemId = useMemo(
    () => buildStockByItemId(allStockRows),
    [allStockRows],
  );

  const saveMutation = useMutation({
    meta: { uxFlow: "stock.save" },
    mutationFn: async (submitted: {mode:"new"|"retry"|"verify";form:StockMovementForm;companyId:string|null;userId?:string;selected?:SearchableItem;scope:string|null;generation:number}) => {
      const {form,companyId,userId,selected,mode}=submitted;
      if(!companyId||!userId)throw new Error("Seleccioná una empresa y una sesión activa.");
      if(!canVerifyMovement||(mode!=="verify"&&!canRegisterMovement))throw new Error("No tenés permiso para registrar y consultar este movimiento.");
      const scope={companyId,userId};
      let attempt=readMovementAttempt(scope);
      if(mode==="new"){
        if(attempt)throw new MovementPendingError("Ya hay una solicitud pendiente. Verificá o reintentá esa misma solicitud.");
        if(!selected||!form.item_id)throw new Error("Seleccioná un ítem disponible.");
        attempt=makeMovementAttempt(scope,form,selected);
        persistMovementAttempt(scope,attempt);
      }else if(!attempt){
        throw new Error("No hay una solicitud pendiente. Podés continuar con un nuevo movimiento.");
      }
      if(activeScope.current===submitted.scope&&editorGeneration.current===submitted.generation)setPendingMovement(attempt);
      return resolveMovementAttempt(scope,attempt,mode);
    },
    onSuccess: (attempt, submitted) => {
      if (activeScope.current === submitted.scope && editorGeneration.current === submitted.generation) {
        const next = { ...DEFAULT_STOCK_MOVEMENT_FORM, item_id: attempt.payload.item_id };
        setForm(next);
        setCleanForm(next);
        setSelectedItem(normalizeStockMovementItem(attempt.selectedItem));
        setItemSearch("");
        setPendingMovement(null);setAttemptStorageError(null);
      } else if (submitted.scope) {
        const stored = readStoredDraft(submitted.scope);
        if (stored && JSON.stringify(normalizeMovementForm(stored.form)) === JSON.stringify(attempt.form)) clearSessionDraft(submitted.scope);
      }
      toast({ title: "Movimiento registrado" });
      void invalidateStockQueries(queryClient);
    },
    onError: (error: unknown,submitted) => {
      let remains=false;
      if(activeScope.current===submitted.scope&&editorGeneration.current===submitted.generation&&submitted.companyId&&submitted.userId){
        try{
          const attempt=readMovementAttempt({companyId:submitted.companyId,userId:submitted.userId});
          remains=!!attempt;setPendingMovement(attempt);setAttemptStorageError(null);
          if(attempt){setForm(normalizeMovementForm(attempt.form));setSelectedItem(normalizeStockMovementItem(attempt.selectedItem));setItemSearch("");}
        }catch(problem){remains=true;setAttemptStorageError(getErrorMessage(problem,"No se pudo verificar la solicitud local."));}
      }
      const message=getErrorMessage(error,"No se pudo registrar el movimiento.");
      toast({title:remains||error instanceof MovementPendingError?"Movimiento pendiente":"Error", description:message,variant:"destructive"});
    },
    onSettled: () => { submitLock.current = false; },
  });

  const handleFormChange = useCallback((nextForm: StockMovementForm) => {
    if(pendingMovement||attemptStorageError||submitLock.current)return;
    setForm(previous => previous.item_id !== nextForm.item_id || !isPositiveIngress(nextForm)
      ? { ...nextForm, unit_cost_ars: "", purchase_supplier: "" }
      : nextForm);
  }, [pendingMovement,attemptStorageError]);

  const handleItemSearchChange = useCallback((value: string) => {
    if(!pendingMovement&&!attemptStorageError&&!submitLock.current)setItemSearch(value);
  }, [pendingMovement,attemptStorageError]);

  const handleSelectedItemChange = useCallback((item: SearchableItem | null) => {
    if(!pendingMovement&&!attemptStorageError&&!submitLock.current)setSelectedItem(item);
  }, [pendingMovement,attemptStorageError]);

  const handleDialogOpenChange = useCallback((open: boolean) => {
    if (open) {
      setDialogOpen(true);
      return;
    }
    resetMovementForm();
  }, [resetMovementForm]);

  const submitWithMode=(mode:"new"|"retry"|"verify")=>{
    if(saveMutation.isPending||submitLock.current||!canVerifyMovement||(mode!=="verify"&&!canRegisterMovement))return;
    submitLock.current=true;
    saveMutation.mutate({mode,form:{...form},companyId:currentCompany?.id??null,userId:user?.id,selected:itemsById.get(form.item_id),scope:draftStorageKey,generation:editorGeneration.current});
  };

  return {
    currentCompany,
    dialogOpen,
    form, cleanForm,
    itemSearch,
    availableItems,
    stockByItemId,
    selectedItem,
    searchingItems, itemSearchError, retryItemSearch,
    allStockRows,
    stockRows,
    loadingStock,
    refreshingStock,
    movementTotal: movementPage?.total ?? 0,
    movementPage: movementPage?.page ?? 1,
    stockError,
    retryStock,
    movementsError,
    retryMovements,
    filteredMovements,
    loadingMovements,
    search,
    setSearch,
    movementSearch,
    setMovementSearch,
    isSaving: saveMutation.isPending,
    openCreateMovement,
    handleDialogOpenChange,
    handleFormChange,
    handleItemSearchChange,
    handleSelectedItemChange,
    pendingMovement: Boolean(pendingMovement),attemptStorageError,
    submitMovement:()=>submitWithMode("new"),
    retryPendingMovement:()=>submitWithMode("retry"),
    verifyPendingMovement:()=>submitWithMode("verify"),
  };
}
