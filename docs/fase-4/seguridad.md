# Seguridad de la fase 4

La [validación de los 17 casos de la auditoría](validacion-auditoria.md) detalla los resultados, las pruebas de regresión y las comprobaciones que dependen del alojamiento.

La matriz local cubre las rutas HTTP disponibles según §3.2 de la especificación v0.2. Las pruebas comparan el estado persistido antes y después de las escrituras denegadas. El procedimiento y las excepciones de alcance están en [matriz-local.md](matriz-local.md).

| Caso   | Evidencia local                                                                                                                                       |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEC-01 | `matrizPermisos.test.js` deniega al editor remisiones, existencias, réplica e histórico de precios.                                                   |
| SEC-02 | `cms.test.js` y la matriz deniegan publicación al editor y prueban la publicación con el rol autorizado.                                              |
| SEC-03 | La matriz y `operacion.test.js` deniegan la cancelación de una remisión cerrada al operador.                                                          |
| SEC-04 | `talleres.test.js` y la matriz protegen listas, CSV y PDF de inscritos.                                                                               |
| SEC-05 | La matriz deniega al operador tanto registrar precios por HTTP como ajustar existencias por sincronización.                                           |
| SEC-06 | `seguridadFase4.test.js` manipula el parámetro de estado público y comprueba que el borrador sigue privado.                                           |
| SEC-07 | `usuarios.test.js` prueba altas, cambio de rol y revocación como administrador y sus rechazos para los demás roles.                                   |
| SEC-08 | `seguridadFase4.test.js` intercambia folios y claves de recursos privados y compara los errores.                                                      |
| SEC-09 | `operacion.test.js` envía SQL al filtro de auditoría, destino y escaneo y compara registros y esquema MySQL. El parámetro `q` de productos se ignora. |
| SEC-10 | `cms.test.js` verifica que reutilizar un refresco rotado revoca su familia.                                                                           |
| SEC-11 | `seguridadFase4.test.js` rechaza un JWT vencido con familia vigente.                                                                                  |
| SEC-12 | La matriz verifica CORS y origen en escrituras. Las pruebas de autenticación recorren ingreso, refresco, recuperación y salida.                       |
| SEC-13 | `cms.test.js` y `seguridadFase4.test.js` rechazan SVG ejecutable y binarios disfrazados de imagen.                                                    |
| SEC-14 | `seguridadFase4.test.js` envía diez intentos fallidos y verifica bloqueo desde el sexto y vencimiento del límite.                                     |
| SEC-15 | `seguridadFase4.test.js` comprueba que el error 500 de producción omite traza y detalles internos.                                                    |
| SEC-16 | La matriz prueba eliminación de contenido por editor y ajuste por operador sin efectos operativos.                                                    |
| SEC-17 | La matriz y las pruebas CMS/talleres verifican saneamiento HTML, protocolos, atributos, fórmulas CSV y tipos reales de imagen.                        |
| SEC-18 | `seguridadFase4.test.js` siembra datos privados y comprueba que se excluyen de todas las páginas de la réplica probada.                               |
| SEC-19 | `verificar-fase-tres.mjs` cambia de cuenta en el navegador con pendientes y confirma el aislamiento y el autor original al sincronizar.               |

Una petición sin sesión devuelve HTTP 401 y una ruta prohibida devuelve 403. Para un comando prohibido dentro de un lote autorizado de sincronización, el contrato devuelve HTTP 207 y el resultado individual `RECHAZADA/SIN_PERMISO`. Se conserva la evidencia del rechazo sin movimientos ni cambios de folio.

La [administración de usuarios y la auditoría](usuarios-auditoria.md) cuentan con pruebas de API, MySQL y navegador. El alojamiento institucional debe acreditar la separación de permisos de base y sistema operativo, TLS/HSTS, cuentas definitivas, monitoreo, programación de respaldos y configuración de producción según §10.5 y Anexo C. El [informe de pruebas locales](pruebas-locales.md) identifica el entorno y los resultados de las comprobaciones ejecutadas.
