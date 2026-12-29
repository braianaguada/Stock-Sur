# Stock Sur — revisión por pantalla, 29/12/2026

## Criterio
La presencia de un componente compartido o de `tableId` no demuestra que una pantalla sea utilizable. Esta revisión parte de la versión staging `0498e5fa791a5918e9e27f7ec243c1909b6c0ddc` y usa datos sintéticos representativos, no datos de clientes reales.

| Pantalla | Problema observado | Corrección y comprobación |
|---|---|---|
| Stock: resumen | Alertas y cifras dependían de búsqueda de otra pestaña; estados sin contexto | Resumen sobre inventario completo, estados operativos y controles claros; no presentar cero si falla carga. |
| Stock: existencias | Buscador limitado, resets/paginador, metadatos densos | Búsqueda ampliada, etiquetas, limpiar, estado y demanda, página coherente, SKU y producto legibles; cards móvil y persistencia de preferencias por usuario/empresa. |
| Stock: movimientos | Fecha quebrada, metadata duplicada, búsqueda estrecha | Fechas, estados y referencias legibles, búsqueda completa existente, paginación servidor; tarjetas móviles. No se persisten referencias ni se ofrecen filtros que sólo actuarían sobre la página cargada. |
| Precios base | 12 columnas comprimidas, SKU partido y porcentajes quebrados | 7 columnas principales; información técnica como metadata/columnas opcionales. Conserva costos, stock, edición, variación y fecha. |
| Precios: listas/detalle | Tarjetas y tablas heterogéneas | Directorio con tabla/card, producto, configuración e historial accesibles; patrón compartido, estados y filtros claros. |
| Totales | Controles dispersos y demasiadas columnas | Rango validado, navegación anterior/siguiente, 4 indicadores principales, resumen detallado por medio y tabla diaria compacta. Detalle de cada día conserva importes. |
| Consulta rápida (bot) | Pérdida de búsqueda al comparar lista, carga confundida con resultados | Búsqueda con debounce, lista y página correctas, monto, stock, unidad, error/reintento y vista móvil. |
| Asistente de presupuestos de servicios | Respuesta vieja podía aplicarse después de editar o cambiar empresa | Guardas de identidad y pedido, estados accesibles y reintento; no se activan servicios pagos ni se simulan respuestas reales. |
| Otras pantallas | Búsqueda/clear/filtros dispares | Compras, Proveedores, Técnicos, Trabajos, Presupuestos de servicio, Cuenta corriente, Ocasionales y Combos adoptan controles comunes; buscar y limpiar con datos sintéticos. Técnicos y órdenes contemplan lotes más allá de límite de primera consulta. |

## QA y límites
- Probar apertura, F5, cambio de pestaña, página 2 → buscar → limpiar, selección de filtros, comparar lista y regreso, error de API y reintento. Datos sintéticos de 6–18 productos y valores amplios, además de prueba de 1.001 registros en consultas de técnicos y órdenes. Desktop 1366×768, móvil 390×844; no inferir que las pruebas con mocks verifican RLS/vidas reales o todas las transacciones.
- El inventario de tablas exige un ID/patrón por superficie, ahora 52 con nuevo directorio de listas, además del recorrido visual. No se cambian fórmulas comerciales, salidas de stock ni movimientos de caja. Producción y datos intactos. Sin migraciones de base en este lote UX.
- Pendientes que deben abordarse con servidor: filtro de tipo y ventana de fechas sobre el conjunto completo de movimientos, no sólo la página visible; paginación/consulta por periodo de operaciones ocasionales (cap histórico de 1.000; no alterar reportes financieros sin verificar fuentes). QA autenticada de staging, permisos y escala operativa real sigue separada.
- Facturación oficial directa ARCA se prepara en lote separado y requiere homologación/certificado. No emitir comprobantes reales como parte de este trabajo UX.
