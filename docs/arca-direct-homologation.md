# Facturación oficial ARCA directa — candidato staging

Esta guía describe la base B/NC B. El suplemento independiente [Padrón y A/NC A estándar RI](arca-direct-standard-a-padron.md) añade una variante candidata, apagada por defecto y con requisitos más estrictos.

**NO emitir, desplegar ni aplicar esta migración sin aprobación de homologación y preflight.** El código no tiene URL productiva y el servidor exige simultáneamente `ARCA_HOMO_ENABLED=true`, `VERCEL_ENV=preview` y `SUPABASE_URL=https://tihjnbfdjnjobxxecuaz.supabase.co`. Rechaza producción y cualquier otro proyecto antes de leer credenciales o llamar servicios. Sin los flags, no se presenta como operativo. No se elimina ningún CAE, registro ni evento histórico.

## Qué reemplaza y por qué

* La implementación anterior usaba AFIPSDK REST. Factura B, NC B total y borrador de A dependían del proveedor. Si el servicio aprobaba pero fallaba la escritura del CAE o se perdía la respuesta, la función marcaba REJECTED y en un siguiente intento volvía a pedir un número. El reset de AUTHORIZING tampoco verificaba ARCA. Ambos caminos podían duplicar una factura fiscal.
* Los endpoints anteriores pasan a responder 410 (facturación/diagnóstico) y 503 (padrón), sin secretos, proveedor externo ni mutación. La migración deshabilita AFIPSDK y bloquea su reactivación. Los registros existentes permanecen con su proveedor original; no reasignar ni convertir borradores históricos sin conciliación.
* API oficial directa SOAP: WSAA para un Ticket de Acceso de `wsfe`, WSFEv1 para numeración, autorización y consulta. Sin abono, sin proxy ni cargo de intermediario; Vercel/Supabase conservan sus propios límites de infraestructura. **No se comprobó un CAE real ni se utilizó un certificado ARCA real.**
* Alcance habilitable de esta etapa: Factura B de productos, consumidor final ocasional, ARS, emisor Responsable Inscripto, alícuotas 10,5/21/27, NC B total contra una Factura B del mismo proveedor y homologación. Se bloquea importe incoherente, fuente ya facturada externamente, factura externa asociada al remito, venta anulada, remito interno, cliente registrado sin receptor fiscal aprobado, moneda/IVA no soportados. No se altera Caja, Stock, Cuenta corriente ni fórmula de venta. Se conserva advertencia HOMOLOGACIÓN SIN VALIDEZ FISCAL incluso con CAE de prueba.
* No se admite Factura A/NC A, C/M, servicios, exentos/IVA cero (distinción no gravado vs exento requiere mapeo fiscal), nota de crédito parcial, CAEA, USD, producción. Identificación de CF: la guía ARCA consultada indica umbral de $10M y obligación CUIT por deducción cuando se solicita; en esta fase se bloquea operación que requiere identidad/receptor registrado, no se presupone que un dato no existe. Antes de producción revalidar normas.

## Arquitectura y reversibilidad

