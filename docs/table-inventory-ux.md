# Stock Sur: inventario de cobertura por tabla (staging 346c8a6f9bf7847fb99bcfcd2160f748e61f863a)
Revisión de cada DataTable/Table/HTML table y grilla tabular operativa. C = evidencia código/diff; T por suite o prueba focal no equivale verificaciones reales. IDs estables en DOM. Parches de modal/root se integran aparte.

Contrato: list 40px cabecera / 48px fila mínima; ledger mismo estilo, 40px compacta sólo si lectura/operaciones anchas; editor controles editables/labels, import preserva columnas dinámicas, preview conserva documento y estilos aprobados. Acciones 36px desktop/44px móvil. Cards sólo listas cortas sin perder datos/acciones; scroll local en tabla ancha. No cambia lógica fiscal, permisos, datos, stock/caja.

| ID | Componente fuente | Patrón | Antes → después (evidencia C) |
|---|---|---|---|
| customers-list | src/features/customers/components/CustomersDataTable.tsx | list | Contacto duplicado, acciones angostas, filtro/pie separado → contacto una vez, labels fiscales humanos, CUIT completo, acciones amplias, búsqueda limpiable y paginación integrada. |
| customer-activity | src/features/customers/components/CustomerWorkspaceDetail.tsx | list | Historial comercial de la ficha: documentos, servicios o Caja en páginas de servidor; referencia, estado, fecha, importe y apertura contextual, con cards móviles. |
| items-list | src/features/items/components/ItemsDataTable.tsx | list | Ancho fijo y atributos repetidos → densidad canónica, atributo inline sólo cuando columna oculta, acciones y cards. |
| budget-follow-up-agenda | src/pages/BudgetFollowUpAgenda.tsx | list | Agenda de presupuestos comerciales; DataTable compacta, paginación servidor, cards móviles. |
| documents-list | src/features/documents/components/DocumentsDataTable.tsx | list | Anchos fijos, botones y filas distintos → tokens y cards propias, conserva menú, presupuesto rápido y toggle IVA. |
| service-documents-list | src/pages/ServiceDocuments.tsx | list | Acciones h8 y filas variables → tamaño común y cards propias. |
| occasional-operations | src/pages/OccasionalCustomer.tsx | list | Iconos h8 → RowActionButton accesible; conserva operación fiscal condicional. |
| suppliers-list | src/features/suppliers/components/SuppliersTable.tsx | list | Contacto repetido y columnas ocultas → información una vez, todas columnas y acciones disponibles. |
| supplier-catalog-lines | src/features/suppliers/components/SupplierCatalogLinesTable.tsx | editor | Panel lateral con tabla ancha → editor con cards estrechas. |
| supplier-mapping-preview | src/features/suppliers/components/SupplierMappingPreviewTable.tsx | import | Preview propia → cabecera y celdas comunes; columnas dinámicas. |
| supplier-dropped-rows | src/features/suppliers/components/SupplierDroppedRowsTable.tsx | import | Preview propia → estado vacío y tokens comunes. |
| supplier-comparison-offers | src/features/suppliers/components/SupplierComparison.tsx | ledger | Proveedor/descripción cortados → texto completo y acciones, preserva ranking, IVA/monedas. |
| supplier-order-selection | src/features/suppliers/components/SupplierOrderTable.tsx | editor | Bandeja 360px editable → tarjetas homogéneas, cantidad y acción sin tabla ancha. |
| supplier-global-cart | src/features/suppliers/components/SupplierCartWorkspace.tsx | editor | Cantidades por proveedor y moneda, IVA/flete separados y creación explícita de borrador. |
| supplier-extraction-review | src/features/suppliers/components/SupplierExtractionReviewDialog.tsx | import | Grilla editable propia → fila/etiquetas comunes; preserva errores. |
| purchase-orders-list | src/features/purchase-orders/workspace/PurchaseOrdersWorkspace.tsx | list | Proveedor repetido y costos/estado ocultos → todos los datos y acciones, mobile cards. |
| purchase-order-detail-lines | src/features/purchase-orders/workspace/PurchaseOrderDetailWorkspace.tsx | editor | Detalle con estilo propio → tabla editor común y montos. |
| purchase-order-editor-lines | src/pages/PurchaseOrderEditor.tsx | editor | Grilla editable → contrato editor y acciones; no tocar cálculos. |
| stock-current | src/features/stock/components/StockCurrentTable.tsx | list | SKU repetido/ancho rígido → una vez, cifras tabulares y scroll interno. |
| stock-cost-lots | src/features/stock/components/StockCostLotsDialog.tsx | ledger | Lotes FIFO de consulta, costos documentados y saldo sin costo/negativo; sin inferir valores contables. |
| stock-summary | src/features/stock/components/StockSummaryWorkspace.tsx | list | Alertas únicas por producto, filtros por prioridad y motivo, cobertura y acciones de consulta. |
| stock-movements | src/features/stock/components/StockMovementsTable.tsx | list | Densidad y números propios → ledger común y cifras tabulares. |
| base-price-list | src/features/price-lists/components/BasePricesTable.tsx | ledger | Min-width artificial → ancho por columnas, ledger y scroll local. |
| price-lists-directory | src/pages/PriceLists.tsx | list | Directorio de listas reemplaza tarjetas profundas por tabla y cards mobile con mismas métricas, estado y acciones. |
| price-list-products | src/features/price-lists/components/PriceListProductsTable.tsx | ledger | Ancho/celdas propias → ledger común. |
| price-list-history | src/features/price-lists/components/PriceListDetailDialog.tsx | ledger | Pseudo-tabla uppercase → Table semántica, labels y vacío. |
| cash-sales-list | src/features/cash/components/CashSalesTab.tsx | list | Tabla desktop → cards móviles sin pérdida, unifica acciones. |
| cash-expenses-list | src/features/cash/components/CashExpensesTab.tsx | list | Tamaño/texto propio → misma cabecera, botones y cards. |
| cash-closure-history | src/features/cash/components/CashHistoryTab.tsx | list | Cierres guardados, filtros previos a paginación, fecha de corte y conteos. |
| cash-closure-sales | src/features/cash/components/CashClosureSalesTable.tsx | ledger | Detalle cierre → compacto G declarado, importes alineados. |
| cash-totals | src/pages/CashTotals.tsx | ledger | Tabla personal → ledger y montos alineados. |
| customer-account-ledger | src/pages/CustomerAccount.tsx | ledger | Historial ancho → ledger compacto, scroll local. |
| customer-account-detail | src/features/customers/components/CustomerAccountDialog.tsx | ledger | Raw origin/type, doble overflow → labels humanos y tabla común (patch modal). |
| quotes-list | src/features/quotes/components/QuotesTable.tsx | list | Iconos/moneda propios → RowActionButton y MoneyCell, cards. |
| quote-editor-lines | src/features/quotes/components/QuoteEditorDialog.tsx | editor | Inputs estrechos sin labels → grilla editor con campos etiquetados (patch modal). |
| internal-document-lines | src/components/common/LineItemsTable.tsx | ledger | Zebra, padding 3.5 y mono → tokens y tabular. |
| documents-editor-lines | src/features/documents/components/DocumentsEditorDialog.tsx | editor | Header sticky custom → contrato editor; manual, IVA y cantidades intactos. |
| documents-preview-lines | src/features/documents/components/DocumentsPreviewDialog.tsx | preview | Familia documental P, artículo HTML compartido con PDF/público y registro del contenedor JSX; columnas/IVA/total preservados, lectura responsive. |
| service-editor-lines | src/pages/ServiceDocuments.tsx | editor | h8/py1 y cards dispares → actions 36/44, labels y inputs. |
| service-preview-lines | src/features/services/components/ServiceDocumentPreviewDialog.tsx | preview | Cabecera negra → familia documental clara; títulos, subtítulos y precios condicionales intactos (patch modal). |
| jobs-list | src/pages/ServiceJobs.tsx | list | Tabla/las tarjetas con nombre truncado → cabecera y tarjetas comunes, texto completo. |
| technicians-list | src/pages/Technicians.tsx | list | Ancho fijo → cards con todos datos y acciones. |
| work-material-reconciliation | src/features/service-jobs/components/WorkMaterialsPanel.tsx | ledger | Conciliación por retiro y línea; cantidades, estados y acciones; tarjetas móviles equivalentes. |
| technician-materials | src/pages/Technicians.tsx | ledger | Densidad propia → ledger compacto. |
| technician-control-summary | src/pages/Technicians.tsx | ledger | Cabecera desigual → ledger compacto, vacío. |
| technician-control-movements | src/pages/Technicians.tsx | ledger | Estilo/labels propios → ledger compacto y labels humanos. |
| technician-document-detail | src/pages/Technicians.tsx | ledger | Ancho mínimo en modal → ledger compacto con campos preservados. |
| settlement-income | src/pages/Settlements.tsx | ledger | Títulos uppercase, doble scroll y acciones pequeñas → encabezados completos, región accesible, acciones. |
| settlement-expenses | src/pages/Settlements.tsx | ledger | Igual variante egresos → región y pie comunes. |
| combo-editor-lines | src/pages/Combos.tsx | editor | Campos y acciones dispares → Table editor y estados. |
| import-preview | src/features/imports/components/ImportsPreviewTable.tsx | import | Preview sin patrón → import canónico. |
| import-archived-lines | src/features/imports/components/ImportVersionHistory.tsx | import | Consulta de versión archivada; no modifica precios. |
| import-reviewed-rows | src/features/imports/components/ReviewedPriceRows.tsx | import | Revisión de cambios y vínculos antes de archivar. |
| legacy-catalog-preview | src/features/imports/components/LegacyCatalogTable.tsx | import | Preview sin patrón → import canónico. |
| dashboard-top-products | src/features/index/components/DashboardPeriodInsights.tsx | ledger | Ranking con padding propio → lista compacta comparativa. |
| users-access | src/features/users/components/UsersAccessTable.tsx | list | Columnas ocultas/error falsa ausencia → todas las columnas, cards y error. |
| companies-list | src/features/users/components/CompaniesManagementCard.tsx | list | Admin propia → patrón común. |
| billing-documents | src/pages/Billing.tsx | list | Fiscal propia → lista común, estados y botones intactos. |
| billing-points | src/features/billing/components/BillingFiscalSettingsSection.tsx | editor | Raw HTML → Table editor, inputs/callbacks intactos (root). |
| ux-controls | src/features/ux-analytics/UxAnalyticsPanel.tsx | ledger | Raw HTML → ledger, conteos alineados sin activar captura (root). |
| ux-mutations | src/features/ux-analytics/UxAnalyticsPanel.tsx | ledger | Raw HTML desktop → ledger accesible mobile (root). |

