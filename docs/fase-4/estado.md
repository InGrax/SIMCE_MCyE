# Fase 4 — QA, despliegue y producción

Inicio el **11 de noviembre de 2026** en `feature/fase-4`. La especificación v0.2, §15.1, requiere las suites de §12, las listas de §10.5 y Anexo C, despliegue, manuales, capacitación e informe final. La aprobación local corresponde al alcance descrito en el [informe de pruebas](pruebas-locales.md).

| Bloque                           | Estado                                                                                                                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.1 Seguridad y trazabilidad     | Matriz de roles y seguridad HTTP comprobadas en local. Cobertura del dominio de 99,74 % de líneas frente al mínimo de 90 %. [Evidencia de seguridad](seguridad.md).                                  |
| 4.2 Usuarios y auditoría         | Alta, edición, roles, desactivación y revocación disponibles en el panel. Filtros y conservación de la bitácora probados con archivo y MySQL. [Procedimiento y pruebas](usuarios-auditoria.md).      |
| 4.3 Recuperación y volumen       | CP-32 corregido y comprobado con archivo y respaldo MySQL cifrado. Se ejecutó carga local con 30 000 renglones y 10 usuarios concurrentes. [Evidencia local](pruebas-locales.md).                    |
| 4.4 Documentación y capacitación | Pendientes la entrega de manuales, la capacitación con personal, el acta UAT y el informe de entrega.                                                                                                |
| 4.5 Staging, UAT y producción    | Pendientes alojamiento, TLS, correo, monitoreo, respaldo programado, validación de seguridad y carga en el servidor de destino y jornada de aceptación. [Plan de staging](../despliegue/staging.md). |

La medición inicial de **27,29 %** era el porcentaje de líneas ejecutadas por las pruebas propias del dominio. En ese momento quedaba sin recorrer gran parte de la lógica de fase 3. La suite ampliada cubre inventario, remisiones, precios, códigos, movimientos, reglas de sincronización y PDF. Los cuatro umbrales se verifican con `npm run test:coverage --workspace @simce/dominio`.

Para cerrar la fase completa se requiere comprobar la versión entregable en staging. La recuperación institucional necesita cortes operativos completos en un destino independiente, responsables asignados y un ejercicio de restauración con conciliación. Siguen vigentes los [pendientes de fase 3](../fase-3/estado.md) sobre formato oficial y firma, catálogo y apertura autorizados, lector, báscula, cámara e impresora reales.

La aceptación requiere una jornada con personal del Módulo, incluida una remisión sin ayuda tras 15 minutos de capacitación y comparación de la jornada sin red contra el papel por renglón, partida y documento. La Delegación Administrativa debe aceptar el PDF. La jornada también debe comprobar la publicación autónoma de contenido, inscripciones desde un dispositivo externo y el traspaso de operación. La integración en `main` requiere la indicación del usuario conforme a `AGENTS.md`.
