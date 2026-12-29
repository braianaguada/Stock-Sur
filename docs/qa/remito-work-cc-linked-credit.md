# Prueba de integración Remitos + Materiales de trabajo + CC
Ejecutar únicamente sobre checkout acumulado que contenga las migraciones 061000, 062000 y 064000. No requiere Supabase ni datos reales. Desde raíz del repo:
```sh
PGLITE_MODULE=file:///ruta/autorizada/@electric-sql/pglite/dist/index.js node qa-fixtures/remito-work-cc-linked-credit-probe.mjs
```
Si PGlite ya está instalado y resoluble por Node, no necesita variable. El probe carga archivos SQL reales relativos al propio script; imprime hashes y resultados PASS. Es schema de fixture mínimo, no restore íntegro; auth/permisos y recálculo de cierre son stubs declarados. No ejecutar contra staging ni producción.

Casos: stock agrupado, límites acumulados y centavos, idempotencia, débito CC real y reversa, reintegro explícito y anulación, técnico comercial y retiro interno, control de privilegios; retiro MATERIALES_TRABAJO 10, consumo 6, retorno 5 rechazado, retorno 4 y cierre conciliado, anulación tras cierre rechazada. CC: A vencida 100/B reciente 100, retorno B100 no cancela A; pago manual30 mantiene FIFO, reversa exacta restaura B; histórico sin imputar 50 conserva saldo bruto120 y deuda provisional170, sin alerta vencida confirmada y con alerta de conciliación. No se inventa asignación de históricos.

Antes de promoción se requiere preflight read-only de staging, QA sintética y aislada con roles reales y RLS, test de dos conexiones (confirmación vs retorno, retorno vs retorno, cierre vs movimiento), verificación real de Caja (reintegro SERVICIOS_REMITO afecta total comercial, no efectivo físico ni medio). Validar estado reabrir/cerrar trabajo y alertas CC con retorno, manual, reversa y ajuste histórico. Los casos de dos sesiones/recálculo real no se consideran cubiertos por la fixture.
