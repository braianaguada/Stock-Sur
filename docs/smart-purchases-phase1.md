# Compras inteligentes · fase 1: valuación y evolución verificables

Aprobado en staging: el circuito completo sigue listas de proveedores → pedido → recepción documental → stock → factura/gastos → costos/precios → historial y pagos. Esta fase incorpora la base de análisis del producto y de stock a las recepciones ya existentes; no finge que los demás pasos están listos.

## Alcance implementado en esta fase
- Valuación de stock por partidas FIFO con costo neto ARS documentado, promedio conocido ponderado y porcentaje de cobertura sólo por unidades comparables. Saldo sin costo, stock negativo y partidas sin conciliación se distinguen; no se recalcula existencia por el último costo.
- Ficha Ítems → Compras, costos y precios: historia de compras confirmadas, origen del pedido/recepción cuando existe y hay permiso, evolución de venta por lista desde la primera captura real, desglose actual/histórico, particular protegido, redondeo y pendientes explícitos. La historia de compras incluye lotes agotados. No se inventan precios anteriores al primer evento.
- Stock → Resumen: capital con costo conocido, ítems sin costo, descuadres y negativos separados. Cantidades se agrupan por unidad, no se suman metros con unidades.
- La migración 069000 registra un baseline real a la fecha de la migración y nuevas capturas de cambios de lista, fórmula, particular y redondeo. Eventos privados y de sólo lectura por RPC; los permisos de stock, proveedores y precios son independientes. No cambia costos, precios, Caja ni documentos.

## QA
- Ejecutar `qa-fixtures/purchase-cost-price-insights-staging-rollback.sql` **sólo** después de cargar la migración dentro de un BEGIN/ROLLBACK contra staging autorizado, nunca producción. Crea empresas y actores ficticios. El baseline se revierte también. Caso 500 m × 1000 + 400 m × 1200 = 980000; una salida de 600 m deja 300 m × 1200 = 360000. Comprueba origen, costos sin dato, precios particulares/redondeo y permisos. Revisar el volumen antes de aplicar.
- Pruebas locales `src/features/stock/purchase-cost-insights.test.ts` y suite completa; verificar UI desktop/móvil, F5 y actualización de costo/recepción. La migración depende de 063000, y se instala después de 068000 para mantener ledger coherente.

## Próximas etapas del mismo módulo (pendientes)
1. Centro de compras: enriquecer lista, selección y pedido con ofrecido vs última compra, proyección de reposición y pendiente.
2. Evidencia privada PDF/JPG/PNG: carga segura, deduplicación por hash y clave de proveedor/comprobante, lectura local PDF/OCR, revisión explícita, correspondencia por SKU/alias de proveedor, alta controlada. Enlazar al pedido/recepción existentes; recepciones directas, parciales y discrepancias.
3. Costo definitivo: distinguir remito sin costo de precio cero, recibir físico sin duplicar stock, factura posterior enlazada; asignar descuentos, flete y gastos reales por partida con trazabilidad, IVA y moneda, no modificar histórico comercial ni doble contar ajuste de flete.
4. Proyección de precios por lista con confirmación, y obligaciones/pagos parciales/retorno al proveedor, ajuste comprobado de Caja sólo ante dinero real. Asegurar recuperación F5, roles/tenants, atomicidad y reintentos.

No se introduce un servicio externo ni se transmite documentación. Sólo staging y aprobación de publicación por gates técnicos.
