# Consulta de Consumidor Final: integridad y lectura (F04/F05/F15)

## Contrato

- El período corresponde a la **fecha de emisión** de documentos. Sólo se incluyen remitos y devoluciones emitidos, de tipo GENERAL, sin cliente identificado, personal interno ni tipo de remito interno. No se incluyen borradores ni anulados.
- Una devolución documental se resta al bruto de remitos si tiene origen comercial verificable. Si el origen está ausente o el importe es incompatible, se muestra sin verificar y no se supone su valor; si el origen es interno o registrado, se excluye.
- Las ventas y ajustes se consultan por vínculos exactos, incluso cuando la fecha de Caja difiere de emisión, y sólo se atribuye una venta activa inequívoca. Se admite factura externa por referencia exacta normalizada y única en toda la empresa. Los ajustes sin reintegro de origen verificable se identifican por separado, no se imputa devolución a un medio de pago ni al efectivo físico. El cierre se informa por su estado efectivo, no por la mera existencia del ID.
- El neto documental no es un cobro. Los comprobantes fiscales vinculados son otro plano, no se añaden a ingresos de Caja ni se restan de nuevo al neto comercial. Se acumulan todas las NC B autorizadas vinculadas al ID de factura, sin duplicarlas; un borrador posterior no suplanta una factura autorizada.
- Las consultas incluyen empresa, vínculos por ID y conteo exacto paginado. Si falta una fuente solicitada, el contador cambia o se corta la consulta, no se muestran valores parciales ni ceros falsos. No se consultan orígenes no permitidos; los indicadores inaccesibles se explicitan. Los totales se calculan sobre filtros y no sobre la página visible.

## Validación

- Sin migración ni escrituras. No se modifica el flujo de emisión fiscal ni de devolución/reintegro: el módulo interpreta pruebas de vínculos ya registradas.
- Tests focalizados: fixtures comerciales (5 documentos, remito $1.000, devolución documental $300, neto $700; ajuste explícito $250 separado), paginación de 1.301 documentos con cap reducido, 403 y reintento, roles, notas de crédito parciales, factura externa única/ambigua, fecha y acciones históricas en móvil.
- Probe reproducible: compilar con URL sintética y ejecutar `qa-fixtures/occasional-customer-browser-probe.cjs` mediante Chromium (CHROMIUM_PATH). Intercepta todas las solicitudes y no utiliza credenciales reales.
- Limitación: las páginas de fuentes múltiples no constituyen una transacción de lectura única; conteo exacto estable y deduplicación detectan resultados faltantes/comunes cambios, pero no garantizan un snapshot SQL si se producen cambios concurrentes con igual número de filas. Los vínculos legacy ambiguos permanecen por conciliar. No se probó una base autenticada real en este checkout.
