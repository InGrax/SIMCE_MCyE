# Fase 4: QA, despliegue y producción

Inicio: **11 de noviembre de 2026**. Rama de fase: `feature/fase-4`, creada desde `main` actualizado mediante `git pull --ff-only`. El primer bloque se desarrolla en `feature/fase-4-seguridad` y se integra en la rama de fase después de validarlo. La integración en `main` requiere indicación del usuario.

La especificación `docs/Especificacion_SIMCE_MCyE_v0.2.docx`, §15.1, exige completar las suites de §12, las listas de §10.5 y Anexo C, el despliegue, los manuales, la capacitación y el informe final. La fase se inicia en desarrollo local; no se considera cerrada ni autorizada la operación institucional.

## Primer bloque

- Suite `packages/api/test/seguridadFase4.test.js`: 21 casos adicionales, con cuentas sintéticas y almacenamiento temporal aislado. Comprueba rechazos por rol sin cambios persistentes, protección de listas y exportaciones, token vencido, rol vigente frente al rol del token, cuenta desactivada, rol desconocido, rechazo de otro origen, atributos de cookie, autor de la cola y errores internos de producción.
- Los casos se ejecutan automáticamente mediante `npm run check` y en el trabajo de integración continua existente. Para repetir solo este bloque: `npm run test --workspace @simce/api -- seguridadFase4.test.js`.
- `npm run check` pasó análisis estático, formato y 125 pruebas: 95 de API, 14 de dominio, 10 de panel y 6 de portal. Cinco pruebas condicionadas a MySQL quedaron omitidas; esta ejecución no renueva la evidencia de integración con base real.
- Se registra la cobertura inicial y sus límites en [seguridad.md](seguridad.md). Esta revisión no declara completa la matriz de permisos ni las 19 pruebas SEC.
- La compilación de API, panel y portal pasó con Node.js 24.22.1. El entorno tiene también Node.js 22 en el PATH; las verificaciones de esta fase deben ejecutarse con la versión 24 requerida por el repositorio.
- `npm audit --json` reportó 0 vulnerabilidades altas, 0 críticas, 9 moderadas y 2 bajas. La salida completa devuelve código 1 por los hallazgos restantes; no equivale a una auditoría sin observaciones. La revisión de actualizaciones queda pendiente, sin aplicar cambios mayores automáticos.
- `npm run test:coverage --workspace @simce/dominio` ejecutó sus 14 pruebas correctamente, pero **falló los umbrales de cobertura**: 27,29 % de líneas, 26,40 % de sentencias, 32,53 % de funciones y 13,76 % de ramas. Los mínimos son 90/90/90/80 %. La lógica operativa incorporada en Fase 3 necesita pruebas propias de dominio; las pruebas de integración de API no se suman a esta medición. Es un impedimento para cerrar la fase, no una aprobación de cobertura. El informe local queda en `packages/dominio/coverage/`, excluido de Git.

## Pruebas del dominio del 14 de noviembre de 2026

Se añadieron 40 casos, con un total de 54 pruebas del dominio aprobadas en Node.js 24.22.1. Cubren producción y corrección de lotes, apertura, ajustes de ambos signos, mermas, devoluciones, captura manual y escaneada, precios históricos, cierre y cancelación con reversiones, permisos, versiones obsoletas y aplicación de la réplica. Los PDF provisionales y definitivos se generan con jsPDF y se verifican sus tres páginas, los 120 renglones, las cantidades, los folios y la igualdad del archivo al repetir la generación.

`npm run test:coverage --workspace @simce/dominio` aprobó todos los umbrales existentes. La cobertura alcanzó 99,74 % de líneas (391/392), 99,53 % de sentencias, 98,79 % de funciones y 97,46 % de ramas. Queda resuelta la brecha de cobertura detectada el 11 de noviembre. El informe reproducible permanece en `packages/dominio/coverage/`.

