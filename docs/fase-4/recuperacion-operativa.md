# Recuperación operativa y CP-32

Una copia antigua no contiene las emisiones posteriores. La restauración soportada deja la operación en `PENDIENTE` y revoca sesiones y enlaces anteriores. Los cierres, la sincronización de escrituras, la resolución de conflictos y los cambios de catálogo devuelven `503 RECONCILIACION_REQUERIDA`. La cola del navegador conserva los pendientes.

Antes de reabrir debe recuperarse un corte completo de la instalación original que incluya todas las emisiones hasta la interrupción. El corte conserva catálogo, registros, eventos de réplica, recibos de idempotencia, conflictos, contadores, PDF originales y auditoría. Se exporta bajo el mismo bloqueo transaccional que las escrituras y se cifra con AES-256-GCM; la clave se conserva separada del archivo. No incluye contraseñas ni sesiones.

## Procedimiento local

Ejecutar con Node.js 24 y la aplicación detenida durante la restauración. Configurar `STORAGE=archivo` y `CMS_DIR`, o `STORAGE=mysql` y `DATABASE_*`. Configurar `RESPALDO_CLAVE` con la clave de respaldo de 32 bytes en hexadecimal, sin escribirla en argumentos ni versionarla.

1. Conservar cortes cifrados en un destino independiente del estado que se va a restaurar: `node scripts/recuperar-operacion.mjs exportar corte.simceop`. El comando exige una instalación existente y un archivo de salida nuevo.
2. Para archivos, recuperar la instantánea en un destino nuevo: `node scripts/recuperar-operacion.mjs restaurar-archivo instantanea.json recuperado/estado.json`. La carpeta de destino debe existir. Para MySQL, usar `scripts/respaldo-mysql.mjs restaurar-prueba` en una base vacía distinta terminada en `_test`. Esta herramienta sigue siendo de validación local, no un despliegue institucional.
3. Apuntar la configuración a la instalación recuperada. Comprobar contra los documentos y evidencias originales que el corte incluye **todas** las emisiones hasta la interrupción. Conservar esa evidencia y su responsable.
4. Conciliar: `node scripts/recuperar-operacion.mjs conciliar corte.simceop --confirmar-corte-completo "Referencia de la evidencia y responsable"`.
5. Verificar folios, PDF, inventario y pendientes antes de reanudar el servicio. La conciliación preserva identificadores, archivos y resultados originales; repetir el mismo corte no duplica efectos. Los nuevos cierres continúan desde el consecutivo conciliado.

Se rechazan cortes de otra instalación, datos incompatibles con las operaciones conservadas, PDF alterados, réplica incompleta y retrocesos de contadores. La aplicación del corte es atómica. Las rutas del prototipo de fase 0 solo están disponibles cuando no se ha instalado el CMS.

Si no se dispone de evidencia completa posterior al respaldo, la operación debe permanecer bloqueada. La herramienta no puede reconstruir emisiones desconocidas a partir de una copia antigua ni acredita por sí sola que el archivo proporcionado sea el último. No restaurar mediante copia directa sobre un archivo activo ni importar SQL manualmente omitiendo el procedimiento: esos métodos eluden el marcador de recuperación.

## Evidencia reproducible

`node scripts/verificar-folios-restaurados.mjs` comprueba bloqueo, integridad del cifrado, conservación exacta de documentos y recibos y avance del folio. Se incluye en la verificación general. `npm run check:mysql-local` repite el caso con respaldo cifrado y restauración real MySQL. Usa una copia anterior a la migración de auditoría, verifica que conserva la bitácora y concilia una emisión posterior al respaldo. `recuperacionOperativa.test.js` comprueba incompatibilidades, ausencia de efectos parciales, persistencia del bloqueo y recorrido de la CLI.
