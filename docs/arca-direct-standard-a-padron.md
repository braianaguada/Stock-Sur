# Suplemento candidato: Padrón oficial directo y Factura A/NC A estándar RI
**No desplegar, activar, aplicar las migraciones ni obtener CAE real sin autorización y homologación.**
Aplicar después de la base `20261229050000`. B/NC B permanece independiente.
Dos migraciones adicionales: `20261229051000_arca_direct_padron_homo.sql` y `20261229052000_arca_direct_standard_a_homo.sql`. El padrón viejo AFIPSDK continúa bloqueado. No se eliminan perfiles o documentos anteriores ni se modifica Caja/Stock/Cuenta corriente.

## Padrón oficial
- WSAA con servicio separado `ws_sr_constancia_inscripcion`; autorizar en WSASS además de `wsfe`. Reutilizar certificado de homologación solamente si fue autorizado para ambos servicios. Ticket independiente, cifrado AES-GCM, identidad incluye servicio, lease, RLS y expiración. No comparte TA con WSFE.
- Preview/staging exacto de base más `ARCA_HOMO_PADRON_ENABLED=true` server-only y `VITE_ENABLE_ARCA_PADRON=true` en build. Ambos apagados por defecto. No consulta arbitraria: usuario autenticado, empresa activa, customers.edit, cliente registrado con CUIT guardado coincidente. No suplantación.
- SOAP `getPersona_v2` del servicio Constancia de Inscripción, solo URL homologación verificada en WSDL oficial `https://awshomo.afip.gov.ar/sr-padron/webservices/personaServiceA5`. El alias nuevo arca.gob.ar devolvió 503 al consultar su WSDL; no se probaron datos reales ni credenciales. Respuesta exacta CUIT activo y datos generales; RI sólo con impuesto ID 30 en estado AC y sin régimen monotributista contradictorio. No se infiere condición de una descripción. Si falla/constancia incompleta, no se modifica perfil; una respuesta inequívocamente no RI no habilita la A. Persistencia mínima: CUIT, razón social, domicilio fiscal, condición, estado, fecha y evidencia de códigos. No se almacena XML completo, actividades, datos provinciales, tokens o signos en claro.
- La validación de homologación **no certifica condición fiscal productiva**. Perfil oficial anterior AFIPSDK no habilita emisión. UI muestra origen y estado; si cambia el CUIT se necesita guardar y validar de nuevo.

## Factura A y NC A estándar
- **Candidato** exclusivamente Factura A estándar código 1 y nota de crédito total código 3, cliente RI identificado DocTipo 80/CondicionIVAReceptorId 1, emisor RI con autorización expresa de responsable fiscal. ARS, productos, mismo IVA y totales que remito, sin doble salida o cobro. Receptor directo actual (24h), dirección y razón social; snapshot fiscal preservado, comprobación SQL al reservar y al reclamar envío. NC total contra A autorizada de misma empresa/proveedor/ambiente, asociación exacta. Resto de condiciones no habilitadas.
- **Por defecto bloqueado.** La tabla `arca_homo_standard_a_release` está vacía, RLS/service role. Responsable fiscal debe confirmar que el CUIT emisor corresponde a autorización A estándar (no A con leyendas de pago CBU/operación sujeta a retención, ni M), documentar evidencia de habilitación y vencimiento; no se minten filas desde UI ni se genera constancia simulada. No insertar aprobación de prueba en datos reales. Si no existe constancia/habilitación suficiente, conservar bloqueo. Monotributo, exento, consumidor final identificado con otro régimen, NC parcial, servicios, leyendas especiales y producción fuera de alcance de esta variante.
- Solo después de verificar requisitos, Preview server `ARCA_HOMO_A_ENABLED=true` y build `VITE_ENABLE_ARCA_A_HOMO=true`, además de base y Padrón. Preflight valida catálogo vigente tipo 1/3, condición de receptor clase A código 1 vía WSFE, último número autorizado por cada PDV, 24h. La respuesta de esas tablas paramétricas no reemplaza constancia de habilitación del emisor. Reconciliación de reservas existentes de solo lectura sigue permitida tras vencimiento de la liberación; no enviar de nuevo sin requisitos vigentes.
- Igual reserva durable, bloqueo de secuencia, consulta obligatoria aun ante CAE aprobado, recuperación de caída post-CAE y reintento sumamente restringido del mismo número. Impresión/QR con letra A, tipo 001/003, CUIT/domicilio fiscal, neto/IVA/total, asociación NC A, marca HOMOLOGACIÓN SIN VALIDEZ FISCAL. Sin uso real de QR/CAE.

## Validación pendiente (no realizada)
1. Responsable habilita WSASS homologación para ambos servicios; carga secretos Preview exclusivamente servidor y verifica el proyecto staging.
2. Ensayo en DB staging aislada/rollback y permisos reales; activar flags solo después de aprobación. Verificación oficial del permiso del emisor/leyenda de A. Preflight de WSFE y constancia de un receptor ficticio habilitado por ARCA (no registros comerciales reales).
3. Solo con permiso separado de operador, solicitar CAE **de prueba** B/A y NC respectivas, cotejar WSFE, QR/impresión y recuperación. No promover a producción. Para producción hacen falta credenciales y arquitectura/validación separadas, chequeo normativo actualizado, aceptación contable y operación de contingencia.

Fuentes oficiales:
- [Catálogo ARCA de webservices](https://www.arca.gob.ar/ws/documentacion/catalogo.asp)
- [Manual Constancia de Inscripción](https://www.arca.gob.ar/ws/WSCI/Manual-Constancia-inscripcion.pdf) (versión 4.2; migración v3, se utiliza v2 y sólo campos mínimos)
- [WSFEv1 y manual actual](https://www.arca.gob.ar/ws/documentacion/ws-factura-electronica.asp)
- [Requisitos RG 5762](https://www.arca.gob.ar/facturacion/regimen-general/requisitos.asp) y [comprobantes/leyendas](https://www.arca.gob.ar/facturacion/regimen-general/comprobantes.asp)

## Repetir la prueba SQL local

`qa-fixtures/arca-direct-sql-fixture.mjs` aplica las tres migraciones exclusivamente a PostgreSQL embebido con un esquema mínimo y fixtures ficticios; **no sustituye preflight con schema completo/staging**. Instalar PGlite 0.6.4 en un directorio de pruebas separado y ejecutar desde la raíz del repositorio indicando `PGLITE_MODULE` con la ruta de `dist/index.js` del paquete. No usar URL, usuarios ni datos reales. La prueba anterior pasó 47 comprobaciones.
