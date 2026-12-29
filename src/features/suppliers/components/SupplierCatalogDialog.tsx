import { useEffect, useState,type ReactNode } from "react";
import { Copy, Mail, MessageCircle, PackagePlus, Search, Upload } from "lucide-react";
import { DataState } from "@/components/common/DataState";
import { EntityDialog } from "@/components/common/EntityDialog";
import { CountBadge, InfoBadge, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FilterToolbar, PageTabs } from "@/components/ui/page";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { SupplierCatalogLinesTable } from "@/features/suppliers/components/SupplierCatalogLinesTable";
import { SupplierOrderTable } from "@/features/suppliers/components/SupplierOrderTable";
import { PurchaseOrderConfirmation } from "@/features/purchase-orders/PurchaseOrderConfirmation";
import { PurchaseOrderHistory } from "@/features/purchase-orders/PurchaseOrderHistory";
import type { SupplierPurchaseOrder } from "@/features/purchase-orders/types";
import type {
  CatalogLine,
  NormalizeDiagnostics,
  OrderLine,
  ParsePdfProgress,
  Supplier,
  SupplierCatalog,
  SupplierCatalogVersion,
  SupplierReorderSuggestion,
} from "@/features/suppliers/types";
import { formatDateTime } from "@/lib/formatters";

type SupplierCatalogDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedSupplier: Supplier | null;
  catalogUiTab: "carga" | "historial" | "catalogo";
  onCatalogUiTabChange: (value: "carga" | "historial" | "catalogo") => void;
  documentTitle: string;
  onDocumentTitleChange: (value: string) => void;
  documentNotes: string;
  onDocumentNotesChange: (value: string) => void;
  selectedCatalogId: string;
  onSelectedCatalogIdChange: (value: string) => void;
  selectedFile: File | null;
  onSelectedFileChange: (file: File | null) => void;
  onUpload: (sheet?: string) => void;
  isUploading: boolean;
  pendingImportNotice?:ReactNode;
  pdfProgress: ParsePdfProgress | null;
  lastDiagnostics: NormalizeDiagnostics | null;
  onOpenDropDetail: () => void;
  catalogs: SupplierCatalog[];
  isHistoryLoading: boolean;
  versionsByCatalog: Record<string, SupplierCatalogVersion[]>;
  activeVersionId: string | null;
  onSelectVersion: (versionId: string) => void;
  activeVersion: SupplierCatalogVersion | null;
  catalogTitleById: Map<string, string>;
  catalogSearch: string;
  onCatalogSearchChange: (value: string) => void;
  isCatalogLoading: boolean;
  catalogError?: boolean;
  retryCatalog?: () => void;
  activeCatalogLines: CatalogLine[];
  lineQuantities: Record<string, number>;
  onLineQuantityChange: (lineId: string, value: string) => void;
  onAddToOrder: (line: CatalogLine, quantity?: number) => void;
  onAddToCart?: (line: CatalogLine) => void;
  cartNotice?: string;
  reorderSuggestions: SupplierReorderSuggestion[];
  isReorderSuggestionsLoading: boolean;
  onAddReorderSuggestions: (suggestions: SupplierReorderSuggestion[]) => void;
  onViewPurchaseOrder: (orderId: string) => void;
  onGoToPurchaseOrders: () => void;
  orderLines: OrderLine[];
  orderTotalsByCurrency: Record<string, number>;
  onOrderQuantityChange: (lineId: string, value: string) => void;
  onRemoveOrderItem: (lineId: string) => void;
  onCopyOrderMessage: () => void;
  onOpenEmail: () => void;
  onOpenWhatsApp: () => void;
  purchaseOrders: SupplierPurchaseOrder[];
  isPurchaseOrdersLoading: boolean;
  isCreatingPurchaseOrder: boolean;
  lastPurchaseOrder: SupplierPurchaseOrder | null;
  onCreatePurchaseOrder: () => void;
};

const NAV_ITEMS = [
  {
    key: "carga" as const,
    label: "Fuentes",
  },
  {
    key: "historial" as const,
    label: "Versiones",
  },
  {
    key: "catalogo" as const,
    label: "Catalogo y pedido",
  },
];

