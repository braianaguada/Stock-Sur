# Entregas de staging sin agotar el cupo de Vercel

## Convención
- Iterar localmente y ejecutar QA antes de subir. Para trabajo remoto que sólo necesita CI, las ramas `ci-only-*` tienen desactivado el despliegue automático.
- La rama de entrega revisada (por ejemplo `fix/staging-flow-followup-20261230`), `staging` y `main` no coinciden con ese patrón; conservan la configuración de despliegue normal.
- No hacer push por cada corrección. Integrar los cambios probados y enviar una única actualización del PR hacia staging.
- Nunca fusionar ramas CI-only directamente sin el control de preview del commit exacto. Comprobar CI y Vercel Ready del mismo SHA, no un preview anterior.
- El límite de deployments y el de almacenamiento son distintos. No insistir si hay limitación, ni eliminar deployments activos o rollback, ni pagar sin autorización. Consultar Usage si existe sesión autorizada.

## Puerta antes de aplicar Supabase
1. Revisar que el base de staging coincide, main queda intacto y no hay cambios locales no relacionados.
2. Ejecutar pruebas locales, build con datos ficticios, pruebas de SQL, navegador y scanner de contratos.
3. Confirmar CI y Vercel para el candidato exacto. Deben quedar disponibles el preview verificado y el despliegue de staging.
4. Confirmar ref de Supabase sólo staging, ledger y lista exacta de migraciones. Usar dry run y revisar cada versión; no repetir migraciones ya aplicadas.
5. Si se prueba DDL en staging, un único BEGIN y un único ROLLBACK; quitar delimitadores de las migraciones y comprobar que no hay COMMIT/END transaccional intermedio. La prueba debe dejar ledger y datos intactos.
6. Aplicar las migraciones verificadas, examinar postflight y fusionar el PR exacto hacia staging. Verificar alias estable, assets y consultas autenticadas de sólo lectura; no emitir documentos ni registrar movimientos reales como prueba.
7. No declarar habilitada una función hasta comprobar la pareja frontend/esquema. Si un intento queda pendiente, conservar UUID y reconciliar antes de reintentar, nunca repetir como alta nueva.

Referencia oficial: https://vercel.com/docs/project-configuration/git-configuration (git.deploymentEnabled) y https://vercel.com/docs/project-configuration/project-settings.
