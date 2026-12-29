# Inicio: consultas de análisis v3 (staging)

Migración aditiva `20261229060000_dashboard_analysis_v3.sql`. Mantiene los RPC v2; ningún cambio a las operaciones ni reglas contables. Los nuevos RPC son de lectura y comprueban membresía activa, permiso de Caja y permisos adicionales de Clientes, Stock y Documentos antes de exponer sus desgloses. Clientes ocasionales se agrupan sin identificación; el ranking de ingresos agrupa productos únicos y el de cantidades requiere una unidad histórica. El costo conocido utiliza exclusivamente snapshots positivos históricos (no costo actual ni FIFO inferido); con cobertura incompleta no representa margen total. No confundir remitos netos de IVA con caja registrada; la participación neta puede ser negativa o mayor a 100% por devoluciones.

## Validación y despliegue

- `qa-fixtures/dashboard-analysis-probe.mjs`: ejecución de migración exacta en PGlite aislado y funciones de permisos existentes, 12.501 líneas y 251 productos sintéticos; verificaciones de devoluciones, valores conocidos, unidades distintas, ranking completo, acceso denegado y cliente anónimo. Requiere PGlite disponible sólo para este QA opcional.
- `qa-fixtures/dashboard-analysis-staging-preflight.sh` compone migración + fixture en una sola transacción de rollback. Verificar proyecto y ledger, recuperación y autorización antes de usarlo; no ejecutar contra producción ni con datos reales. Sólo después de revisión y preflight correcto aplicar con `npm run db:push:staging`; no usar `db:push:prod`.
- La UI puede seguir funcionando con v2 si la nueva migración aún no está instalada, sin simular rankings filtrados ni los desgloses adicionales. La validación real de schema y permisos queda pendiente hasta ejecutar el preflight de staging.