## Excepciones expresas
- HTML table JSX en Technicians, impresión de control.
- Plantillas de impresión/exportación: features/purchase-orders/print-model.ts, features/cash/utils.ts, features/cash/daily-report.ts (Excel HTML), features/settlements/print.ts (2 tablas), features/billing/print.ts, features/quotes/hooks/useQuotesFlow.ts, features/documents/print.ts, features/services/print.ts. No cambiar columnas, formato A4, IVA/cálculo ni estilo de impresión aprobado.
- ServiceDocumentPreviewDialog QUOTE iframe A4 intacto; REMITO/legacy se alinea.
- components/ui/table.tsx única primitiva HTML; DataTable monta Table/cards; no son consumidores.
- Caja historial cards métricas, búsqueda rápida precios ofertas, vínculos remitos/servicios dentro Trabajo, indicadores/métricas/gráficos Inicio son listas de navegación contextual o visualizaciones, no tablas comparativas. No forzar tabla.
- Columnas por preferencias/permisos conservadas. No se cambian reglas comerciales ni consultas. No se afirma QA real autenticado, impresión física ni permisos live.

## QA aislado
Build ok, ESLint 0, Typecheck sin nuevos diagnósticos (88 preexistentes). Suite inicial 1043 passed/53 skip/9 fallos; 5 Rendiciones por nombre aria del scroll perdido (reparado) y 4 por ortografía de etiquetas (actualizadas pruebas sin obviar callbacks). Reejecución focal 25/25. Integración con cambios root y modal se verifica por separado.

