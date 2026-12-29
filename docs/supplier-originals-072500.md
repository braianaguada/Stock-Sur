
# Originales privados de listas de proveedor · 072500

## Contrato
Toda nueva lista confirmada conserva el archivo exacto que el usuario revisó. El navegador calcula SHA-256 sobre los bytes antes de procesar y nuevamente antes de publicar; el archivo no puede cambiar aunque tenga el mismo nombre. Límite explícito 20 MiB, formatos PDF, XLS/XLSX, CSV/TXT/TSV.

Una reserva privada por empresa + proveedor + SHA declarado conserva tamaño y tipo MIME. Ruta generada por servidor, bucket `supplier-catalog-originals` privado. La carga usa upsert:false. Ante respuesta perdida, consulta la reserva, confirma tamaño y verifica bytes descargados contra el SHA; no sobrescribe. La SHA no es una firma ni un checksum independiente calculado por el servidor de Storage: el servidor valida la reserva y el tamaño; la aplicación coteja los bytes con el hash de la revisión.

`archive_reviewed_supplier_import_with_original` conserva la propia transacción del importador anterior, incluye el identificador de origen en su huella y confirma el vínculo del documento/versión en la misma transacción DB, con recibo recuperable tras F5. No cambia precios, ítems, lotes ni stock. Los históricos sin binario siguen indicados como no disponibles, y fallos de consulta como no verificados.

Lectura/descarga por miembro con suppliers.view de la empresa y escritura por suppliers.edit; se niega suplantación. Las tablas de registro no son accesibles directamente, y existen políticas Storage restrictivas contra rutas ajenas, lectura anónima, actualización y borrado. No hay URL pública ni proveedor de OCR externo nuevo. Descarga nativa verificando tamaño y hash antes de ofrecer el archivo al navegador.

No se borran objetos abandonados automáticamente: si se pierde una respuesta, la misma reserva permite recuperar el archivo, no se crea otra copia. Los originales son evidencia inmutable; una eliminación excepcional o mantenimiento de archivos sin versión debe diseñarse de forma auditada con la API oficial de Storage, no borrando filas SQL.

## QA
- Cinco pruebas unitarias de archivo cambiado con mismo nombre, dedup/id y tamaño, carga sin overwrite, pérdida de respuesta y rechazo de bytes no equivalentes.
- PostgreSQL 18 local aislado: aplicar `qa-fixtures/supplier-originals-isolated-schema.sql`, la migración exacta 072500 y `qa-fixtures/supplier-originals-isolated-assert.sql`. Incluye políticas antiguas intencionalmente permisivas para demostrar los guards restrictivos. No utiliza datos reales.
- Navegador Chrome desktop/móvil con backend de Auth/REST/Storage interceptado: `qa-fixtures/supplier-originals-browser-probe.cjs` carga un CSV ficticio, simula 503 con upload ya efectuado y archive ya confirmado, verifica una única carga y un único archive, recuperación F5 y descarga nativa cuyo contenido coincide byte a byte con el archivo ficticio. Nunca contacta a Supabase real.
- Preflight PostgreSQL real: `qa-fixtures/supplier-originals-staging-rollback.sql` debe ejecutarse por el coordinador sobre el proyecto staging exacto dentro de BEGIN/ROLLBACK, aplicando la migración dentro de esa transacción (quitar BEGIN/COMMIT externos del archivo). Usa solo metadata de Storage ficticia, no sube bytes reales. Debe pasar antes de desplegar y verificar historial/vínculos. 071/072 y rediseño #503 deben integrarse primero; producción queda intacta.
