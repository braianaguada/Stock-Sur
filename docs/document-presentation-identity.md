# Documentos: presentación común e identidad

Este cambio no modifica operaciones ni snapshots de importes. El artículo de lectura
se genera una sola vez en `features/documents/print.ts` y su CSS compartido
`document-presentation.css` se usa tanto en DOM como en impresión A4. La vista
pública no inyecta un HTML completo, sólo el artículo de datos escapados y estilos
acotados. El enlace conserva la presentación IVA detallado/compacto por query.

- Marca: nombre + logo cargado, razón social y contactos comerciales únicamente
  en campos configurados. Teléfono y WhatsApp son independientes. Si logo no
  existe o falla, el nombre permanece y el logo se oculta.
- Eslogan: sin texto por defecto para nuevas configuraciones; no se reescriben
  valores históricos. Configuración permite editarlo o dejarlo vacío, y retirar
  el logo como cambio de borrador confirmado al guardar, sin eliminar objetos históricos.
- El retiro de materiales (contexto de la migración 073000) muestra técnico,
  destino y trabajo/servicio sólo si existe; no lo publica. El detalle mantiene
  permisos y estados, historial, acciones de impresión/descarga y transiciones
  de aprobación/conversión separadas. No agrega movimientos de inventario ni Caja.
- El RPC público conserva tokens, revocación, caducidad y tenant exacto, añade
  marca comercial explícita y omite IDs/costos/campos nuevos no autorizados.
  Enlaces internos se deniegan incluso si existían antes (sin borrar registros).
- Imprimir/PDF nativo y descarga por navegador mantienen los contratos previos.

## QA reproducible (sólo datos de prueba)

```powershell
$env:BROWSER_PATH = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$env:QA_OUTPUT = '<directorio de resultados sintéticos opcional>'
node qa-fixtures/document-presentation-browser-probe.mjs
```

El probe de Chromium imprime con tamaños A4, extrae texto del PDF y valida todas
las filas, SKU, totales, encabezados de sucesivas páginas y ausencia de precio
en remito interno. 6 descripciones extensas caben en 1 hoja en ambos tipos; 46
descripciones producen 5 hojas de presupuesto y 3 de remito, sin recortar filas.
En viewport 360/390/1024 no hay desbordamiento horizontal y el documento cambia
a tarjetas legibles en móvil.

`qa-fixtures/document-output-browser-probe.cjs` verifica ruta real con respuestas
interceptadas: búsqueda, impresión nativa y reintento, descarga nativa PDF/Excel,
retorno F5, error 503, descarga pública por teclado y F5 con IVA oculto.
Requiere Playwright en NODE_PATH, navegador Chromium y Vite/build configurado
para Supabase ficticio. No toca datos comerciales.

`qa-fixtures/document-presentation-staging-assertions.sql` se ejecuta únicamente
dentro de BEGIN + DDL exacta 073500 + assertions + ROLLBACK en staging autorizado.
Crea datos ficticios aislados, prueba como anon enlace válido comercial, IVA/total,
campos permitidos y exclusión de IDs/precios internos; bloqueo interno, tenant
incorrecto, vencido y revocado. Ninguna migración se aplica desde esta rama.

## Corrección de impresión y pie A4
- Documentos prepara una vista de impresión dentro de la pestaña, sin depender
  de popups ni opener. Se llama al `window.print()` nativo después de verificar
  las líneas, montar el portal y esperar recursos, sólo si la activación sigue
  vigente. Si no, queda un botón real «Imprimir ahora», y «Cerrar» vuelve a la
  ficha/listado sin perder filtros. El CSS de impresión oculta todo salvo el
  comprobante; no imprime botones ni navegación.
- La hoja A4 tiene márgenes de 9mm, altura mínima útil 279mm (menos 1px de
  seguridad por redondeo), cierre inferior por flex sin modificar el alto de
  filas. Para 1, 3, 6 descripciones, el pie queda a ~33,4pt del fondo; total
  presupuesto a 86–100pt; en remito quedan firmas debajo del total si aplica.
- 46 líneas cortas: 3 páginas en presupuesto y remito; 46 descripciones largas
  conservan las 5/3 del diseño anterior, sin páginas vacías ni filas partidas.
- Los probes usan Edge/Chromium con APIs reales y datos interceptados; no
  envían una impresión a hardware físico.