export function SupplierCatalogDialog({
  open,
  onOpenChange,
  selectedSupplier,
  catalogUiTab,
  onCatalogUiTabChange,
  documentTitle,
  onDocumentTitleChange,
  documentNotes,
  onDocumentNotesChange,
  selectedCatalogId,
  onSelectedCatalogIdChange,
  selectedFile,
  onSelectedFileChange,
  onUpload,
  isUploading,pendingImportNotice,
  pdfProgress,
  lastDiagnostics,
  onOpenDropDetail,
  catalogs,
  isHistoryLoading,
  versionsByCatalog,
  activeVersionId,
  onSelectVersion,
  activeVersion,
  catalogTitleById,
  catalogSearch,
  onCatalogSearchChange,
  isCatalogLoading,
  catalogError, retryCatalog,
  activeCatalogLines,
  lineQuantities,
  onLineQuantityChange,
  onAddToOrder,
  onAddToCart,
  cartNotice,
  reorderSuggestions,
  isReorderSuggestionsLoading,
  onAddReorderSuggestions,
  onViewPurchaseOrder,
  onGoToPurchaseOrders,
  orderLines,
  orderTotalsByCurrency,
  onOrderQuantityChange,
  onRemoveOrderItem,
  onCopyOrderMessage,
  onOpenEmail,
  onOpenWhatsApp,
  purchaseOrders,
  isPurchaseOrdersLoading,
  isCreatingPurchaseOrder,
  lastPurchaseOrder,
  onCreatePurchaseOrder,
}: SupplierCatalogDialogProps) {
  const [sheets,setSheets] = useState<string[]>([]);
  const [selectedSheet,setSelectedSheet] = useState<string>();
  const [sheetError,setSheetError] = useState<string>();
  const [loadingSheets,setLoadingSheets] = useState(false);
  const isExcel = /\.xlsx?$/i.test(selectedFile?.name ?? "");
  useEffect(()=>{
    let alive = true;
    setSheets([]);setSelectedSheet(undefined);setSheetError(undefined);setLoadingSheets(false);
    if (!selectedFile || !isExcel) return;
    setLoadingSheets(true);
    void import("@/lib/importers/catalogImporter").then(module=>module.listSupplierExcelSheets(selectedFile)).then(names=>{
      if (alive) { setSheets(names);setSelectedSheet(names[0]); }
    }).catch(error=>{ if(alive) setSheetError(error instanceof Error ? error.message : "No se pudieron leer las hojas."); }).finally(()=>{if(alive) setLoadingSheets(false);});
    return ()=>{alive=false;};
  },[selectedFile,isExcel]);
  const showOrderPanel = orderLines.length > 0 || Boolean(lastPurchaseOrder) || purchaseOrders.length > 0;

  return (
    <EntityDialog
      open={open}
      onOpenChange={onOpenChange}
      title={selectedSupplier?.name ? `Proveedor: ${selectedSupplier.name}` : "Proveedor"}
      contentClassName="grid h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-[1500px] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-2rem)]"
      headerClassName="border-b px-5 py-4 pr-12 text-left"
      bodyClassName="min-h-0 overflow-hidden"
    >
      <div className="flex h-full min-h-0 flex-col bg-muted/10">
        {pendingImportNotice&&<div className="shrink-0 p-2">{pendingImportNotice}</div>}
        <div className="shrink-0 border-b bg-background">
          <div className="px-3 py-2 sm:px-5">
            <PageTabs
              tabs={NAV_ITEMS.map((item) => ({ label: item.label, value: item.key }))}
              value={catalogUiTab}
              onValueChange={(value) => onCatalogUiTabChange(value as SupplierCatalogDialogProps["catalogUiTab"])}
            />
          </div>
        </div>

        <section className="min-h-0 flex-1 overflow-hidden bg-background">
          {catalogUiTab === "carga" ? (
            <div className="grid h-full min-h-0 gap-4 overflow-y-auto p-4 xl:grid-cols-[minmax(0,1fr)_320px]">
              <Card className="min-h-0">
                <CardHeader>
                  <CardTitle className="text-base">Nueva fuente del proveedor</CardTitle>
                  <CardDescription>
                    PDF, Excel o CSV.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Titulo interno</Label>
                      <Input
                        value={documentTitle}
                        onChange={(event) => onDocumentTitleChange(event.target.value)}
                        placeholder="Lista Febrero 2026 contado"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Agregar a fuente existente</Label>
                      <Select value={selectedCatalogId} onValueChange={onSelectedCatalogIdChange}>
                        <SelectTrigger>
                          <SelectValue placeholder="Crear nueva fuente" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="new">Crear nueva fuente</SelectItem>
                          {catalogs.map((catalog) => (
                            <SelectItem key={catalog.id} value={catalog.id}>
                              {catalog.title}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Notas</Label>
                    <Input
                      value={documentNotes}
                      onChange={(event) => onDocumentNotesChange(event.target.value)}
                      placeholder="Ej: contado, lista oficial, promo, actualizado por proveedor"
                    />
                  </div>

                  <div className="rounded-2xl border border-dashed bg-muted/20 p-5">
                    <div className="space-y-3">
                      <div>
                        <div className="font-medium">Archivo a procesar</div>
                        <div className="text-sm text-muted-foreground">
                          Se soportan `.xlsx`, `.xls`, `.csv`, `.txt`, `.tsv` y `.pdf`.
                        </div>
                      </div>
                      <Input
                        type="file"
                        accept=".xlsx,.xls,.csv,.txt,.tsv,.pdf"
                        onChange={(event) => onSelectedFileChange(event.target.files?.[0] ?? null)}
                      />
                      {selectedFile ? (
                        <div className="rounded-lg border bg-background p-3 text-sm">
                          <div className="font-medium">{selectedFile.name}</div>
                          <div className="text-muted-foreground">
                            {(selectedFile.size / 1024).toFixed(1)} KB
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    {isExcel && <div className="w-full space-y-2">
                      <Label htmlFor="supplier-excel-sheet">Hoja de Excel</Label>
                      <Select value={selectedSheet} onValueChange={setSelectedSheet} disabled={loadingSheets || Boolean(sheetError) || isUploading}><SelectTrigger id="supplier-excel-sheet"><SelectValue placeholder={loadingSheets ? "Leyendo hojas…" : "Elegí una hoja"} /></SelectTrigger><SelectContent>{sheets.map(name=><SelectItem key={name} value={name}>{name}</SelectItem>)}</SelectContent></Select>
                      {sheetError && <p role="alert" className="text-sm text-destructive">{sheetError}</p>}
                      <p className="text-xs text-muted-foreground">Se importará sólo la hoja elegida, sin filas ocultas.</p>
                    </div>}
                    <Button onClick={()=>onUpload(isExcel ? selectedSheet : undefined)} disabled={Boolean(pendingImportNotice) || isUploading || !selectedFile || (isExcel && (!selectedSheet || loadingSheets || Boolean(sheetError)))}>
                      <Upload className="mr-2 h-4 w-4" />
                      {isUploading ? "Procesando fuente..." : "Procesar listado"}
                    </Button>
                    {pdfProgress ? (
                      <InfoBadge>
                        {pdfProgress.message}
                      </InfoBadge>
                    ) : null}
                  </div>
                </CardContent>
              </Card>

              <Card className="h-fit">
                <CardHeader>
                  <CardTitle className="text-base">Control de calidad</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  {lastDiagnostics ? (
                    <div className="rounded-lg border p-3">
                      <div className="font-medium">Ultima importacion tabular</div>
                      <div className="mt-2 space-y-1 text-muted-foreground">
                        <div>Filas validas: {lastDiagnostics.keptRows} / {lastDiagnostics.totalRows}</div>
                        <div>Sin descripcion: {lastDiagnostics.dropped_missingDesc}</div>
                        <div>Precio invalido: {lastDiagnostics.dropped_invalidPrice}</div>
                        <div>Precio menor o igual a 0: {lastDiagnostics.dropped_priceLE0}</div>
                      </div>
                      {lastDiagnostics.keptRows < 10 ? (
                        <Button type="button" variant="link" className="mt-2 h-auto p-0 text-xs" onClick={onOpenDropDetail}>
                          Ver detalle de filas descartadas
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="rounded-lg border p-3 text-muted-foreground">
                      Todavia no hay diagnostico de importacion en esta sesion.
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {catalogUiTab === "historial" ? (
            <div className="h-full overflow-auto p-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Fuentes y versiones</CardTitle>
                  <CardDescription>
                    Elegí la versión activa.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {isHistoryLoading ? <p className="text-sm text-muted-foreground">Cargando historial...</p> : null}
                  {!isHistoryLoading && catalogs.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Este proveedor todavia no tiene fuentes cargadas.</p>
                  ) : null}
                  {!isHistoryLoading
                    ? catalogs.map((catalog) => (
                        <div key={catalog.id} className="rounded-2xl border bg-muted/10 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="font-semibold">{catalog.title}</div>
                              <div className="text-xs text-muted-foreground">
                                Creado {formatDateTime(catalog.created_at)}
                              </div>
                            </div>
                            <CountBadge>{(versionsByCatalog[catalog.id] ?? []).length} versiones</CountBadge>
                          </div>

                          <div className="mt-4 grid gap-3 lg:grid-cols-2">
                            {(versionsByCatalog[catalog.id] ?? []).length === 0 ? (
                              <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                                Esta fuente todavia no tiene versiones visibles.
                              </div>
                            ) : (
                              (versionsByCatalog[catalog.id] ?? []).map((version) => (
                                <button
                                  type="button"
                                  key={version.id}
                                  onClick={() => onSelectVersion(version.id)}
                                  className={cn(
                                    "rounded-xl border p-4 text-left transition-colors",
                                    activeVersionId === version.id
                                      ? "border-primary bg-primary/6"
                                      : "bg-background hover:border-primary/40",
                                  )}
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <div>
                                      <div className="font-medium">
                                        {version.title ?? catalog.title}
                                      </div>
                                      <div className="mt-1 text-xs text-muted-foreground">
                                        {formatDateTime(version.imported_at)}
                                      </div>
                                    </div>
                                    {activeVersionId === version.id ? <StatusBadge tone="success">Activa</StatusBadge> : null}
                                  </div>
                                  <div className="mt-3 grid gap-1 text-xs text-muted-foreground">
                                    <div>Archivo: {version.file_name}</div>
                                    <div>Tipo: {version.file_type.toUpperCase()}</div>
                                    <div>Items importados: {version.line_count}</div>
                                  </div>
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      ))
                    : null}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {catalogUiTab === "catalogo" ? (
            <div
              className={cn(
                "grid h-full min-h-0 gap-3 overflow-y-auto p-3 sm:p-4 xl:overflow-hidden",
                showOrderPanel && "xl:grid-cols-[minmax(0,1fr)_360px]",
              )}
            >
              <Card className="min-h-[24rem] min-w-0 flex flex-col xl:min-h-0">
                <CardHeader className="gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <CardTitle className="text-base">Catalogo consolidado</CardTitle>
                      <CardDescription>
                        {activeVersion
                          ? `Version activa: ${activeVersion.title ?? catalogTitleById.get(activeVersion.catalog_id) ?? "Listado"}`
                          : "Selecciona una version desde la seccion Versiones."}
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {orderLines.length > 0 ? <CountBadge>{orderLines.length} en el pedido</CountBadge> : null}
                      {activeVersion ? (
                        <span className="text-xs text-muted-foreground">
                          Importado el {formatDateTime(activeVersion.imported_at)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  {cartNotice && <p role="status" className="text-xs font-medium text-primary">{cartNotice}</p>}
                  {activeVersionId ? (
                    <div className="rounded-xl border bg-muted/20 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 text-sm font-medium">
                            <PackagePlus className="h-4 w-4" />
                            Reposicion sugerida
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Cobertura objetivo de 30 dias segun salidas reales. Solo usa vinculos confirmados o coincidencias exactas y unicas.
                          </p>
                        </div>
                        {reorderSuggestions.length > 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => onAddReorderSuggestions(reorderSuggestions)}
                          >
                            Agregar las {reorderSuggestions.length}
                          </Button>
                        ) : null}
                      </div>
                      <div className="mt-3 max-h-44 space-y-2 overflow-y-auto">
                        {isReorderSuggestionsLoading ? (
                          <div className="text-sm text-muted-foreground">Calculando con movimientos de stock...</div>
                        ) : reorderSuggestions.length === 0 ? (
                          <div className="text-sm text-muted-foreground">
                            No hay faltantes con rotacion comprobada que puedan vincularse de forma segura a esta lista.
                          </div>
                        ) : reorderSuggestions.map((suggestion) => (
                          <div key={suggestion.line.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background p-2.5">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">{suggestion.itemName}</div>
                              <div className="text-xs text-muted-foreground">
                                {suggestion.itemSku || "Sin SKU"} · stock {suggestion.stock.toLocaleString("es-AR")} · salida mensual {suggestion.averageMonthlyOut.toLocaleString("es-AR", { maximumFractionDigits: 1 })} · cobertura {suggestion.daysOfCover.toLocaleString("es-AR", { maximumFractionDigits: 0 })} dias
                              </div>
                              <div className="mt-1 text-[11px] text-muted-foreground">
                                Vinculo: {suggestion.matchReason === "CONFIRMED" ? "confirmado" : suggestion.matchReason === "SKU" ? "SKU exacto" : "nombre exacto"}
                              </div>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => onAddToOrder(suggestion.line, suggestion.suggestedQuantity)}
                            >
                              Agregar {suggestion.suggestedQuantity}
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <FilterToolbar className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder="Buscar por descripcion o codigo"
                      value={catalogSearch}
                      onChange={(event) => onCatalogSearchChange(event.target.value)}
                      disabled={!activeVersionId}
                      className="pl-9"
                    />
                  </FilterToolbar>
                </CardHeader>
                <CardContent className="min-h-0 flex-1">
                  <div className="h-full min-h-0 overflow-auto rounded-xl border">
                    {catalogError ? <DataState variant="error" title="No se pudo cargar el catálogo" actionLabel="Reintentar" onAction={retryCatalog} /> : <>
                    <p className="mb-2 text-xs text-muted-foreground">Se muestran hasta 250 resultados. La búsqueda revisa todo el catálogo seleccionado.</p>
                    <SupplierCatalogLinesTable
                      lines={activeCatalogLines}
                      activeVersionId={activeVersionId}
                      isLoading={isCatalogLoading}
                      quantities={lineQuantities}
                      onQuantityChange={onLineQuantityChange}
                      onAdd={onAddToOrder}
                  onAddToCart={onAddToCart}
                    /></>}
                  </div>
                </CardContent>
              </Card>

              {orderLines.length > 0 ? <Card className="min-h-[24rem] min-w-0 flex flex-col xl:min-h-0">
                <CardHeader>
                  <CardTitle className="text-base">Pedido al proveedor</CardTitle>
                </CardHeader>
                <CardContent className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto">
                  {lastPurchaseOrder ? <PurchaseOrderConfirmation order={lastPurchaseOrder} /> : null}
                  <div className="min-h-[240px] overflow-auto rounded-xl border">
                    <SupplierOrderTable
                      rows={orderLines}
                      onQuantityChange={onOrderQuantityChange}
                      onRemove={onRemoveOrderItem}
                    />
                  </div>

                  <div className="rounded-xl border bg-muted/20 p-4">
                    <div className="text-sm text-muted-foreground">Importe de lista · antes de normalizar IVA y flete</div>
                    <div className="mt-3 grid gap-2">
                      {Object.entries(orderTotalsByCurrency).length > 0 ? (
                        Object.entries(orderTotalsByCurrency)
                          .sort(([left], [right]) => left.localeCompare(right))
                          .map(([currency, total]) => (
                            <div key={currency} className="flex items-center justify-between gap-3 text-sm">
                              <span className="font-medium text-muted-foreground">{currency}</span>
                              <span className="text-lg font-semibold">
                                {total.toLocaleString("es-AR", { minimumFractionDigits: 2 })}
                              </span>
                            </div>
                          ))
                      ) : (
                        <div className="text-lg font-semibold">0.00</div>
                      )}
                    </div>
                  </div>

                  {!selectedSupplier?.whatsapp || !selectedSupplier?.email ? (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-700">
                      {!selectedSupplier?.whatsapp && !selectedSupplier?.email
                        ? "Este proveedor no tiene WhatsApp ni email configurados. Puedes copiar el mensaje, pero no abrir envio directo."
                        : !selectedSupplier?.whatsapp
                          ? "Este proveedor no tiene WhatsApp configurado. Puedes copiar el mensaje o usar email."
                          : "Este proveedor no tiene email configurado. Puedes copiar el mensaje o usar WhatsApp."}
                    </div>
                  ) : null}

                  <div className="grid gap-2">
                    <Button onClick={onCreatePurchaseOrder} disabled={isCreatingPurchaseOrder || !activeVersionId}>
                      {isCreatingPurchaseOrder ? "Generando orden..." : "Generar orden de compra"}
                    </Button>
                    <Button variant="outline" onClick={onCopyOrderMessage}>
                      <Copy className="mr-2 h-4 w-4" />
                      Copiar mensaje
                    </Button>
                    <Button variant="outline" onClick={onOpenEmail}>
                      <Mail className="mr-2 h-4 w-4" />
                      Enviar por email
                    </Button>
                    <Button onClick={onOpenWhatsApp}>
                      <MessageCircle className="mr-2 h-4 w-4" />
                      Enviar por WhatsApp
                    </Button>
                  </div>
                </CardContent>
              </Card> : null}
              {orderLines.length === 0 && (lastPurchaseOrder || purchaseOrders.length > 0) ? (
                <Card className="min-h-[20rem] min-w-0 xl:min-h-0 xl:overflow-auto">
                  <CardHeader>
                    <CardTitle className="text-base">Órdenes de compra</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {lastPurchaseOrder ? <PurchaseOrderConfirmation order={lastPurchaseOrder} /> : null}
                    {lastPurchaseOrder ? (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => onViewPurchaseOrder(lastPurchaseOrder.id)}>Ver orden generada</Button>
                        <Button size="sm" variant="outline" onClick={onGoToPurchaseOrders}>Ir a órdenes de compra</Button>
                      </div>
                    ) : null}
                    <PurchaseOrderHistory
                      orders={purchaseOrders}
                      isLoading={isPurchaseOrdersLoading}
                      onOpen={(order) => onViewPurchaseOrder(order.id)}
                    />
                  </CardContent>
                </Card>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
    </EntityDialog>
  );
}
