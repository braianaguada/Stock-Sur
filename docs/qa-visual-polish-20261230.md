# QA visual transversal — 30/12/2026

Alcance del informe integral: F15 (consistencia y legibilidad), F16 (jerarquía de acciones y empresa activa), F18 (navegación por permisos y recuperación de sección).

## Cambios
- Ítems: la existencia y los datos comerciales son indicadores independientes. No se repite la condición de stock dentro del estado de costo/precio. Una alerta de precio no verificado, pendiente o carente se presenta una sola vez. Se mantienen monto, SKU y textos completos; CTA principal y acción secundaria compactas en móvil.
- Cabecera: el nombre de la empresa activa dispone de todo el ancho útil en pantallas pequeñas, en una segunda fila. El selector conserva la empresa completa sin recortar palabras; también se amplía en escritorio y se conserva un icono de Inicio si falla el logo.
- Accesos: el listado de módulos, el buscador y los accesos de precios/compras utilizan permisos efectivos de lectura. Los administradores globales conservan su acceso, y la denominación de un rol de empresa no invalida un DENY expreso. Mientras se resuelve otra empresa no se muestran accesos de su contexto anterior. Es una regla de navegación exclusivamente; RLS y permisos de escritura siguen siendo autoritativos.
- Configuración: la sección se representa mediante `?section=`, se preserva al recargar y se resuelve a una opción permitida; todos los tabs se muestran sin desplazamiento horizontal. Se compacta el pie de edición y se corrige el desborde interno del panel de vista previa visual y se normalizan etiquetas en español.
- Compras: una acción principal (nueva orden) más un diálogo de acciones secundarias accesibles. Comparar, compra directa, catálogos, facturas, cuenta y devoluciones conservan su permiso y su acción original. Las plantillas A4 permanecen separadas.
- Stock y listas de precios: fecha y hora de movimiento en línea completa en la tarjeta móvil, SKU largo visible, cantidades fuera de la etiqueta. Stock de una lista de precios sigue representando disponibilidad conocida, sin inferir la criticidad de demanda cuando no está en sus datos.
- Constitución visual: se corrige la definición documental de pills para que coincida con los tokens ya adoptados (24 px, radio 7, texto semántico, montos fuera) y las dimensiones de controles.

## Reproducción segura
Compilar sólo con endpoint sintético y clave ficticia:
```powershell
$env:VITE_SUPABASE_URL='https://stock-sur-tests.invalid'
$env:VITE_SUPABASE_PUBLISHABLE_KEY='fixture-key'
$env:VITE_ENABLE_BILLING='false'
npm run build
node qa-fixtures/visual-system-polish-browser-probe.cjs
```
La prueba usa `puppeteer-core` y Chrome (ruta alternativa por `CHROMIUM_PATH`). Las capturas salen fuera del repositorio (variable `VISUAL_QA_OUTPUT`). Bloquea conexiones externas y utiliza identidades, SKU, movimientos, pedidos y permisos ficticios. Verifica cinco tamaños: 1440 claro, 1280 oscuro, tablet 768, 390 oscuro, 320 claro; los accesos obtenidos con un usuario restringido, F5 de Configuración, geometría de paneles y acción de facturas y costos. No ejecuta ningún cambio de datos ni consulta la base real. Las capturas no integran el código.

## Resultados locales
- Suite general durante desarrollo: 1.431 aprobadas y 53 omitidas (269 archivos aprobados, 2 omitidos). Después de ese arranque se agregó la regresión de precio pendiente; la batería final de seis archivos aprobó 50 pruebas, incluyendo todas las nuevas.
- Typecheck: cero diagnósticos nuevos; lint: cero errores y un warning preexistente de DocumentProductPicker. Build local con endpoint ficticio correcto; `git diff --check` correcto.
- Navegador final: cinco tamaños arriba indicados, 25 aperturas de pantalla (Ítems, Configuración, Órdenes, Movimientos y Precios), menú de compra con navegación real a Facturas y costos y regreso, F5 de sección, dimensiones de pills y panel interno de apariencia. Sin overflow de página, errores JS o solicitudes de mutación detectadas. El perfil ficticio restringido ve sólo Documentos, Servicios, Totales y Caja. Capturas inspeccionadas.
- Sin migraciones ni escrituras sobre staging/producción. Los tests con PostgreSQL real no se ejecutaron en esta rama; no se infiere de estos resultados que el servidor esté listo ni que se hayan validado identidades comerciales reales.