## Consistencia de superficie y pie
Los listados operativos principales comparten una superficie de ancho completo para encabezado, filas y paginador. Se compactó el directorio redundante de proveedores/OC y se normalizó el pie responsive. La tarjeta móvil de documentos conserva también el tipo de documento. La identificación estable del editor abarca renglones y estado vacío en ambos tamaños, no sólo la cabecera oculta.

La prueba de gobernanza exige inventario y patrón explícitos en nuevos consumidores de DataTable/Table y grillas identificadas. Las tablas de impresión quedan fuera de la estilización operativa. Las comprobaciones automáticas no sustituyen una revisión visual de contenido real en staging; las capturas se generaron con datos ficticios.

## Inicio · análisis ampliado

| ID | Componente | Patrón | Layout |
|---|---|---|---|
| dashboard-analysis-ranking | src/features/index/components/AnalysisProducts.tsx | ledger | Ranking adaptable con producto, unidad, ingreso neto, costo y cobertura. |
| dashboard-product-documents | src/features/index/components/AnalysisProducts.tsx | ledger | Comprobantes por producto, consulta paginada y permiso Documentos. |

## Remitos · flujo de devolución
| remito-return-selection | src/features/documents/components/RemitoReturnEditor.tsx | editor | Cantidades históricas, disponibles y selección por línea. |
| remito-return-availability | src/features/documents/components/RemitoReturnStatusPanel.tsx | ledger | Origen, devuelto y disponible, con tarjetas móviles. |

## Stock · inventario físico

| ID | Componente | Patrón | Layout |
|---|---|---|---|
| physical-inventory-lines | src/features/stock/physical-inventory/PhysicalInventoryWorkspace.tsx | editor | Conteo físico guardado; cantidades sin contar distintas de cero y tarjetas móviles. |
