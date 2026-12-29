import { downloadSupplierOriginal } from "../original-files";
import { useToast } from "@/hooks/use-toast";
import { normalizeWhatsappNumber } from "@/lib/whatsapp";
import { validQuantity } from "../cart";
import { useEffect, useState,type ReactNode } from "react";
import { Copy, Mail, MessageCircle, PackagePlus, Upload, ArrowLeft, ShoppingCart, Download } from "lucide-react";
import { DataState } from "@/components/common/DataState";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import type { StockRow } from "@/features/stock/types";
import { CountBadge, InfoBadge, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FilterToolbar, PageTabs, PageHeader } from "@/components/ui/page";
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
  companyId:string|null;
  catalogUiTab: "carga" | "historial" | "catalogo" | "pedidos" | "contacto";
  onCatalogUiTabChange: (value: "carga" | "historial" | "catalogo" | "pedidos" | "contacto") => void;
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
  onAddToCart?: (line: CatalogLine, quantity?:number) => void;
  onOpenCart?:()=>void;
  selectedIds?:Set<string>;
  stockRows?:StockRow[];
  stockAvailable?:boolean;
  canViewStock?:boolean;
  reorderError?:boolean;
  offerHistory?:Map<string,{cost:number;change:number}>;
  previousVersion?:SupplierCatalogVersion|null;
  offerHistoryLoading?:boolean;
  offerHistoryError?:boolean;
  historyError?:boolean;
  retryHistory?:()=>void;
  canEdit?:boolean;
  onEditSupplier?:()=>void;
  routeBusy?:boolean;
  cartNotice?: string;
  reorderSuggestions: SupplierReorderSuggestion[];
  isReorderSuggestionsLoading: boolean;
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
  {key:"catalogo" as const,label:"Catálogo"},
  {key:"historial" as const,label:"Listas y versiones"},
  {key:"carga" as const,label:"Importar lista"},
  {key:"pedidos" as const,label:"Órdenes"},
  {key:"contacto" as const,label:"Contacto"},
];

