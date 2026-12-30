import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import { buildItemDisplayName } from "@/lib/item-display";
import { getOperationalPrice } from "@/features/pricing/operational-price";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";
import { normalizedCharacteristicRows } from "@/features/items/characteristics";
import type { DocumentPickerItem } from "../components/DocumentProductPicker";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { DOC_LABEL } from "../constants";
import type {
  DocEventRow,
  DocLineRow,
  DocRow,
  DocStatus,
  DocType,
  DocumentServiceOption,
  PriceListItemRow,
  PriceListRow,
} from "../types";
import { formatNumber } from "../utils";
import type { ProductCombo, ProductComboLine } from "@/features/combos/types";

type UseDocumentsDataParams = {
  search: string;
  typeFilter: DocType | "ALL";
  statusFilter: DocStatus | "ALL";
  customerFilter: string;
  technicianFilter: string;
  page?: number;
  pageSize?: number;
  editorOpen?: boolean;
  dateFrom?: string;
  dateTo?: string;
  selectedDocId: string | null;
  selectedPriceListId: string;
  currentCompanyId: string | null;
  rounding?: PriceRoundingConfig;
};

export function useDocumentsData({
  search,
  typeFilter,
  statusFilter,
  customerFilter,
  technicianFilter,
  page = 1,
  pageSize = 10,
  editorOpen = false,
  dateFrom = "",
  dateTo = "",
  selectedDocId,
  selectedPriceListId,
  currentCompanyId,
  rounding,
}: UseDocumentsDataParams) {
  const trimmedSearch = search.trim();
  const { data: customers = [], error: customersError, refetch: refetchCustomers } = useQuery({
    queryKey: queryKeys.documents.customers(currentCompanyId),
    enabled: Boolean(currentCompanyId),
    queryFn: async () => {
      return fetchAllPages(() => supabase
        .from("customers")
        .select("id, name, cuit, phone, account_due_days")
        .eq("company_id", currentCompanyId!)
        .eq("is_occasional", false)
        .order("name").order("id"));
    },
  });

  const { data: salespeople = [] } = useQuery({
    queryKey: ["documents", "salespeople", currentCompanyId],
    enabled: Boolean(currentCompanyId) && editorOpen,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_document_salespeople", { p_company_id: currentCompanyId! });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: allTechnicians = [], error: techniciansError, refetch: refetchTechnicians } = useQuery({
    queryKey: queryKeys.documents.technicians(currentCompanyId),
    enabled: Boolean(currentCompanyId),
    queryFn: async () => {
      const data = await fetchAllPages(() => supabase
        .from("technicians")
        .select("*")
        .eq("company_id", currentCompanyId!)
        .order("name").order("id"));
      return data.map((technician) => ({ ...technician, is_active: technician.is_active ?? true }));
    },
  });
  const technicians = useMemo(
    () => allTechnicians.filter((technician) => technician.is_active !== false),
    [allTechnicians],
  );

  const { data: serviceOptions = [], error: servicesError, refetch: refetchServices } = useQuery({
    queryKey: ["documents", "service-options", currentCompanyId],
    enabled: Boolean(currentCompanyId) && (editorOpen || Boolean(selectedDocId)),
    queryFn: async () => {
      const data = await fetchAllPages(() => supabase
        .from("service_job_services")
        .select("id, title, status, job_id, service_jobs(id, title, customer_id, customers(id, name))")
        .eq("company_id", currentCompanyId!)
        .order("updated_at", { ascending: false }).order("id"));
      return data.map((service) => {
        const job = Array.isArray(service.service_jobs) ? service.service_jobs[0] : service.service_jobs;
        const customer = Array.isArray(job?.customers) ? job?.customers[0] : job?.customers;
        return {
          id: service.id,
          title: service.title,
          status: service.status,
          job_id: service.job_id,
          jobTitle: job?.title ?? "Trabajo sin titulo",
          customerId: job?.customer_id ?? null,
          customerName: customer?.name ?? null,
        };
      }) as DocumentServiceOption[];
    },
  });

  const { data: items = [], isLoading: itemsLoading, error: itemsError, refetch: refetchItems } = useQuery({
    queryKey: queryKeys.documents.items(currentCompanyId),
    enabled: Boolean(currentCompanyId) && editorOpen,
    queryFn: async () => {
      const rows = await fetchAllPages(() => supabase
        .from("items")
        .select("id, sku, name, supplier, attributes, brand, model, category, unit, characteristics_v2")
        .eq("company_id", currentCompanyId!)
        .eq("is_active", true)
        .order("name").order("id")) as unknown as Array<DocumentPickerItem>;
      return rows.map(item => ({...item, characteristics_v2: normalizedCharacteristicRows(item.characteristics_v2 ?? null)}));
    },
  });

  const { data: itemAliases = [], error: itemAliasesError, refetch: refetchItemAliases } = useQuery({
    queryKey: queryKeys.documents.itemAliases(currentCompanyId),
    enabled: Boolean(currentCompanyId) && editorOpen,
    queryFn: () => fetchAllPages(() => supabase.from("item_aliases")
      .select("item_id, alias, is_supplier_code")
      .eq("company_id", currentCompanyId!)
      .order("id")),
  });

  const { data: stockByItemId = new Map<string, number>(), isLoading: stockLoading, error: stockError, refetch: refetchStock } = useQuery({
    queryKey: queryKeys.documents.itemStock(currentCompanyId),
    enabled: Boolean(currentCompanyId) && editorOpen,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_stock_overview", { p_company_id: currentCompanyId! });
      if (error) throw error;
      const totals = (data ?? []) as unknown as Array<{ item_id: string; total: number }>;
      return new Map(totals.map((row) => [row.item_id, Number(row.total)]));
    },
  });

  const { data: priceLists = [], isLoading: priceListsLoading, error: priceListsError, refetch: refetchPriceLists } = useQuery({
    queryKey: queryKeys.documents.priceLists(currentCompanyId),
    enabled: Boolean(currentCompanyId) && editorOpen,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("price_lists")
        .select("id, name, flete_pct, utilidad_pct, impuesto_pct, round_mode, round_to")
        .eq("company_id", currentCompanyId!)
        .order("name");
      if (error) throw error;
      return (data ?? []) as PriceListRow[];
    },
  });

  const { data: priceListItems = [], isLoading: priceListItemsLoading, error: priceListItemsError, refetch: refetchPriceListItems } = useQuery({
    queryKey: queryKeys.documents.priceListItems(currentCompanyId, selectedPriceListId),
    enabled: !!selectedPriceListId && Boolean(currentCompanyId) && editorOpen,
    queryFn: async () => {
      // List rows use a historical NOT NULL numeric zero default; only the
      // authoritative item-cost record can tell us if a zero was confirmed.
      const [raw,baseCosts] = await Promise.all([
        fetchAllPages(() => supabase
          .from("price_list_items")
        .select("item_id, is_active, base_cost, calculated_price, flete_pct, utilidad_pct, impuesto_pct, final_price_override, manual_price_enabled, manual_price_note, needs_recalculation")
        .eq("company_id", currentCompanyId!)
        .eq("price_list_id", selectedPriceListId)
        .eq("is_active", true)
        // Composite primary key (price_list_id, item_id): the table has no id.
        .order("item_id")) as Promise<PriceListItemRow[]>,
        fetchAllPages(() => supabase.from("item_pricing_base")
          .select("item_id,base_cost,cost_known").eq("company_id",currentCompanyId!).order("item_id")) as unknown as Promise<Array<{item_id:string;base_cost:number;cost_known:boolean}>>
      ]);
      const baseById=new Map(baseCosts.map(base=>[base.item_id,base]));
      return raw.map(row=>{
        const base=baseById.get(row.item_id);
        const known=base?.cost_known===true && typeof base.base_cost==="number" && Number.isFinite(base.base_cost) && base.base_cost>=0;
        return {...row,base_cost:known ? base.base_cost:null,
          needs_recalculation:Boolean(row.needs_recalculation || (known && row.base_cost!==base.base_cost))};
      });
    },
  });

  const { data: combos = [] } = useQuery({
    queryKey: queryKeys.combos.list(currentCompanyId),
    enabled: Boolean(currentCompanyId) && editorOpen,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("product_combos")
        .select("id, company_id, name, description, is_active, created_at, updated_at, created_by")
        .eq("company_id", currentCompanyId!)
        .order("name");
      if (error) throw error;
      return (data ?? []) as ProductCombo[];
    },
  });

  const { data: comboLines = [] } = useQuery({
    queryKey: ["product-combo-lines", currentCompanyId, combos.map((combo) => combo.id).join(",")],
    enabled: Boolean(currentCompanyId) && editorOpen && combos.length > 0,
    queryFn: async () => {
      const comboIds = combos.map((combo) => combo.id);
      const { data, error } = await supabase
        .from("product_combo_lines")
        .select("id, combo_id, item_id, quantity, line_order, notes, created_at")
        .in("combo_id", comboIds)
        .order("line_order");
      if (error) throw error;
      return (data ?? []) as ProductComboLine[];
    },
  });

  const priceListsById = useMemo(
    () => new Map(priceLists.map((priceList) => [priceList.id, priceList])),
    [priceLists],
  );

  const selectedPriceList = useMemo(
    () => priceListsById.get(selectedPriceListId) ?? null,
    [priceListsById, selectedPriceListId],
  );

  const availableItems = useMemo(() => {
    const prices = new Map(priceListItems.map(row => [row.item_id, row]));
    return items.map(item => {
      const row = prices.get(item.id);
      let price_state: DocumentPickerItem["price_state"] = !selectedPriceListId ? "manual"
        : priceListsLoading || priceListsError || priceListItemsLoading || priceListItemsError ? "unknown"
        : !selectedPriceList || !row ? "missing" : "ready";
      let effective_price: number | null = null;
      let price_source: DocumentPickerItem["price_source"] = null;
      if (price_state === "ready" && row) {
        const calculatedPrice = typeof row.calculated_price === "number" && Number.isFinite(row.calculated_price) && row.calculated_price >= 0 ? row.calculated_price : null;
        const overridePrice = typeof row.final_price_override === "number" && Number.isFinite(row.final_price_override) && row.final_price_override >= 0 ? row.final_price_override : null;
        if (row.manual_price_enabled && overridePrice !== null) {
          effective_price = overridePrice;
          price_source = "Particular";
        } else if (row.needs_recalculation || row.manual_price_enabled || calculatedPrice === null || row.base_cost == null) {
          price_state = row.needs_recalculation ? "pending" : "unknown";
        } else {
          const effective = getOperationalPrice({ calculatedPrice, config: rounding });
          if (effective.source !== "LIST_FORMULA" || !Number.isFinite(effective.price)) price_state = "unknown";
          else { effective_price = effective.price; price_source = "Fórmula"; }
        }
      }
      return {
        ...item,
        available_stock: stockLoading || stockError ? undefined : stockByItemId.get(item.id),
        display_name: buildItemDisplayName(item),
        effective_price, price_state, price_source, price_list_name: selectedPriceList?.name ?? null,
      };
    });
  }, [items, priceListItems, selectedPriceListId, selectedPriceList, priceListsLoading, priceListsError,
    priceListItemsLoading, priceListItemsError, stockByItemId, stockLoading, stockError, rounding]);

  const priceByItem = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of priceListItems) {
      if (row.manual_price_enabled && row.final_price_override !== null && Number(row.final_price_override) >= 0) {
        map.set(row.item_id, Number(row.final_price_override));
        continue;
      }
      map.set(row.item_id, Number(row.calculated_price) || 0);
    }
    return map;
  }, [priceListItems]);

  const priceListItemByItemId = useMemo(
    () => new Map(priceListItems.map((row) => [row.item_id, row])),
    [priceListItems],
  );

  const { data: documentPage, isLoading, error: documentsError, refetch: refetchDocuments } = useQuery({
    queryKey: queryKeys.documents.list(currentCompanyId, trimmedSearch, typeFilter, statusFilter, customerFilter, technicianFilter, dateFrom, dateTo, page, pageSize),
    enabled: Boolean(currentCompanyId),
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_documents_page", {
        p_company_id: currentCompanyId!, p_search: trimmedSearch, p_type: typeFilter,
        p_status: statusFilter, p_customer_id: customerFilter === "ALL" ? null : customerFilter,
        p_technician_id: technicianFilter === "ALL" ? null : technicianFilter,
        p_date_from: dateFrom || null, p_date_to: dateTo || null, p_page: page, p_page_size: pageSize,
      });
      if (error) throw error;
      return data as unknown as { rows: DocRow[]; total: number; page: number };
    },
  });
  const documents = useMemo(() => documentPage?.rows ?? [], [documentPage]);
  const totalDocuments = documentPage?.total ?? 0;
  const loadedPage = documentPage?.page ?? page;
  const documentsPagination = {
    page: loadedPage, totalPages: Math.max(1, Math.ceil(totalDocuments / pageSize)), totalItems: totalDocuments,
    rangeStart: totalDocuments ? (loadedPage - 1) * pageSize + 1 : 0,
    rangeEnd: totalDocuments ? (loadedPage - 1) * pageSize + documents.length : 0,
  };

  const documentsById = useMemo(
    () => new Map(documents.map((document) => [document.id, document])),
    [documents],
  );

  const selectedDocumentQuery = useQuery({
    queryKey: queryKeys.documents.detail(currentCompanyId, selectedDocId),
    enabled: Boolean(currentCompanyId && selectedDocId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("documents")
        .select("id, doc_type, status, point_of_sale, document_number, issue_date, customer_id, technician_id, service_id, origin_document_id, customer_name, customer_tax_id, customer_tax_condition, customer_kind, internal_remito_type, payment_terms, delivery_address, salesperson, valid_until, price_list_id, source_document_id, source_document_type, source_document_number_snapshot, external_invoice_number, external_invoice_date, external_invoice_status, notes, subtotal, tax_total, total, created_at")
        .eq("company_id", currentCompanyId!)
        .eq("id", selectedDocId!)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as DocRow | null;
    },
  });

  const selectedLinesQuery = useQuery({
    queryKey: queryKeys.documents.lines(currentCompanyId, selectedDocId),
    enabled: Boolean(currentCompanyId && selectedDocId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("document_lines")
        .select("id, item_id, line_order, description, quantity, unit, unit_price, line_total, sku_snapshot, pricing_mode, suggested_unit_price, base_cost_snapshot, list_flete_pct_snapshot, list_utilidad_pct_snapshot, list_impuesto_pct_snapshot, manual_margin_pct, price_overridden_by, price_overridden_at")
        .eq("document_id", selectedDocId!)
        .order("line_order");
      if (error) throw error;
      return (data ?? []) as DocLineRow[];
    },
  });

  const selectedEventsQuery = useQuery({
    queryKey: queryKeys.documents.events(currentCompanyId, selectedDocId),
    enabled: Boolean(currentCompanyId && selectedDocId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("document_events")
        .select("id, event_type, payload, created_at, created_by")
        .eq("document_id", selectedDocId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as DocEventRow[];
    },
  });

  const selectedDocument = selectedDocumentQuery.data ?? null;
  const selectedLines = selectedLinesQuery.data ?? [];
  const selectedEvents = useMemo(() => selectedEventsQuery.data ?? [], [selectedEventsQuery.data]);
  const detailLoading = Boolean(selectedDocId && (selectedDocumentQuery.isPending || selectedLinesQuery.isPending));
  const detailError = selectedDocumentQuery.error ?? selectedLinesQuery.error;
  const refetchDetail = () => Promise.all([selectedDocumentQuery.refetch(), selectedLinesQuery.refetch()]);
  const historyLoading = Boolean(selectedDocId && selectedEventsQuery.isPending);
  const historyError = selectedEventsQuery.error;

  const eventUserIds = useMemo(() => {
    const ids = new Set<string>();
    for (const event of selectedEvents) {
      if (event.created_by) ids.add(event.created_by);
    }
    return Array.from(ids).sort();
  }, [selectedEvents]);

  const { data: eventProfiles = [] } = useQuery({
    queryKey: ["documents", "event-profiles", currentCompanyId, eventUserIds],
    enabled: Boolean(currentCompanyId && eventUserIds.length > 0),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("user_id, full_name")
        .in("user_id", eventUserIds);
      if (error) throw error;
      return data ?? [];
    },
  });

  const eventUserNamesById = useMemo(
    () => new Map(eventProfiles.map((profile) => [profile.user_id, profile.full_name?.trim() || "Usuario sin nombre"])),
    [eventProfiles],
  );

  const cashDocumentIds = useMemo(
    () => Array.from(new Set([...documents.map(document => document.id), ...(selectedDocId ? [selectedDocId] : [])])).sort(),
    [documents, selectedDocId],
  );
  const { data: cashUsages = [] } = useQuery({
    queryKey: [...queryKeys.documents.cashUsage(currentCompanyId), cashDocumentIds],
    enabled: Boolean(currentCompanyId) && cashDocumentIds.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("documents_page_cash_usage", {
        p_company_id: currentCompanyId!, p_document_ids: cashDocumentIds,
      });
      if (error) throw error;
      return data ?? [];
    },
  });
  const cashRegisteredDocumentIds = useMemo(
    () => new Set(cashUsages.map(usage => usage.document_id)),
    [cashUsages],
  );

  const selectedDocumentCashUsage = Boolean(selectedDocId && cashRegisteredDocumentIds.has(selectedDocId));
  const selectedBusinessDate = selectedDocument?.issue_date ?? null;
  const { data: selectedDocumentClosureClosed = false } = useQuery({
    queryKey: queryKeys.documents.cashClosure(currentCompanyId, selectedBusinessDate),
    enabled: Boolean(currentCompanyId && selectedDocument?.doc_type === "REMITO" && selectedBusinessDate),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cash_closures")
        .select("status")
        .eq("company_id", currentCompanyId!)
        .eq("business_date", selectedBusinessDate!)
        .maybeSingle();
      if (error) throw error;
      return data?.status === "CERRADO";
    },
  });

  const sourceDocumentId = selectedDocument?.source_document_id ?? (selectedDocument?.doc_type === "REMITO_DEVOLUCION" ? selectedDocument.origin_document_id ?? null : null);
  const { data: fetchedSourceDocument = null } = useQuery({
    queryKey: queryKeys.documents.detail(currentCompanyId, sourceDocumentId),
    enabled: Boolean(currentCompanyId && sourceDocumentId && !documentsById.has(sourceDocumentId)),
    queryFn: async () => {
      const { data, error } = await supabase.from("documents").select("*")
        .eq("company_id", currentCompanyId!).eq("id", sourceDocumentId!).maybeSingle();
      if (error) throw error;
      return data as unknown as DocRow | null;
    },
  });
  const sourceDocument = (sourceDocumentId ? documentsById.get(sourceDocumentId) : null) ?? fetchedSourceDocument;

  const combosById = useMemo(() => new Map(combos.map((combo) => [combo.id, combo])), [combos]);
  const comboLinesByComboId = useMemo(() => {
    const map = new Map<string, ProductComboLine[]>();
    for (const line of comboLines) {
      const list = map.get(line.combo_id) ?? [];
      list.push(line);
      map.set(line.combo_id, list);
    }
    return map;
  }, [comboLines]);

  const sourceDocumentLabel = useMemo(() => {
    if (!selectedDocument?.source_document_id && !selectedDocument?.origin_document_id) return null;
    const sourceType = selectedDocument.source_document_type ?? sourceDocument?.doc_type ?? null;
    const sourceNumber = selectedDocument.source_document_number_snapshot
      ?? (sourceDocument ? formatNumber(sourceDocument.document_number, sourceDocument.point_of_sale) : null);
    if (!sourceType || !sourceNumber) return null;
    return `${DOC_LABEL[sourceType]} ${sourceNumber}`;
  }, [selectedDocument, sourceDocument]);

  return {
    customers,
    recipientDataError: customersError ?? techniciansError ?? servicesError,
    refetchRecipients: () => Promise.all([refetchCustomers(),refetchTechnicians(),refetchServices()]),
    technicians,
    salespeople,
    allTechnicians,
    serviceOptions,
    items, itemsLoading, itemsError, refetchItems,
    priceLists, priceListsLoading, priceListsError, refetchPriceLists,
    priceListItems, priceListItemsLoading, priceListItemsError, refetchPriceListItems,
    selectedPriceList,
    availableItems,
    itemAliases,
    itemAliasesError,
    refetchItemAliases,
    stockError,
    refetchStock,
    priceByItem,
    priceListItemByItemId,
    documents,
    documentsPagination,
    documentsError,
    refetchDocuments,
    isLoading,
    selectedLines,
    selectedEvents,
    detailLoading, detailError, refetchDetail,
    historyLoading, historyError, refetchHistory: selectedEventsQuery.refetch,
    eventUserNamesById,
    selectedDocumentCashUsage,
    cashRegisteredDocumentIds,
    selectedDocumentClosureClosed,
    selectedDocument,
    sourceDocument,
    sourceDocumentLabel,
    combos,
    combosById,
    comboLinesByComboId,
  };
}
