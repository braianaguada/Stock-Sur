# Cierre de auditoría integral de staging — 30/12/2026

El informe de la mañana enumeró 18 hallazgos. Braian aprobó la corrección integral y pidió agrupar los despliegues. Esta rama integra también el paquete anterior que esperaba cupo de Vercel.

## Cobertura

| Hallazgo | Corrección implementada |
| --- | --- |
| F01 | Gasto de Caja con recibo de solicitud atómico, UUID persistente, comprobación y reintento, recuperación F5/otra pestaña. |
| F02 | Combos: permiso efectivo de lectura/edición, RLS y RPC protegidos, lectura comercial para roles habilitados. |
| F03 | Catálogo/composición íntegros; edición por versión y conjunto exacto de líneas; descripción y notas conservadas; creación recuperable con identificador. |
| F04 | Consumidor Final: sólo remitos comerciales emitidos atribuibles, devoluciones vinculadas, no internos ni borradores. |
| F05 | Separación de documentos/Caja/fiscal, lecturas completas, error y reintento explícito en lugar de totales cero falsos. |
| F06 | Selector de Caja excluye retiros internos, conserva remitos comerciales con técnico. |
| F07 | Rendiciones: abrir no crea registros; botón explícito, historial, estados y transiciones. |
| F08 | Importes AR validados; snapshot íntegro, guardado versionado y eliminación explícita. |
| F09 | Presupuestos históricos sólo consulta; creación desde Documentos canónico. |
| F10 | Guardado, copia, adjuntos y enlaces recuperables sin duplicaciones; recibos y cancelación segura del intento. |
| F11 | Costos de Trabajos/Técnicos y retiros mediante partidas FIFO y cobertura: conocidos/ausentes separados; sin recalcular históricos con costo vigente. |
| F12 | Ajustes comerciales de devolución separados de medios de pago y efectivo físico. |
| F13 | Inicio: capital real documentado vs estimación de reposición; cobertura y partidas sin conciliar. |
| F14 | Consultas acotadas y paginadas en Caja, desglose/historial Rendiciones sin N+1, búsqueda de servicios sin descargar todo el historial. |
| F15 | Pills consistentes, cantidades separadas, información y fechas legibles en tablas/tarjetas móviles. |
| F16 | Cabecera empresa completa, CTA principal de compras, menú secundario accesible y espacios compactos. |
| F17 | Impresión nativa desde la vista, A4 según documento, identidad de empresa configurada. |
| F18 | Navegación según permisos efectivos; sección de Configuración recuperada por URL al refrescar. |

Adicionalmente: puerta de compatibilidad de funciones de stock (no enviar una entrada a una base antigua), convención de ramas sólo CI y publicación en grupo.

## Verificación y límites

Los ensayos con datos ficticios no son una prueba de que los registros reales fueron operados. Validación final de la release requiere CI + preview exacto, preflight del esquema y alias staging. No se formulan garantías de ausencia absoluta de errores.

- Los costos del producto/ganancia según costo base al emitir siguen siendo una referencia distinta de las partidas FIFO y gasto real. No se revaloriza ni se completa un costo histórico sin evidencia.
- Adjuntos aún no enviados pueden requerir seleccionarse nuevamente después de F5. Se conserva el intento de documento y la ruta de contenido evita un objeto duplicado.
- Se mantiene desactivada facturación real; no se activa captura analítica ni se operan datos comerciales reales en pruebas.
- Las pruebas de concurrencia PostgreSQL multisesión y una impresora física requieren verificación posterior. No confundir PDF real de Chromium con comprobación física.
- El ledger staging contenía 223 migraciones al 30/12; 20261229076500 ya figura aplicada e independiente de las restantes.
- El preflight de DDL debe usar el generador verificado de una sola transacción; nunca modificar producción. Aplicación definitiva sólo tras CI y Vercel del head exacto.

## Resultado integrado verificado (19:21 ART)

- 276 archivos de pruebas aprobados; **1.498 pruebas aprobadas**, 53 omitidas (suite PostgreSQL optativa). Lint, Knip, Madge, TypeScript (75 diagnósticos preexistentes; 0 nuevos), build y scanner de contratos (236 consultas, 1.904 campos, 134 RPC literales; 0 defectos, 2 selecciones dinámicas previamente no cubiertas).
- 80 navegaciones sintéticas finales (40 rutas/variantes × escritorio y móvil), sin desbordamiento global, error JavaScript ni escritura inesperada. Pruebas detalladas de Caja, apertura, Rendiciones, Documentos, impresión nativa, Consumidor Final, visual en cinco tamaños, Combos, lotes y movimientos aprobadas. Se repitió el probe de movimientos tras acotar un selector de toast ambiguo que coincidía también con la región aria-live.
- 12 migraciones pendientes probadas juntas en PostgreSQL real de staging, primero DDL y luego operaciones de una empresa ficticia (FIFO de 500 m a 1.000 + 400 m a 1.200 = 980.000; salida de 550 m = costo 560.000, devolución con trazabilidad; Caja y Combos idempotentes; Rendición versionada; guardados, copias y enlaces de documentos; permisos). Ambas transacciones terminaron en ROLLBACK. Postflight: 223 versiones, únicamente 076500 de la serie pendiente registrada; cero funciones nuevas, cero usuarios/empresas ficticias remanentes. Dry-run exacto de las 12 migraciones, no aplicado.
- El estado remoto verificado sigue siendo staging 96be083, main 50429c3, PR #518 head 5ab8c1a y alias estable HTTP 200. La version integrada no se ha publicado aún debido al límite diario de Vercel; esperar el cupo y publicar en conjunto, no mezclar versiones.