- Vercel Node serverless `api/billing-arca.ts`, código server-only en `server/arca/`. Dependencias fijadas node-forge 1.6.0, saxes 6.0.0. No se empaqueta clave/firmador en interfaz.
- Verificación sesión supabase auth, empresa activa, pertenencia, permiso billing.view/settings y billing.authorize o billing.credit_note según comprobante; rechaza suplantación. El navegador solo pasa acción + identificadores. La CUIT/POS/importe/proveedor vienen de DB autorizada; servidor verifica alcance exacto empresa/CUIT del certificado de homologación.
- Ticket obtenido WSAA con CMS adherido RSA PKCS#7 SHA-256 (prueba OpenSSL sintética). Cache por empresa/CUIT/huella X.509 y servicio wsfe, AES-256-GCM, IV aleatorio, AAD con identidad+key id+vencimiento. Token y sign jamás en texto plano DB/log/red al navegador. RLS sin políticas de cliente y grants service-role específicos. Lease persistente 45s evita refresh simultáneo, no se renueva TA aún válido, y en el minuto previo al vencimiento se espera su expiración. Cache vencida se elimina oportunamente. Clave actual/previa permiten rotación; mantener previa hasta vencimiento de tickets cifrados con ella. No cambiar ambos simultáneamente ni generar otro TA si hay uno válido no recuperable.
- Preflight desde Configuración, con permiso billing.settings: WSAA, último autorizado B y NC B para cada POS habilitado, sin FECAESolicitar. Registro de certificado/empresa/CUIT/POS, válido 24 h; «Listo para homologación» no significa producción. Diagnóstico pasivo solo devuelve booleanos, no abre conexión ARCA. Antes de emitir se exige preflight exacto y configuración vigente.
- Autorización: consulta FECompUltimoAutorizado (nunca adivina si falla), RPC reserva el número y snapshot fiscal inmutable en transacción. Índice por CUIT/POS/tipo/número y exclusión de una secuencia si existe reserva sin resolver. CAS RESERVED→IN_FLIGHT debe tener éxito antes de FECAESolicitar. CAE/fecha/importe/receptor/número/asociación verificados. RPC final guarda CAE, estado y evento en una misma transacción. Ante timeout, XML inconsistente o fallo DB post-CAE, marca UNCERTAIN o conserva IN_FLIGHT; reingresar consulta FECompConsultar para la misma reserva y recupera CAE solo si coincide con snapshot. Si no existe o no se confirma, permanece bloqueado; **no se toma otro número ni se libera como borrador**. Reintento explícito únicamente del snapshot/número reservado después de FECompConsultar código 602 y FECompUltimoAutorizado=N-1; CAS de estado incierto o IN_FLIGHT de más de 60 s impide dos reenvíos simultáneos. Una reserva nunca enviada puede continuar el mismo número. Incluso la respuesta A debe confirmarse mediante FECompConsultar íntegro antes de guardar CAE. Solo R verificable permite nueva reserva. No reenvío automático.
- RLS de documentos histórico permanece; escritura fiscal directa de PostgREST se revoca y RPC específica de borrador/PDV/NC controla usuario/empresa. No usar service_role en frontend. La migración `20261229050000_arca_direct_homologation_base.sql` es candidata; debe probarse en DB de staging en transacción/rollback y después de exact-rebase antes de aplicar.

## Preparación del certificado (futuro, por responsable autorizado)

1. Confirmar CUIT emisor, condición IVA, autorización de la empresa para pruebas y PDV **de homologación**. Nunca usar clave fiscal por chat ni pedirla en el formulario. Crear un certificado separado de producción vía WSASS.
2. En servidor o equipo controlado por responsable, permisos privados (no copiar clave por chat, no commit, no subir a Drive):

```sh
umask 077
mkdir -m 700 arca-homologacion
cd arca-homologacion
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out arca-homo.key
# Reemplazar CUIT_DE_PRUEBA y ALIAS por datos autorizados localmente. No ejecutar con placeholder.
openssl req -new -key arca-homo.key -out arca-homo.csr \
  -subj "/C=AR/O=Stock Sur/CN=ALIAS/serialNumber=CUIT CUIT_DE_PRUEBA"
```

