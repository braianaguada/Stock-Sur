# Canon de características de producto (074000)

## Contrato y límites

- `items.characteristics_v2` es un array JSON opcional de hasta 32 filas {key, label, value, unit, commercial, order}. `NULL` conserva los atributos legacy; `[]` indica revisión explícita sin características comerciales. Valores y códigos son cadenas; no se castea el SKU a número.
- La ficha y los documentos nuevos usan únicamente características comerciales del canon cuando fue adoptado. El formato visual usa punto medio. La alternativa legacy conserva su formato y contenido. No se cambia ningún documento emitido, precio, costo, existencia, unidad, categoría, proveedor o SKU al normalizar.
- La lista de revisión muestra texto actual, propuesta tipográfica y coincidencias con evidencia; ninguna se acepta automáticamente. La edición de un candidato invalida la aceptación. Conflictos y medidas sin unidad explícita se ofrecen para revisión.
- El RPC exige membresía, empresa operable, stock.view y stock.edit, fila aceptada, versión `updated_at` y UUID de operación. Bloqueos deterministas, idempotencia y rollback atómico. Guarda auditoría antes/después; revertir solo es posible sin cambios posteriores. Mantiene los campos legacy y una identidad anterior para búsquedas compatibles.
- Alta integral: código de proveedor opcional asociado al proveedor activo y de la misma empresa, persistido en la misma transacción junto con características. Se rechaza un código ya vinculado; se preservan ceros iniciales. No se renormalizan fichas existentes automáticamente.
- `list_items_page`, búsqueda rápida y precios, movimientos y resumen de existencias aceptan el canon; `search_items_v2` es aditivo para los consumidores que quieran mostrarlo. Los valores no comerciales del canon no se indexan para compartición. Historial y recibos privados por RLS.

## IA local opcional

El motor rápido basado en reglas siempre funciona sin descargar nada, incluso si no hay navegador compatible. La opción de ayuda semántica usa [Transformers.js](https://huggingface.co/docs/transformers.js/api/pipelines), versión fijada 3.7.6 (Apache 2.0), y el modelo [multilingual-e5-small ONNX](https://huggingface.co/Xenova/multilingual-e5-small/commit/761b726dd34fb83930e26aab4e9ac3899aa1fa78) en revisión fija `761b726dd34fb83930e26aab4e9ac3899aa1fa78`. El modelo base [intfloat/multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) declara licencia MIT; el archivo cuantizado int8 es de aproximadamente 118 MB más tokenizer/configuración y runtime.

Se crea un Web Worker solo después de pulsar el botón explícito de descarga/uso. Inferencia WASM en el dispositivo, caché del navegador, cancelación y timeout; si no puede iniciar, las reglas rápidas quedan disponibles. Las solicitudes externas son únicamente para descargar archivos públicos del modelo, no servicios de inferencia: jamás se envía el nombre, catálogo ni notas de productos a esos servicios. El modelo recibe un texto del producto y ordena plantillas de categoría estáticas; las dos opciones son siempre orientativas y no producen hechos nuevos ni escriben datos. No se cambia la categoría al usar el modelo.

No se descargaron pesos reales en BRAIAN-PC durante la validación; el empaquetado del worker y la ausencia de descargas automáticas se validan de forma local. El primer uso de inferencia requiere el piloto voluntario del operador.

## Verificaciones

- `qa-fixtures/structured-characteristics-staging-rollback.sql` con wrapper BEGIN/ROLLBACK después de 074000: alta, ceros iniciales, alias de proveedor, permisos, búsqueda, aceptación, guardia de versión, repetición idempotente, auditoría y reversión. No guardar datos de prueba.
- Tests de dominio y UI con datos ficticios: evidencia exacta R410A / variantes ambiguas, PVC, POE, BTU, 220 V, medidas 3/8, casing de glosario y datos desconocidos. No descarga IA automática; solo aplicación aceptada y recuperación por UUID.

