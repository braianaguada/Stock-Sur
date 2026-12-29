# Alta integral de ítems — validación previa en staging

**No fusionar ni aplicar la migración hasta conciliar el esquema real y el historial de migraciones de Supabase staging. No desplegar en producción.**

El formulario incluye datos del ítem, alias genéricos, costo opcional, stock inicial opcional y precios particulares por lista. Una RPC ejecuta todo en una transacción con identificador de operación por empresa y actor, sin aceptar campos de identidad del cliente. Conserva la fórmula SQL original, utiliza el costo efectivamente almacenado y no recalcula otros productos. Un costo omitido conserva el comportamiento actual del esquema (base por defecto); no debe confundirse con un costo confirmado por usuario. El soporte de alias con proveedor continúa disponible en edición de la ficha.

El cliente conserva el intento pendiente entre pestañas y sesiones del mismo navegador/usuario/empresa y reintenta con los mismos argumentos. No recurre al alta antigua si falta la migración. Un rechazo posterior (permiso, falta de RPC o validación) no borra un intento previamente incierto: se recupera/verifica antes de permitir un alta nueva. El RPC y el cliente deben desplegarse coordinadamente.

## QA de staging (pendiente)

1. Confirmar proyecto de staging, backup y ledger remoto en modo lectura; revisar #475 y #462–466. Comprobar grants, RLS, firmas, triggers, constraints, comportamiento de lista pendiente y permisos reales.
2. Crear datos ficticios en una empresa de QA: costo 10.000, entrada 1,5 m, alias y dos listas. Con ganancia 55%, flete 10% e IVA 21%, fórmula 20.630,50 y particular 19.900. Revisar que ambas listas conserven las fórmulas y el override, y que el editor de Documentos encuentre el alias.
3. Forzar fallo después de crear la ficha (lista inválida o alias duplicado) y verificar **cero** fichas, movimientos, costos o recibos nuevos. Reintentar con los datos corregidos.
4. Simular respuesta perdida después de commit, reabrir en otra pestaña y volver a enviar el mismo intento: mismo UUID y una entrada. Enviar un intento cambiado: denegación, sin alta duplicada. Probar dos operadores y dos pestañas concurrentes, pérdida de localStorage y código automático. No usar clientes ni comprobantes reales.
5. Usuario lectura, usuario sin permiso de precios, otra empresa y anónimo deben recibir denegación al solicitar las operaciones fuera de su permiso. Usuario sin precios puede crear ficha/stock sin costo ni overrides. Comprobar recuperación posterior y expiración de sesión.
6. Revisar móvil/desktop, costo omitido y costo cero, cantidades enteras/fraccionarias, lista modificada concurrentemente, redondeo y lista sin filas pendientes. Confirmar que los precios previos, documentos, cierres y datos de producción no cambian.

## Prueba SQL sintética

`qa-fixtures/atomic-item-creation-probe.mjs` usa PGlite instalado aparte, con tablas y triggers mínimos. Ejecutar desde la raíz con `PGLITE_MODULE=/ruta/a/@electric-sql/pglite/dist/index.js node qa-fixtures/atomic-item-creation-probe.mjs`. Verifica fórmula, particular, alias y stock; reintento; rechazo de payload distinto; rollback; permisos y aislamiento simulados. **No sustituye** la prueba de la base real ni prueba concurrencia real.

La conciliación real de staging detectó la migración FIFO histórica 20261027120000, que restringe INSERT en stock_movements.id para usuarios autenticados. Se agrega register_item_stock_entry_atomic para guardar la entrada de ficha con ID repetible, permisos de empresa y triggers FIFO, sin reampliar privilegios ni inventar costo de compra. Probar acceso y replay con rol authenticated.
