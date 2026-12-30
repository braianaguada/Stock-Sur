# Remitos internos para servicios (073000)

## Alcance
- Retiro independiente desde Documentos, técnico activo + destino obligatorio, vinculación a trabajo/servicio opcional (técnico asignado, permiso y trabajo abierto).
- Materiales existentes del catálogo, descripción/SKU/UM capturados desde catálogo, cantidades según unidad, stock consultado no es reserva. La configuración vigente de la empresa y la verificación del servidor determinan si puede emitirse con stock insuficiente.
- Borrador sin stock; emisión stock-only mediante issue_document; devolución parcial/total y anulación reutilizan 061/062. No hay precio de venta, IVA, lista de precio, cliente comercial, Caja ni cuenta corriente. No se presume consumo por ausencia de devolución.
- Destino estructurado en work_material_withdrawals, no en notas. Se conserva en devoluciones por origen. Vínculos históricos conservan la asociación; no se fabrica un destino histórico a partir del título actual.
- Idempotencia de creación mediante UUID de solicitud, payload persistido y advisory lock, rechazo de reintento divergente. La interfaz consulta el estado tras un error; recuperación F5 de la misma solicitud. Los borradores editables conservan técnico/vínculo; si son incorrectos, anular y crear otro.
- Permisos explícitos de documento y stock; vincular exige customers.view/edit. Lectura de destino por documento y empresa, datos de trabajo restringidos a customers.view. Enlaces públicos nuevos internos rechazados; PDF privado permanece. 073500 de presentación debe bloquear resolución de links internos existentes.
- Históricos CC/sueldo no se mutan ni reinterpretan; clasificación histórica puede requerir conciliación independiente. No se generan asientos compensatorios a partir de notas.

## QA
- `qa-fixtures/internal-material-destination-staging-rollback.sql`: ejecutar migration 073000 sin delimitadores BEGIN/COMMIT y fixture dentro de única transacción, ROLLBACK final, sólo en staging autorizado. Prueba real PostgreSQL PASS.
- `qa-fixtures/internal-material-native-seed.sql` y `internal-material-native-concurrency.ps1`: sólo cluster PostgreSQL local aislado con esquema real sintético restaurado (061, 062 y 073). Misma solicitud concurrente converge en un borrador; confirmación y retorno excedido concurrentes serializan y el segundo falla. Prueba local PASS (4.81s y 5.26s de espera).
- `qa-fixtures/internal-material-browser-probe.cjs`: build con endpoint ficticio, navegador desktop/mobile y viewer sin escritura (recuperación tras respuesta perdida, F5, edición y emisión). PASS desktop sin trabajo y mobile vinculado, F5 recupera campos, 503 ambiguo recupera la misma solicitud, edita y emite una vez; sin escrituras comerciales ni errores de página, y viewer bloqueado. Sin sesión o dato comercial real.
- Plantilla de impresión y vista previa del contexto forman parte del PR visual separado: API pasa `internalContext` sin modificar plantilla anterior.
