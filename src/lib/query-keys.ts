import type { AccountStatementFilters } from "@/features/customer-account/lib/accountStatement";
import type { DocStatus, DocType } from "@/features/documents/types";

export const queryKeys = {
  company: {
    settings: (companyId: string | null) => ["company-settings", companyId ?? "no-company"] as const,
  },
  dashboard: {
    period: (companyId: string | null, granularity?: string, from?: string, to?: string) =>
      ["dashboard", "period", companyId ?? "no-company", granularity, from, to] as const,
    overview: (companyId: string | null) => ["dashboard-overview", companyId ?? "no-company"] as const,
    itemsCount: (companyId: string | null) => ["items-count", companyId ?? "no-company"] as const,
    suppliersCount: (companyId: string | null) => ["suppliers-count", companyId ?? "no-company"] as const,
    quotesCount: (companyId: string | null) => ["quotes-count", companyId ?? "no-company"] as const,
  },
  customers: {
    list: (companyId: string | null, search: string) => ["customers", companyId ?? "no-company", search] as const,
    all: () => ["customers"] as const,
    occasionalOperations: (companyId: string | null, from: string, to: string) =>
      ["customers-occasional-operations", companyId ?? "no-company", from, to] as const,
    accountSummary: (companyId: string | null, customerId: string | null) =>
      ["customer-account-summary", companyId ?? "no-company", customerId ?? "no-customer"] as const,
    accountEntries: (companyId: string | null, customerId: string | null) =>
      ["customer-account-entries", companyId ?? "no-company", customerId ?? "no-customer"] as const,
    accountStatement: (companyId: string | null, filters: AccountStatementFilters = {}) =>
      [
        "customer-account-statement",
        companyId ?? "no-company",
        filters.customerId ?? "all",
        filters.from ?? "",
        filters.to ?? "",
        filters.status ?? "all",
        filters.search ?? "",
      ] as const,
  },
  items: {
    catalog: (
      companyId: string | null,
      categoryFilter: string,
      statusFilter: "active" | "inactive" | "all",
    ) => ["items-catalog", companyId ?? "no-company", categoryFilter, statusFilter] as const,
    list: (
      companyId: string | null,
      search: string,
      categoryFilter: string,
      statusFilter: "active" | "inactive" | "all",
      page: number,
      pageSize: number,
      sortBy: string,
      sortDirection: "asc" | "desc",
    ) => ["items", companyId ?? "no-company", search, categoryFilter, statusFilter, page, pageSize, sortBy, sortDirection] as const,
    all: () => ["items"] as const,
    categoriesAll: () => ["items-categories"] as const,
    categories: (companyId: string | null, statusFilter: "active" | "inactive" | "all") =>
      ["items-categories", companyId ?? "no-company", statusFilter] as const,
    searchAliases: (companyId: string | null, search: string) =>
      ["items-search-aliases", companyId ?? "no-company", search] as const,
    aliases: (companyId: string | null, itemId: string | null | undefined) =>
      ["item-aliases", companyId ?? "no-company", itemId] as const,
  },
  imports: {
    priceLists: (companyId: string | null) =>
      ["imports-price-lists", companyId ?? "no-company"] as const,
  },
  cash: {
    customers: (companyId: string | null) => ["cash-customers", companyId ?? "no-company"] as const,
    sales: (companyId: string | null, businessDate: string) => ["cash-sales", companyId ?? "no-company", businessDate] as const,
    adjustments: (companyId: string | null, businessDate: string) => ["cash-adjustments", companyId ?? "no-company", businessDate] as const,
    expenses: (companyId: string | null, businessDate: string) => ["cash-expenses", companyId ?? "no-company", businessDate] as const,
    totals: (companyId: string | null, from: string, to: string) => ["cash-totals", companyId ?? "no-company", from, to] as const,
    remitos: (companyId: string | null, businessDate: string) => ["cash-remitos", companyId ?? "no-company", businessDate] as const,
    closure: (companyId: string | null, businessDate: string) => ["cash-closure", companyId ?? "no-company", businessDate] as const,
    linkedDocument: (companyId: string | null, documentId: string | null) =>
      ["cash-linked-document", companyId ?? "no-company", documentId] as const,
    linkedDocumentLines: (companyId: string | null, documentId: string | null) =>
      ["cash-linked-document-lines", companyId ?? "no-company", documentId] as const,
    linkedDocumentEvents: (companyId: string | null, documentId: string | null) =>
      ["cash-linked-document-events", companyId ?? "no-company", documentId] as const,
    closuresHistory: (companyId: string | null) => ["cash-closures-history", companyId ?? "no-company"] as const,
    closureSales: (companyId: string | null, closureId: string | null) => ["cash-closure-sales", companyId ?? "no-company", closureId] as const,
  },
  billing: {
    settings: (companyId: string | null) => ["billing-settings", companyId ?? "no-company"] as const,
    diagnostics: (companyId: string | null) => ["billing-diagnostics", companyId ?? "no-company"] as const,
    pointsOfSale: (companyId: string | null) => ["billing-points-of-sale", companyId ?? "no-company"] as const,
    documents: (companyId: string | null) => ["billing-documents", companyId ?? "no-company"] as const,
    lines: (companyId: string | null, documentId: string | null) =>
      ["billing-document-lines", companyId ?? "no-company", documentId ?? "no-document"] as const,
    remitos: (companyId: string | null, idsKey: string) => ["billing-remitos", companyId ?? "no-company", idsKey] as const,
    activeSourceIds: (companyId: string | null) => ["billing-active-source-ids", companyId ?? "no-company"] as const,
  },
  settlements: {
    list: (companyId: string | null) => ["settlements", "list", companyId ?? "no-company"] as const,
    detail: (companyId: string | null, settlementId: string | null) =>
      ["settlements", "detail", companyId ?? "no-company", settlementId ?? "no-settlement"] as const,
    lines: (companyId: string | null, settlementId: string | null) =>
      ["settlements", "lines", companyId ?? "no-company", settlementId ?? "no-settlement"] as const,
    totals: (companyId: string | null, settlementId: string | null) =>
      ["settlements", "totals", companyId ?? "no-company", settlementId ?? "no-settlement"] as const,
  },
  documents: {
    customers: (companyId: string | null) => ["documents-customers", companyId ?? "no-company"] as const,
    technicians: (companyId: string | null) => ["documents", "technicians", companyId ?? "no-company"] as const,
    items: (companyId: string | null) => ["documents-items", companyId ?? "no-company"] as const,
    itemAliases: (companyId: string | null) => ["documents-item-aliases", companyId ?? "no-company"] as const,
    itemStock: (companyId: string | null) => ["documents-item-stock", companyId ?? "no-company"] as const,
    priceLists: (companyId: string | null) => ["documents-price-lists", companyId ?? "no-company"] as const,
    priceListItems: (companyId: string | null, priceListId: string) => ["documents-price-list-items", companyId ?? "no-company", priceListId] as const,
    priceListItemsAll: () => ["documents-price-list-items"] as const,
    list: (
      companyId: string | null,
      search: string,
      typeFilter: DocType | "ALL",
      statusFilter: DocStatus | "ALL",
      customerFilter = "ALL",
      technicianFilter = "ALL",
      from = "",
      to = "",
      page = 1,
      pageSize = 10,
    ) => ["documents", companyId ?? "no-company", search, typeFilter, statusFilter, customerFilter, technicianFilter, from, to, page, pageSize] as const,
    all: () => ["documents"] as const,
    detail: (companyId: string | null, documentId: string | null) =>
      ["documents", "detail", companyId ?? "no-company", documentId ?? "no-document"] as const,
    lines: (companyId: string | null, documentId: string | null) =>
      ["document-lines", companyId ?? "no-company", documentId] as const,
    events: (companyId: string | null, documentId: string | null) =>
      ["document-events", companyId ?? "no-company", documentId] as const,
    cashUsage: (companyId: string | null) =>
      ["documents", "cash-usage", companyId ?? "no-company"] as const,
    cashClosure: (companyId: string | null, businessDate: string | null) =>
      ["documents", "cash-closure", companyId ?? "no-company", businessDate ?? "no-date"] as const,
    budgetFollowUps: (companyId: string | null) =>
      ["documents", "budget-follow-ups", companyId ?? "no-company"] as const,
  },
  combos: {
    list: (companyId: string | null) => ["product-combos", companyId ?? "no-company"] as const,
    lines: (companyId: string | null, comboIdsKey: string) => ["combos", "lines", companyId ?? "no-company", comboIdsKey] as const,
    all: () => ["product-combos"] as const,
    linesAll: () => ["combos", "lines"] as const,
  },
  serviceDocuments: {
    company: (companyId: string | null) => ["service-documents", companyId ?? "no-company"] as const,
    customers: (companyId: string | null) => ["service-documents-customers", companyId ?? "no-company"] as const,
    list: (companyId: string | null, search: string, status: string, customerFilter = "ALL") =>
      ["service-documents", companyId ?? "no-company", search, status, customerFilter] as const,
    all: () => ["service-documents"] as const,
    detail: (companyId: string | null, documentId: string | null) =>
      ["service-document", companyId ?? "no-company", documentId ?? "no-document"] as const,
    lines: (companyId: string | null, documentId: string | null) =>
      ["service-document-lines", companyId ?? "no-company", documentId ?? "no-document"] as const,
    attachments: (companyId: string | null, documentId: string | null) =>
      ["service-document-attachments", companyId ?? "no-company", documentId ?? "no-document"] as const,
    shareLinks: (companyId: string | null, documentId: string | null) =>
      ["service-document-share-links", companyId ?? "no-company", documentId ?? "no-document"] as const,
    events: (companyId: string | null, documentId: string | null) =>
      ["service-document-events", companyId ?? "no-company", documentId ?? "no-document"] as const,
    eventProfiles: (companyId: string | null, userIds: string[]) =>
      ["service-document-event-profiles", companyId ?? "no-company", userIds] as const,
    public: (token: string | null) => ["public-service-document", token ?? "no-token"] as const,
  },
  profiles: {
    name: (userId: string | null) => ["profiles", "name", userId ?? "no-user"] as const,
  },
  serviceJobs: {
    all: () => ["service-jobs"] as const,
    company: (companyId: string | null) => ["service-jobs", companyId ?? "no-company"] as const,
    list: (
      companyId: string | null,
      search: string,
      status: string,
      technicianId: string,
      from: string,
      to: string,
      priority = "ALL",
      archived = "active",
    ) => ["service-jobs", companyId ?? "no-company", search, status, technicianId, from, to, priority, archived] as const,
    customers: (companyId: string | null) => ["service-jobs-customers", companyId ?? "no-company"] as const,
    technicians: (companyId: string | null) => ["service-jobs-technicians", companyId ?? "no-company"] as const,
  },
  technicians: {
    company: (companyId: string | null) => ["technicians", companyId ?? "no-company"] as const,
    dailyBoard: (companyId: string | null) =>
      ["technicians", companyId ?? "no-company", "daily-board-current"] as const,
    list: (
      companyId: string | null,
      search: string,
      statusFilter: "active" | "inactive" | "all",
    ) => ["technicians", companyId ?? "no-company", "list", search, statusFilter] as const,
    materialControl: {
      documents: (companyId: string | null, from: string, to: string) =>
        ["technicians", companyId ?? "no-company", "material-control", "documents", from, to] as const,
      lines: (companyId: string | null, documentIdsKey: string) =>
        ["technicians", companyId ?? "no-company", "material-control", "lines", documentIdsKey] as const,
      technicians: (companyId: string | null) =>
        ["technicians", companyId ?? "no-company", "material-control", "technicians"] as const,
      customers: (companyId: string | null) =>
        ["technicians", companyId ?? "no-company", "material-control", "customers"] as const,
      services: (companyId: string | null, serviceIdsKey: string) =>
        ["technicians", companyId ?? "no-company", "material-control", "services", serviceIdsKey] as const,
    },
  },
  stock: {
    recentItems: (companyId: string | null, userId: string | null | undefined) =>
      ["stock-recent-items", companyId ?? "no-company", userId ?? "no-user"] as const,
    itemSearch: (companyId: string | null, search: string) =>
      ["stock-item-search", companyId ?? "no-company", search] as const,
    current: (companyId: string | null, search: string) =>
      ["stock-current", companyId ?? "no-company", search] as const,
    allCurrent: () => ["stock-current"] as const,
    movements: (companyId: string | null) => ["stock-movements", companyId ?? "no-company"] as const,
    allMovements: () => ["stock-movements"] as const,
    costLots: (companyId: string, itemId: string) => ["stock-cost-lots", companyId, itemId] as const,
    allCostLots: () => ["stock-cost-lots"] as const,
    allRecentItems: () => ["stock-recent-items"] as const,
    allItemSearch: () => ["stock-item-search"] as const,
  },
  marketRadar: {
    trends: (companyId: string | null) => ["market-radar", "trends", companyId ?? "no-company"] as const,
    signals: (companyId: string | null) => ["market-radar", "signals", companyId ?? "no-company"] as const,
    items: (companyId: string | null) => ["market-radar", "items", companyId ?? "no-company"] as const,
  },
  pricing: {
    quickSearchAll: () => ["quick-price-search"] as const,
    catalogItems: (companyId: string | null) => ["pricing-catalog-items", companyId ?? "no-company"] as const,
    catalogItemsAll: () => ["pricing-catalog-items"] as const,
    base: (companyId: string | null) => ["pricing-base", companyId ?? "no-company"] as const,
    baseAll: () => ["pricing-base"] as const,
    baseHistory: (companyId: string | null) => ["pricing-base-history", companyId ?? "no-company"] as const,
    baseHistoryAll: () => ["pricing-base-history"] as const,
    lists: (companyId: string | null) => ["price-lists-v2", companyId ?? "no-company"] as const,
    listsAll: () => ["price-lists-v2"] as const,
    listCounts: (companyId: string | null) => ["price-list-counts", companyId ?? "no-company"] as const,
    listCountsAll: () => ["price-list-counts"] as const,
    listProducts: (companyId: string | null, listId: string | null) => ["price-list-products-v2", companyId ?? "no-company", listId] as const,
    listProductsAll: () => ["price-list-products-v2"] as const,
    listHistory: (companyId: string | null, listId: string | null) => ["price-list-history", companyId ?? "no-company", listId] as const,
    listHistoryAll: () => ["price-list-history"] as const,
    userProfiles: (userIds: string[]) => ["pricing-user-profiles", userIds] as const,
  },
  quotes: {
    customers: (companyId: string | null) => ["quotes-customers", companyId ?? "no-company"] as const,
    list: (companyId: string | null, search: string) => ["quotes", companyId ?? "no-company", search] as const,
    all: () => ["quotes"] as const,
    lines: (companyId: string | null, quoteId: string | null) => ["quote-lines", companyId ?? "no-company", quoteId] as const,
    linesAll: () => ["quote-lines"] as const,
  },
  suppliers: {
    company: (companyId: string | null) =>
      ["suppliers", companyId ?? "no-company"] as const,
    list: (companyId: string | null, search: string, statusFilter: "active" | "inactive" | "all") =>
      ["suppliers", companyId ?? "no-company", search, statusFilter] as const,
    listAll: () => ["suppliers"] as const,
    catalogs: (companyId: string | null, supplierId: string | null | undefined) =>
      ["supplier-catalogs", companyId ?? "no-company", supplierId] as const,
    catalogsAll: () => ["supplier-catalogs"] as const,
    catalogVersions: (companyId: string | null, supplierId: string | null | undefined) =>
      ["supplier-catalog-versions", companyId ?? "no-company", supplierId] as const,
    catalogVersionsAll: () => ["supplier-catalog-versions"] as const,
    catalogLines: (companyId: string | null, versionId: string | null, search: string) =>
      ["supplier-catalog-lines", companyId ?? "no-company", versionId, search] as const,
      catalogLinesVersion: (companyId: string | null, versionId: string | null) =>
        ["supplier-catalog-lines", companyId ?? "no-company", versionId] as const,
      reorderSuggestions: (companyId: string | null, versionId: string | null) =>
        ["supplier-reorder-suggestions", companyId ?? "no-company", versionId ?? "no-version"] as const,
    catalogLinesAll: () => ["supplier-catalog-lines"] as const,
  },
};
