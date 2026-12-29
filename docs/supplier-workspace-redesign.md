
# Proveedores y compras: espacio de trabajo (fase visual)

## Alcance

- Directorio operativo con disponibilidad de listas, última versión, cantidad de fuentes y órdenes abiertas (solo conteos verificados; sin simular vigencia cuando no existe una fecha de vencimiento).
- Ficha de proveedor navegable mediante URL, cinco pestañas Catálogo / Listas y versiones / Importar / Órdenes / Contacto. Respeta permisos de edición y conserva el flujo de importación y revisión.
- Catálogo completo y paginado en la interfaz, búsqueda por código / texto, filtros de moneda y vínculo. Variación únicamente entre versiones de la misma fuente, con código y presentación inequívocos, misma moneda y base IVA. Precios de ofertas separados de costos reales, acceso al historial FIFO de Stock.
- Comparación por unidad base y cantidad de presentación explícitamente confirmadas. Las pistas del importador no se tratan como confirmación. La base neta usa el tratamiento de IVA de la oferta y la tasa configurada del proveedor; una tasa o unidad desconocida deja la oferta fuera del ranking. Una sola oferta no recibe una distinción de "menor costo". Tipo de cambio BNA vendedor a pedido o manual con fecha visible, en ARS, USD o moneda original. La estimación de compra redondea hacia arriba presentaciones completas y no mezcla monedas sin referencia. No altera la oferta ni el costo real.
- Cantidades de compra explícitas (no convertir sugerencias en unidades de proveedor automáticamente); no recomendar sobre stock negativo. Precios originales con precisión de hasta seis decimales; una oferta positiva nunca se muestra como cero.
- Carrito como página, persistencia por identidad y empresa en la pestaña, control de permisos y recuperación de envío incierto vigente. Borradores por proveedor, IVA y flete por moneda. Vista previa editable del mensaje, copiar o abrir WhatsApp/correo manualmente; no se envía ningún mensaje ni se marca orden enviada al abrir.
- Conserva la fuente nominal/versión histórica, no inventa disponibilidad del archivo binario original: el almacenamiento privado de archivos fuente requiere la fase separada 072500. Este PR no contiene migraciones ni cambios de recepción/Órdenes.

## Controles

`npm run typecheck`, lint, knip y madge; `npm test -- --maxWorkers=2 src/features/suppliers`.

Con una compilación local realizada con VITE_SUPABASE_URL=https://stock-sur-tests.invalid y clave sintética, ejecutar `node qa-fixtures/supplier-workspace-browser-probe.cjs` usando Chromium o Chrome vía CHROMIUM_PATH. El fixture intercepta todas las solicitudes, aborta cualquier red externa, usa exclusivamente usuarios/proveedores/ítems ficticios. Prueba desktop 1440x1000 y móvil 390x844, catálogo de 306 ofertas completo, búsqueda más allá del antiguo tope 250, F5 en catálogo/comparador/carrito, ranking coherente por metro y TC visible, estimación por paquetes, borrador de WhatsApp editable sin envío, una sola operación de pedido simulada por dispositivo, F5 sin duplicados y rol lector sin creación. No hay escrituras a staging ni producción. El almacenamiento binario de fuentes y la recepción OCR están fuera de este PR.