3. Titular/representante ingresa personalmente con clave fiscal a Administrador de Relaciones → adherir **WSASS, Autoservicio de APIs de Homologación**. En WSASS generar/solicitar certificado usando el CSR, asociar el certificado al servicio de negocio **wsfe** y CUIT representada. Descargar certificado X.509 de testing. Los nombres exactos de UI pueden variar; ver manual oficial WSASS. Validar que corresponda a la clave, vigencia y entorno. La clave privada queda en servidor/entorno seguro.
4. Sin imprimir valores en logs ni enviarlos al chat, cargar como secretos Vercel **Preview staging exclusivamente**:
   - `SUPABASE_URL` exacta de staging, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` de staging.
   - `ARCA_HOMO_COMPANY_ID`, `ARCA_HOMO_ISSUER_TAX_ID`: asignación explícita (primer piloto una empresa/CUIT).
   - `ARCA_HOMO_CERT_PEM_BASE64`, `ARCA_HOMO_PRIVATE_KEY_PEM_BASE64`: Base64 del archivo PEM, no es cifrado y se maneja como secreto. Si certificado se descarga DER, convertir a PEM con `openssl x509 -inform DER`. La subida se realiza por mecanismo de secretos autorizado, no mediante parámetros públicos.
   - Crear clave aleatoria de 32 bytes (`openssl rand -base64 32` en sesión controlada, sin historial/log) e ID `ARCA_HOMO_TICKET_KEY_ID`; cargar `ARCA_HOMO_TICKET_KEY_BASE64`. Tras rotación, previos en `ARCA_HOMO_TICKET_PREVIOUS_KEY_ID` y `ARCA_HOMO_TICKET_PREVIOUS_KEY_BASE64` hasta vencer todos los tickets.
   - Mantener `ARCA_HOMO_ENABLED=false` hasta aprobación explícita. Flags públicos `VITE_ENABLE_BILLING` y `VITE_ENABLE_ARCA_HOMO` false default; solo staging Preview cuando se apruebe. Nunca anteponer VITE_ a certificado, claves, service role o clave de cifrado.
5. En Configuración fiscal, guardar CUIT emisor, razón social, condición RESPONSABLE_INSCRIPTO y PDV(s) dev habilitados. Probar conexión ARCA (sin emitir). Revisar preflight y permisos. Solo con autorización posterior, probar B y NC B **con datos ficticios en homologación**. Confirmar QR impreso con leyenda sin valor fiscal, fecha/CAE y consulta de mismo número tras simular desconexión. No entregar esos PDF como factura real.
6. Producción es una etapa aparte: certificado y relaciones de clave fiscal productivos, PDV dedicado, normativa fiscal/QR/impresión/tributos, reconciliación e idempotencia probadas; revisión por responsable contable y autorización explícita. Cambiar env no habilita producción con este código.

## Factura A / NC A: plan de fase siguiente (bloqueada, no simular)

1. Implementar cliente directo del servicio oficial `ws_sr_constancia_inscripcion` con certificado/relación específica y TA independiente (cache cifrada por servicio). Validar CUIT, razón social oficial, estado activo, condición IVA y vigencia. No aceptar perfiles históricos del proveedor retirado como nueva confirmación.
2. Guardar snapshot fiscal verificable del receptor con fecha/fuente oficial y hash de respuesta saneada. Revalidar al preparar y antes de reservar si obsoleto o modificado. Usar tablas oficiales FEParamGetCondicionIvaReceptor/TiposCbte; mapeo RI, monotributo, exentos, condiciones especiales conforme obligación de la empresa. No fijar un tipo A universal por tener CUIT.
3. Ampliar dominio/DB para Factura A código WSFE 1, NC A 3 cuando corresponda, validaciones por condición receptor y emisor, importar datos oficiales, detalle IVA obligatorio, tributos/percepciones aplicables y asociación exacta para NC. Versionar campos de snapshot, secuencia independiente por tipo, reutilizar reserva+consulta+CAE transaccional. No mezclar facturas antiguas de otro proveedor sin conciliación.
4. Homologar casos RI/monotributo y rechazo, falta padrón, errores y fallo post-CAE, concurrencia de POS, nota de crédito y QR/impresión. Validar normativa actual para Alpataco con responsable fiscal. Solo tras evidencia completa quitar gate de Factura A. Mientras tanto UI y SQL indican pendiente; ni se crea un borrador A aparente ni se emite.

## Fuentes oficiales consultadas

- Catálogo y manual WSFEv1, RG 4291 / manual v4.8: https://www.arca.gob.ar/ws/documentacion/ws-factura-electronica.asp y https://www.arca.gob.ar/fe/ayuda/documentos/wsfev1-RG-4291.pdf
- WSAA, certificados y asociación: https://www.arca.gob.ar/ws/documentacion/wsaa.asp ; manual https://www.arca.gob.ar/ws/WSAA/WSAAmanualDev.pdf ; especificación https://www.arca.gob.ar/ws/WSAA/Especificacion_Tecnica_WSAA_1.2.2.pdf
- Entorno de pruebas y adhesión WSASS: https://www.arca.gob.ar/fe/ayuda/entorno-prueba.asp ; https://www.arca.gob.ar/ws/WSASS/WSASS_como_adherirse.pdf ; https://www.arca.gob.ar/ws/WSASS/WSASS_manual.pdf
- WSDL públicos consultados sin credenciales: https://wsaahomo.afip.gov.ar/ws/services/LoginCms?wsdl (SHA256 c8910060052496f248b125e676085db689e0f21b2f32728417725c376b97b4b3), https://wswhomo.afip.gov.ar/wsfev1/service.asmx?WSDL (SHA256 16f5b8450c35a2cfc0187f07d6236162bb57b663954a1e1f0267e71afe90af24).
- Reconciliación tras respuesta incierta: https://www.afip.gob.ar/genericos/guiavirtual/consultas_detalle.aspx?id=14570227
- Datos consumidor final, umbral actualizado y obligación por solicitud: https://www.arca.gob.ar/fe/emision-autorizacion/datos-comprobantes.asp y https://biblioteca.arca.gob.ar/search/query/norma.aspx?p=t%3ARAG%7Cn%3A5824%7Co%3A9%7Ca%3A2026%7Cf%3A12%2F02%2F2026 .
