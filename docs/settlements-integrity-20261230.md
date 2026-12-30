# Rendiciones: integridad operativa (auditoría 30/12/2026)

- Abrir Rendiciones consulta el historial; no crea borradores. Nuevo borrador es una acción explícita con UUID de recuperación por empresa/usuario.
- El historial usa una RPC paginada, un único viaje por página, con totales completos. El editor obtiene cabecera y ambos detalles en una sola instantánea, sin tope implícito de filas REST.
- Guardado v2 comprueba revisión y cobertura exacta de identificadores, conserva filas/creadores existentes, elimina solamente IDs explícitos, bloquea concurrencia por cabecera y rechaza importes inválidos. Si se pierde confirmación, consulta y compara antes de informar éxito. Un conflicto mantiene el borrador local y permite descartar explícitamente para volver a consultar.
- Se conservan los permisos existentes para consultar/crear/editar/presentar/recibir/anular mediante estados; las transiciones del nuevo editor requieren revisión y confirmación.
- La migración revoca EXECUTE del RPC de reemplazo total legacy para usuarios del navegador. Una pestaña vieja no puede sobrescribir un registro incompleto durante el despliegue: debe recargar la app, no reintentar con ese RPC. Desplegar esquema y frontend coordinados sólo en staging.
- La vista previa A4 horizontal se imprime desde un iframe sandboxed sin popup y mantiene identidad del responsable guardado, separa medios de ingreso/egreso, notas y recepción. No se modifica Caja, cuenta corriente, stock ni facturación.
- Los adelantos de prueba son sintéticos. No se aplicó la migración a ninguna base remota. Antes del despliegue verificar metadata y permisos en staging, sin usar datos comerciales de prueba.

Migración: 20261230081300_settlement_complete_revision.sql.

Pruebas locales: npm run test -- src/features/settlements src/pages/Settlements.test.tsx; npm run typecheck; build con VITE_SUPABASE_URL=https://stock-sur-tests.invalid y VITE_SUPABASE_PUBLISHABLE_KEY=fixture-key. Fixture PostgreSQL en memoria: PGLITE_MODULE=.../dist/index.js node scripts/settlements-revision-qa.mjs. Navegador: CHROMIUM_PATH=... PLAYWRIGHT_PACKAGE=... node qa-fixtures/settlements-revision-browser-probe.cjs. Fixture remoto no incluido: el control de concurrencia simultánea en PostgreSQL real requiere un entorno QA aislado y autorización distinta.
