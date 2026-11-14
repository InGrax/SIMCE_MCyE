# Cobertura inicial de seguridad

Actualización del 14 de noviembre: se ejecutaron casos adicionales de SEC-06, SEC-08, SEC-09, SEC-13, SEC-14, SEC-18 y SEC-19, incluidos MySQL y navegador. Los resultados y el defecto CP-32 se detallan en [pruebas-locales.md](pruebas-locales.md). La tabla siguiente conserva la evaluación inicial del 11 de noviembre.

Revisión del 11 de noviembre de 2026 contra §12.3 de la especificación v0.2. Las rutas de pruebas se refieren a `packages/api/test/`, salvo indicación distinta. «Parcial» identifica una evidencia existente que no demuestra todavía todo el caso normativo.

| Caso   | Evidencia localizada                                                            | Estado y trabajo restante                                                                                                   |
| ------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| SEC-01 | `seguridadFase4.test.js`: editor sin remisiones, inventario ni réplica          | Cubierto en rutas probadas                                                                                                  |
| SEC-02 | `cms.test.js`, `seguridadFase4.test.js`: publicación reservada                  | Cubierto en rutas probadas                                                                                                  |
| SEC-03 | `operacion.test.js`: cancelación por operador rechazada                         | Revisar matriz completa y ausencia de efectos por cada comando                                                              |
| SEC-04 | `talleres.test.js`, `seguridadFase4.test.js`: listas y CSV/PDF privados         | Cubierto en rutas probadas                                                                                                  |
| SEC-05 | `catalogo.test.js`, `operacion.test.js`, `seguridadFase4.test.js`               | Precios por HTTP y ajustes por sync; completar trazabilidad por acción                                                      |
| SEC-06 | `cms.test.js`: borradores privados y versión publicada independiente            | Parcial: añadir manipulación explícita de parámetros de estado                                                              |
| SEC-07 | Solo existe alta por `packages/api/scripts/crear-usuario.js`                    | Pendiente: gestión administrativa RF-10.2 y prueba de denegación al responsable; un 404 de ruta ausente no acredita el caso |
| SEC-08 | `talleres.test.js`: acceso privado exige folio y clave correctos                | Parcial: cubrir intercambio de identificadores entre recursos y respuestas indistinguibles                                  |
| SEC-09 | Integración MySQL existente                                                     | Pendiente: entradas SQL como literales en búsqueda y escaneo, con comprobación de estado de base                            |
| SEC-10 | `cms.test.js`: reutilización del refresco revoca la familia                     | Cubierto                                                                                                                    |
| SEC-11 | `seguridadFase4.test.js`: JWT firmado vencido con familia activa                | Cubierto                                                                                                                    |
| SEC-12 | `cms.test.js`, `recuperacion.test.js`, `seguridadFase4.test.js`                 | Origen rechazado en login, recuperación, refresco y salida; ampliar matriz de escrituras                                    |
| SEC-13 | `cms.test.js`: SVG ejecutable y validación real de imagen                       | Parcial: ampliar corpus de archivos disfrazados                                                                             |
| SEC-14 | `cms.test.js`: sexto intento bloqueado                                          | Parcial: extender a diez intentos y verificar vencimiento del límite                                                        |
| SEC-15 | `seguridadFase4.test.js`: error de infraestructura en producción                | Cubierto para el manejador central; sin mensaje privado ni traza                                                            |
| SEC-16 | `cms.test.js`, `operacion.test.js`, `seguridadFase4.test.js`                    | Parcial: completar combinaciones prohibidas; verificar registros además del código de rechazo                               |
| SEC-17 | `cms.test.js`, `talleres.test.js`: HTML, imagen y CSV                           | Parcial: completar corpus de protocolos/atributos ejecutables y fórmulas                                                    |
| SEC-18 | Réplica operativa implementada por separado                                     | Pendiente: sembrar datos personales sintéticos y demostrar su ausencia en todas las páginas de réplica                      |
| SEC-19 | `packages/panel/test/operacionLocal.test.js`: aislamiento de cuentas y respaldo | Parcial: recorrido de navegador con cambio de cuenta, salida y pendientes                                                   |

`seguridadFase4.test.js` también comprueba que el rol vigente prevalece sobre el JWT al reenviar la cola (parte de CP-27), que una cuenta desactivada pierde acceso y que un operador no puede atribuir comandos a otra cuenta. En `sync/push`, los rechazos por operación se devuelven en una respuesta HTTP 207 con `estado: RECHAZADA` y `codigo: SIN_PERMISO`; el rechazo de acceso al lote devuelve HTTP 403. La evidencia debe distinguir ambos contratos.

## Brechas identificadas para el siguiente bloque

- **RF-10.2 y §10.1:** completar administración de cuentas y revocación desde el panel. El script de alta no ofrece edición, asignación posterior de rol o desactivación.
- **RF-10.6:** `/cms/auditoria` entrega los últimos 200 eventos sin filtros por usuario, entidad ni fechas. Incorporar consulta filtrada con límites y pruebas de permisos.
- **RF-10.5:** revisar el detalle de auditoría de todas las escrituras frente a los campos exigidos (anterior/posterior, momento y origen). No basta con que exista un evento de acción.
- **§10.5 y Anexo C:** ejecutar revisión completa de secretos e historial, privilegios de base separados, TLS/HSTS, respaldo restaurado, cuentas definitivas, aviso y configuración en el alojamiento real. Los controles locales no acreditan la configuración institucional.

No se marca la suite de seguridad completa hasta enlazar cada combinación prohibida de §3.2 con una prueba ejecutada y resolver las brechas anteriores.
