# Validación de migraciones de staging
Estas migraciones son propuestas pendientes de conciliación con el historial **real** de staging. No se aplicaron a Supabase ni producción.

1. Confirmar proyecto de prueba `tihjnbfdjnjobxxecuaz`, backup/recuperación y consultar `supabase_migrations.schema_migrations` únicamente en lectura.
2. Conciliar las migraciones históricas de los PR #462–466. No editar migraciones ya aplicadas, no usar repair/push a ciegas. Separar FIFO y compras de la presente revisión.
3. Validar las funciones y grants reales con dos empresas sintéticas, roles de lectura/edición y actor anónimo; verificar tanto denegaciones como operaciones permitidas.
4. Probar guardado/reedición de borrador, rollback si fallan líneas o registro de evento, precios manuales históricos, emisión y reintento sin duplicar. No emitir comprobantes reales.
5. Verificar cierre histórico ante movimientos posteriores, cruce de Caja/Inicio, métricas netas de IVA y ausencia de margen cuando costo no está disponible, precio efectivo y prioridad de lista. Validar consultas > límites y preservación de overrides.
6. Aplicar sólo en staging tras pruebas y disponer reversión. No promover a main sin autorización.

Pruebas locales PGlite con esquemas sintéticos reducidos confirmaron los contratos de los seis cambios en su alcance individual (no equivalen a ejecutar la cadena real de migraciones ni a probar Supabase autenticado). El frontend tiene modo compatible con el servidor anterior; no supone que estas migraciones estén disponibles.