export function SupplierCatalogDialog({
  open,
  onOpenChange,
  selectedSupplier, companyId,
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
  onAddToCart,onOpenCart,selectedIds,stockRows,stockAvailable,canViewStock,reorderError,offerHistory,previousVersion,offerHistoryLoading,offerHistoryError,historyError,retryHistory,canEdit,onEditSupplier,routeBusy,
  cartNotice,
  reorderSuggestions,
  isReorderSuggestionsLoading,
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
  const {toast}=useToast();
  const [downloading,setDownloading]=useState(false);
  const downloadOriginal=async(version:SupplierCatalogVersion)=>{if(!companyId||downloading||version.original_status!=="AVAILABLE")return;setDownloading(true);try{await downloadSupplierOriginal(companyId,version.supplier_document_id);toast({title:"Descarga iniciada"});}catch(error){toast({title:"No se pudo descargar el original",description:error instanceof Error?error.message:"Reintentá más tarde.",variant:"destructive"});}finally{setDownloading(false);}};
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
  const [page,setPage]=useState(1);
  const [pageSize,setPageSize]=useState(20);
  const [currency,setCurrency]=useState<"ALL"|"ARS"|"USD">("ALL");
  const [linked,setLinked]=useState<"ALL"|"LINKED"|"UNLINKED">("ALL");
  const [reorderOpen,setReorderOpen]=useState(false);
  const [reviewedQty,setReviewedQty]=useState<Record<string,string>>({});
  const filtered=activeCatalogLines.filter(line=>(currency==="ALL"||line.currency===currency)&&(linked==="ALL"||(linked==="LINKED"?Boolean(line.matched_item_id):!line.matched_item_id)));
  const pagination=usePaginationSlice({items:filtered,page,pageSize});
  useEffect(()=>setPage(1),[activeVersionId,catalogSearch,currency,linked]);
  useEffect(()=>setReviewedQty({}),[activeVersionId]);
  const versions=Object.values(versionsByCatalog).flat();
  const visibleTabs=canEdit ? NAV_ITEMS : NAV_ITEMS.filter(tab=>tab.key!=="carga");
  const displayTab=!canEdit&&catalogUiTab==="carga"?"catalogo":catalogUiTab;
  if(!open)return null;

  return (
    <section className="min-w-0 space-y-4" aria-label="Ficha de proveedor">
      <PageHeader eyebrow="Compras / Proveedores" title={selectedSupplier?.name??"Proveedor"} subtitle="Catálogos, versiones, contactos y órdenes del proveedor." actions={<>
        <Button variant="outline" onClick={()=>onOpenChange(false)} disabled={routeBusy}><ArrowLeft className="mr-1 size-4"/>Volver</Button>
        {onOpenCart&&<Button variant="outline" onClick={onOpenCart} disabled={routeBusy}><ShoppingCart className="mr-1 size-4"/>Carrito</Button>}
        {canEdit&&<Button onClick={()=>onCatalogUiTabChange("carga")} disabled={routeBusy}><Upload className="mr-1 size-4"/>Importar lista</Button>}
      </>}/>
      {pendingImportNotice}
      <PageTabs tabs={visibleTabs.map(item=>({label:item.label,value:item.key}))} value={displayTab} onValueChange={value=>{if(!routeBusy)onCatalogUiTabChange(value as SupplierCatalogDialogProps["catalogUiTab"]);}}/>
      {historyError&&<DataState variant="error" title="No pudimos consultar las listas y versiones" actionLabel="Reintentar" onAction={retryHistory}/>}
      <section className="min-w-0 space-y-3">
          {displayTab === "carga" ? (
            <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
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
                      <Label>Título de la lista</Label>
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
                          XLSX, XLS, CSV, TXT, TSV y PDF · hasta 20 MB. Al archivar, se conserva el original privado.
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
                      <div className="font-medium">Última importación tabular</div>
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
                      Todavía no hay diagnóstico de importación en esta sesión.
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {displayTab === "historial" ? (
            <div className="min-w-0">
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
                    <p className="text-sm text-muted-foreground">Este proveedor todavía no tiene listas cargadas.</p>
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
                                Esta fuente todavía no tiene versiones visibles.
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
                                    {activeVersionId === version.id ? <StatusBadge tone="success">Seleccionada</StatusBadge> : null}
                                  </div>
                                  <div className="mt-3 grid gap-1 text-xs text-muted-foreground">
                                    <div>Origen: {version.file_name}</div><div>{version.original_status==="AVAILABLE"?"Archivo original conservado":version.original_status==="MISSING"?"Sin original disponible":"Original no verificado"}</div>
                                    <div>Tipo: {version.file_type.toUpperCase()}</div>
                                    <div>Ofertas importadas: {version.line_count}</div>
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

          {displayTab==="catalogo"&&<div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_310px]">
            <div className="min-w-0 space-y-3">
              {activeVersion?<div className="rounded-lg border bg-muted/20 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">{activeVersion.title??catalogTitleById.get(activeVersion.catalog_id)??"Listado"}</h2><p className="text-xs text-muted-foreground">Importado {formatDateTime(activeVersion.imported_at)} · {activeVersion.line_count} ofertas · {activeVersion.file_name}</p></div><div className="flex flex-wrap items-center gap-2"><StatusBadge tone="info">Versión seleccionada</StatusBadge>{activeVersion.original_status==="AVAILABLE"?<Button variant="outline" size="sm" disabled={downloading} onClick={()=>void downloadOriginal(activeVersion)}><Download className="mr-1 size-4"/>{downloading?"Verificando…":"Descargar original"}</Button>:<span className="text-xs text-muted-foreground">{activeVersion.original_status==="MISSING"?"Sin original disponible":"Original no verificado"}</span>}</div></div></div>:!isHistoryLoading&&!historyError&&<DataState variant="empty" title="Elegí una lista" description="Seleccioná una versión disponible o importá una nueva lista."/>}
              {activeVersion&&<FilterToolbar className="flex flex-wrap items-center gap-2">
                <div className="w-full min-w-0 md:flex-1 md:basis-48"><ClearableSearchInput aria-label="Buscar catálogo" value={catalogSearch} onValueChange={value=>onCatalogSearchChange(value.slice(0,300))} placeholder="Buscar producto, descripción o código…"/></div>
                <Select value={linked} onValueChange={(value:"ALL"|"LINKED"|"UNLINKED")=>setLinked(value)}><SelectTrigger className="w-full sm:w-44" aria-label="Filtrar vínculo"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ALL">Todos los vínculos</SelectItem><SelectItem value="LINKED">Vinculados</SelectItem><SelectItem value="UNLINKED">Sin vínculo</SelectItem></SelectContent></Select>
                <Select value={currency} onValueChange={(value:"ALL"|"ARS"|"USD")=>setCurrency(value)}><SelectTrigger className="w-full sm:w-32" aria-label="Filtrar moneda"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ALL">Monedas</SelectItem><SelectItem value="ARS">ARS</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent></Select>
              </FilterToolbar>}
              {cartNotice&&<p role="status" className="text-xs text-primary">{cartNotice}</p>}
              {offerHistoryLoading?<p className="text-xs text-muted-foreground">Consultando versión anterior…</p>:offerHistoryError?<p role="alert" className="text-xs text-destructive">No se pudo consultar el historial anterior. Las variaciones no se muestran.</p>:previousVersion?<p className="text-xs text-muted-foreground">Variación frente a {previousVersion.title??"versión anterior"} · {formatDateTime(previousVersion.imported_at)}. Solo ofertas con código, presentación, moneda y base fiscal equivalentes.</p>:null}
              {catalogError?<DataState variant="error" title="No se pudo cargar el catálogo" actionLabel="Reintentar" onAction={retryCatalog}/>:<SupplierCatalogLinesTable lines={pagination.pagedItems} footer={<DataTablePagination {...pagination} pageSize={pageSize} pageSizeOptions={[20,50,100]} onPageChange={setPage} onPageSizeChange={value=>{setPageSize(value);setPage(1);}} itemLabel="ofertas"/>} activeVersionId={activeVersionId} isLoading={isCatalogLoading||isHistoryLoading} quantities={lineQuantities} onQuantityChange={onLineQuantityChange} onAdd={onAddToCart} stockRows={stockRows} stockAvailable={stockAvailable} history={offerHistory} selectedIds={selectedIds}/>}
              {canViewStock&&activeVersion&&<div className="rounded-lg border bg-card p-3">
                <button type="button" className="flex w-full items-center justify-between gap-2 text-left" aria-expanded={reorderOpen} onClick={()=>setReorderOpen(value=>!value)}><span className="flex items-center gap-2 font-medium"><PackagePlus className="size-4"/>Reposición sugerida</span><span className="text-xs text-muted-foreground">{isReorderSuggestionsLoading?"Consultando…":reorderError?"No disponible":`${reorderSuggestions.length} candidatas`}</span></button>
                {reorderOpen&&<div className="mt-3 space-y-2"><p className="text-xs text-muted-foreground">Cobertura objetivo basada en salidas reales. Las cantidades sugeridas corresponden al stock, no a la presentación de compra. El saldo negativo requiere revisar movimientos; no genera sugerencias de compra.</p>{reorderError?<p role="alert" className="text-sm text-destructive">No pudimos consultar vínculos y movimientos.</p>:isReorderSuggestionsLoading?<p className="text-sm text-muted-foreground">Calculando…</p>:reorderSuggestions.length===0?<p className="text-sm text-muted-foreground">No hay sugerencias verificadas.</p>:<>
                  {onAddToCart&&<Button size="sm" variant="outline" disabled={!reorderSuggestions.some(s=>validQuantity(Number(reviewedQty[s.line.id]))&&!selectedIds?.has(s.line.id))} onClick={()=>reorderSuggestions.filter(s=>validQuantity(Number(reviewedQty[s.line.id]))&&!selectedIds?.has(s.line.id)).forEach(s=>onAddToCart(s.line,Number(reviewedQty[s.line.id])))}>Agregar cantidades revisadas</Button>}
                  {reorderSuggestions.map(suggestion=><div key={suggestion.line.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2"><div className="min-w-0"><strong className="block break-words text-sm">{suggestion.itemName}</strong><span className="text-xs text-muted-foreground">{suggestion.itemSku} · stock {suggestion.stock.toLocaleString("es-AR")} · salida mensual {suggestion.averageMonthlyOut.toLocaleString("es-AR",{maximumFractionDigits:1})}</span><p className="text-xs font-medium">Sugerencia: {suggestion.suggestedQuantity} {stockRows?.find(row=>row.item_id===suggestion.itemId)?.item_unit||"unidades de stock"}</p><span className="text-xs text-muted-foreground">{suggestion.line.presentation_raw??"Presentación no informada"}</span></div>{onAddToCart&&<div className="flex flex-wrap gap-2"><Input className="w-24" aria-label={`Cantidad de compra ${suggestion.itemName}`} value={reviewedQty[suggestion.line.id]??""} onChange={event=>setReviewedQty(current=>({...current,[suggestion.line.id]:event.target.value}))} placeholder="Cantidad" inputMode="numeric"/><Button size="sm" variant="outline" onClick={()=>onAddToCart(suggestion.line,Number(reviewedQty[suggestion.line.id]))} disabled={!validQuantity(Number(reviewedQty[suggestion.line.id]))||selectedIds?.has(suggestion.line.id)}>Agregar</Button></div>}</div>)}
                </>}</div>}
              </div>}
            </div>
            <aside className="space-y-3">
              <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Listas y versiones</CardTitle><CardDescription>Elegí qué versión consultar.</CardDescription></CardHeader><CardContent className="space-y-3">
                {isHistoryLoading?<p className="text-sm text-muted-foreground">Cargando…</p>:versions.length===0?<p className="text-sm text-muted-foreground">No hay listas importadas.</p>:versions.slice(0,5).map(version=><button key={version.id} type="button" className={cn("w-full rounded-md border px-3 py-2 text-left",version.id===activeVersionId&&"border-primary/40 bg-primary/5")} onClick={()=>onSelectVersion(version.id)}><div className="break-words text-sm font-medium">{version.title??catalogTitleById.get(version.catalog_id)}</div><div className="text-xs text-muted-foreground">{formatDateTime(version.imported_at)} · {version.line_count} ofertas</div>{version.id===activeVersionId&&<StatusBadge tone="info">Seleccionada</StatusBadge>}</button>)}
                <Button className="w-full" variant="outline" onClick={()=>onCatalogUiTabChange("historial")}>Ver todas las versiones</Button>
              </CardContent></Card>
              {canEdit&&<Card><CardHeader className="pb-2"><CardTitle className="text-sm">Nueva versión</CardTitle><CardDescription>PDF, Excel o CSV</CardDescription></CardHeader><CardContent className="space-y-3"><div className="rounded-lg border border-dashed p-3 text-center"><Upload className="mx-auto mb-2 size-5 text-muted-foreground"/><Button onClick={()=>onCatalogUiTabChange("carga")}>Importar lista</Button></div><ol className="list-decimal space-y-2 pl-4 text-sm text-muted-foreground"><li>Seleccionar archivo y fuente</li><li>Revisar columnas, moneda e IVA</li><li>Confirmar ofertas y publicar versión</li></ol></CardContent></Card>}
              <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Historial operativo</CardTitle></CardHeader><CardContent className="space-y-2"><p className="text-sm text-muted-foreground">Los precios de listas son ofertas. No son compras ni valorizan el stock por sí mismos.</p><Button className="w-full" variant="outline" onClick={()=>onCatalogUiTabChange("pedidos")}>Órdenes del proveedor</Button></CardContent></Card>
            </aside>
          </div>}
          {displayTab==="contacto"&& selectedSupplier&&<Card><CardHeader><CardTitle className="text-base">Información del proveedor</CardTitle></CardHeader><CardContent className="space-y-3"><dl className="grid gap-4 sm:grid-cols-2">{[["Razón social",selectedSupplier.legal_name],["CUIT",selectedSupplier.tax_id],["Contacto",selectedSupplier.contact_name],["Correo",selectedSupplier.email],["WhatsApp",normalizeWhatsappNumber(selectedSupplier.whatsapp)?`+${normalizeWhatsappNumber(selectedSupplier.whatsapp)}`:null],["Teléfono",selectedSupplier.phone],["Dirección",selectedSupplier.address],["IVA configurado",selectedSupplier.vat_rate!=null?`${selectedSupplier.vat_rate}%`:null],["Flete configurado",selectedSupplier.freight_rate!=null?`${selectedSupplier.freight_rate}%`:null],["Notas",selectedSupplier.notes]].map(([key,value])=><div key={key}><dt className="text-xs text-muted-foreground">{key}</dt><dd className="break-words text-sm">{value||"Sin informar"}</dd></div>)}</dl>{canEdit&&<Button onClick={onEditSupplier}>Editar proveedor</Button>}</CardContent></Card>}
          {displayTab==="pedidos"&&<Card><CardHeader><CardTitle className="text-base">Órdenes de compra</CardTitle></CardHeader><CardContent className="space-y-4">
            {lastPurchaseOrder&&<PurchaseOrderConfirmation order={lastPurchaseOrder}/>}
            {orderLines.length>0&&<><SupplierOrderTable rows={orderLines} onQuantityChange={onOrderQuantityChange} onRemove={onRemoveOrderItem}/><div className="flex flex-wrap gap-3">{Object.entries(orderTotalsByCurrency).map(([key,value])=><span key={key}>{key} {value.toLocaleString("es-AR",{minimumFractionDigits:2})} · precio de lista</span>)}</div><div className="flex flex-wrap gap-2"><Button onClick={onCreatePurchaseOrder} disabled={isCreatingPurchaseOrder||!activeVersionId}>Guardar borrador</Button><Button variant="outline" onClick={onCopyOrderMessage}><Copy className="mr-1 size-4"/>Copiar mensaje</Button><Button variant="outline" onClick={onOpenEmail}><Mail className="mr-1 size-4"/>Abrir correo</Button><Button variant="outline" onClick={onOpenWhatsApp}><MessageCircle className="mr-1 size-4"/>Abrir WhatsApp</Button></div></>}
            <PurchaseOrderHistory orders={purchaseOrders} isLoading={isPurchaseOrdersLoading} onOpen={order=>onViewPurchaseOrder(order.id)}/>
            <Button variant="outline" onClick={onGoToPurchaseOrders}>Ir a órdenes de compra</Button>
          </CardContent></Card>}
        </section>
    </section>
  );
}