La verificación general aprobó 165 pruebas, análisis estático, formato y revisión del repositorio. Las cinco pruebas condicionadas a MySQL quedaron omitidas. La compilación de API, panel y portal pasó. Los cambios se prepararon en `feature/fase-4-cobertura` para integrarlos en la rama de fase.

## Secuencia de trabajo

La [validación local del 14 de noviembre](pruebas-locales.md) aprobó MySQL, respaldo/restauración y los recorridos de las fases 1 a 3. Amplió los casos SEC-06, SEC-08, SEC-09, SEC-13, SEC-14, SEC-18 y SEC-19. La prueba CP-32 detectó reutilización de folios al recuperar una instantánea antigua y queda pendiente de corrección.

| Bloque                           | Trabajo y evidencia de salida                                                                                                                                         | Estado                  |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 4.1 Seguridad y trazabilidad     | Completar la matriz rol/acción y SEC-01 a SEC-19; revisar CP-01 a CP-32, cobertura y listas de producción. Corregir brechas con pruebas de regresión.                 | Iniciado                |
| 4.2 Usuarios y auditoría         | Completar RF-10.2 (alta, edición, rol, desactivación), revocación administrativa de sesiones y filtros de RF-10.6. Revisar RF-10.5 en todas las escrituras.           | Pendiente               |
| 4.3 Recuperación y volumen       | Repetir respaldo/restauración MySQL, conciliar folios tras restaurar (CP-32), preparar datos sintéticos de 30 000 renglones y prueba k6 con 10 usuarios concurrentes. | Pendiente               |
| 4.4 Documentación y capacitación | Manual de usuario, guía rápida de captura, manual de operación/incidentes, guion de capacitación, acta UAT e informe final con evidencias verificadas.                | Pendiente               |
| 4.5 Staging, UAT y producción    | Resolver alojamiento, TLS, correo, cuentas y permisos de base, monitoreo y respaldos; ejecutar carga, listas de entrega y jornada presencial contra papel.            | Pendiente institucional |

En carga se exige p95 menor a 500 ms en lecturas y 800 ms en escrituras (RNF-01); una prueba local sin ese volumen ni infraestructura no acredita el requisito. La cobertura exigida del dominio se controla en `packages/dominio/vitest.config.js` y cumple los umbrales desde la verificación del 14 de noviembre. Continúan pendientes la matriz completa de seguridad, MySQL y los demás bloques de esta fase.

## Dependencias y criterio de cierre

Se conservan los [pendientes de Fase 3](../fase-3/estado.md): formato oficial y firma, perfil real de báscula, lector/cámara/impresora, catálogo y existencias de apertura autorizadas. El [staging](../despliegue/staging.md) sigue sin una dirección institucional validada. Esto permite continuar QA y documentación local, pero impide acreditar despliegue o UAT.

Para cerrar la fase deben quedar registrados:

1. Pruebas automatizadas, cobertura, accesibilidad, rendimiento y revisión de seguridad aprobadas sobre la versión que se entregará.
2. Restauración real y conciliación de folios antes de reabrir cierres; respaldos y monitoreo operativos con responsables asignados.
3. Operador capturando sin ayuda tras 15 minutos de capacitación y una jornada completa sin red, conciliada exactamente con el papel por renglón, partida y documento.
4. PDF aceptado por la Delegación Administrativa, sincronización sin pérdidas ni duplicados, publicación autónoma de contenido/taller y ciclo de inscripción desde dispositivo externo.
5. Manuales entregados, capacitación registrada, aprobación de la responsable, informe final y transferencia segura de credenciales rotadas.

La estimación original de §15.2 es de 60–80 horas para la fase, más la reserva general del proyecto. No hay un registro consolidado de horas ejecutadas ni fecha institucional confirmada en esta revisión; ambos deben actualizarse antes de comprometer el calendario de cierre. Las sesiones presenciales y las firmas se registrarán cuando ocurran, no a partir de las pruebas sintéticas.
