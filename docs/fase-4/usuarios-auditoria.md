# Usuarios y auditoría

El administrador dispone de **Usuarios** en el panel conectado. Puede crear cuentas, editar correo y rol, desactivar o reactivar y consultar/revocar todas las sesiones de una cuenta. El alta obliga a cambiar la contraseña inicial. Los correos se normalizan y son únicos incluso ante altas concurrentes; las ediciones usan versión para evitar sobreescrituras. No se puede desactivar ni quitar el rol de la última cuenta administradora activa.

Toda edición invalida las sesiones y enlaces de recuperación anteriores. La revocación requiere motivo, invalida JWT y refrescos existentes y conserva la cuenta para un nuevo ingreso. El administrador no ve hashes, tokens ni contraseñas almacenadas. La autorización se vuelve a comprobar dentro de la transacción de escritura.

La **Bitácora**, disponible para responsable y administrador, permite filtrar por ID de usuario, entidad, ID del recurso y fechas inclusivas en UTC. Se consultan páginas de hasta 200 eventos; el panel usa 100. Las entidades incluyen `usuarios`, `sesiones`, `recuperaciones`, `entradas`, `inscripciones`, `intereses`, `consultasTalleres`, `productos`, `precios`, `remisiones`, `movimientos` y `configuracion`.

En MySQL la migración de la fase 4 traslada la bitácora a `auditoria_eventos` y conserva el orden y el contenido del historial. Los filtros se aplican antes de paginar. La exportación y la conciliación de un corte operativo conservan el historial completo.

Las escrituras guardan valores anteriores y posteriores, autor, momento y origen. Los comandos operativos incluyen dispositivo e identificador de operación. En la captura por renglón se conserva el renglón afectado y la cabecera para evitar repetir todo el documento por cada captura. Las escrituras que afectan varios registros conservan todos los cambios. Las repeticiones idempotentes no duplican eventos.

Los valores de auditoría excluyen secretos y los datos de contacto y mensajes privados de participantes/solicitantes; esos datos permanecen en su registro autorizado original. La bitácora conserva sus identificadores, transiciones, consentimiento y estado. No se reconstruyen detalles inexistentes de eventos históricos.

El almacenamiento rechaza modificar o eliminar un evento anterior y revierte la escritura completa. No hay rutas para editar la bitácora. Esta protección de la aplicación no sustituye los permisos y controles del administrador del servidor: la revisión institucional debe separar credenciales de aplicación, migraciones y respaldo y controlar el acceso directo a la base.

## Validación local

- `usuarios.test.js`: alta, cambio inicial, datos inválidos, alta duplicada concurrente, roles, sesiones, desactivación/reactivación, última cuenta administradora, origen y filtros/paginación.
- `auditoria.test.js`: valores antes/después, cambios múltiples, privacidad, datos del dispositivo, idempotencia y rechazo atómico de alteraciones.
- `npm run check:mysql-local`: repite ambas suites con MySQL real, además de restauración y CP-32.
- `node scripts/verificar-usuarios-local.mjs`: navegador con alta, revocación comprobada en otra sesión, cambio de rol, desactivación, filtros y accesibilidad de escritorio/móvil. Evidencia en `artifacts/fase-4/usuarios-local.json`.
