# Stock Sur — acciones, detalle y retorno de tablas

Base: PR #483 staging (`54f4b9cecd775aa437ccd5e9c6d05d8722650977`). La revisión es por flujo, no por herencia de estilos. Los cambios conservan alcance de empresa, permisos, histórico y reglas de cálculo. No hay una migración de base para este lote.

| Superficie | Revisión aplicada |
|---|---|
| Stock actual | La ficha abre producto identificado, existencia, atributos disponibles, demanda y cobertura; Ver movimientos filtra ese producto; Nuevo movimiento conserva ítem preseleccionado y requiere permiso. No se presentan atributos vacíos. |
| Movimientos | Detalle inmutable con referencia, fecha/hora, cantidad, tipo, usuario; acceso a existencia actual sólo si disponible. No inventar saldo histórico. |
| Precios base y listas | Nombre abre detalle; edición de costo/precio separada, acceso y permiso de escritura, datos completos, confirmaciones y guardas de descarte. Recálculo con alcance explícito y precios manuales protegidos; Escape y retorno tras submodal. |
| Documentos | Ver/editar, desde menú o vista previa, cierre del menú y retorno; error/carga real de encabezado, líneas e historial, retry; bloquea PDF/impresión/duplicación con datos incompletos. Datos pertinentes y productos visibles primero; remito registra en Caja mediante acción autorizada y confirmada. Nuevo presupuesto rápido desde deep link consumido una sola vez. |
| Presupuestos de servicio | No se muestra vista parcial como documento completo ante fallo de datos; retry y permiso de impresión. |
| Totales y bot | Detalle por día, cierre al cambiar empresa, selección y foco de búsqueda coherentes. |
| Clientes/Proveedores/Técnicos/Trabajos | Confirmación espera resultado y permite reintento sin falsa eliminación; proveedor se desactiva en vez de eliminación permanente; móvil ofrece las mismas acciones de trabajo y retorna a listado. |
| Cuenta corriente | Ver movimiento/ficha seleccionados; guardia cobro manual y cierre durante operación. |
| Ocasionales | Ver remito abre documento exacto; Ver caja abre día de venta exacto, modo lectura (`view=1`), nunca crea cierre ni habilita escritura. Si no hay venta, acción de Caja deshabilitada. |
| Compras | Detalle y líneas verificadas; no imprimir borrador con cambios sin guardar ni guardar si lectura incompleta. |
| Combos | Seleccionar y volver, no perder cambios sin confirmación; no revertir estado ni guardar con lectura fallida. |
| Ítems | Permisos existentes de stock.view/edit aplicados a acciones de ficha, alias, alta, edición y selecciones masivas. |
| Caja | Parámetro de fecha validado, scope por empresa/fecha; modo consulta conserva datos y bloquea escrituras, recalculado operativo y creación del cierre. Menú se cierra antes de confirmar; detalle existente sigue disponible. |
| Rendiciones | Editar línea de ingreso/egreso en borrador sin crear duplicado. |
| Importaciones | Paginación de todas las filas válidas en preview, sin truncar a las primeras 50. |
| Usuarios | Editar desde listado retorna a listado; desde ficha retorna a ficha, sin apilar modales. |
| Cotizaciones anteriores (`/quotes`) | Conserva histórico/formato anterior, dirige creación rápida nueva a Documentos; búsqueda completa, paginación, detalle identificado con cliente/fecha/estado/notas/total guardados, carga/error/retry, PDF sólo con líneas y permiso, eliminación scoped con cascada transaccional existente. No se inventa unidad. |

## Verificación y exclusiones
- Pruebas de componentes y navegador con fixtures autorizados y red externa bloqueada. Se revisaron recorridos escritorio/móvil: stock→movimientos→alta preseleccionada→F5, costo y override con guardas, recálculo cancelado, documentos detalle 503→retry→editar/cancelar→remito a Caja cancelada, clientes/proveedores/técnicos/trabajos/órdenes/combos, cuenta corriente y Ocasionales. Se probaron cambios sintéticos en formularios, no operaciones de clientes reales. Por fixture incompleto no se acreditan recorridos de navegador completos de Ítems/Rendiciones; sí pruebas de componentes y lógica. La consulta histórica de Caja tiene pruebas de no llamar RPC creador y bloquear mutaciones.
- Los comprobantes no se emiten ni se contabilizan como parte de esta auditoría. Facturación directa ARCA por separado. El alta antigua `/quotes` mantiene el modelo heredado de cabecera/líneas; para nuevos usar Documentos con RPC atómica; sustituir almacenamiento legado requeriría migración explícita y prueba de datos. No migrar ni eliminar histórico arbitrariamente.
- No confundir 52 superficies del inventario estático con 52 transacciones reales comprobadas. Faltan E2E autenticados de staging con perfiles reales autorizados, impresora y escala. Acción no aplicable debe ocultarse o explicar motivo, carga/error no simular vacío, cancelar no escribir y confirmar debe tener feedback y resultado verificable.
