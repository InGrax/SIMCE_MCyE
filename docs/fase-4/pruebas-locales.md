# Pruebas locales de la fase 4

Validación en Node.js 24.22.1, Chromium, MySQL 8.0.44 y k6 2.4.0. Las pruebas usan cuentas y datos sintéticos. MySQL y la API de carga escuchan en loopback. Cada recorrido crea su propia base temporal.

| Comprobación              | Resultado y evidencia                                                                                                                                                                                                                                       |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Suite general             | 226 pruebas aprobadas en API, dominio, panel y portal. Pasaron el análisis estático, el formato, la revisión de archivos versionados y la compilación. Las nueve pruebas condicionadas a MySQL se ejecutaron en el bloque específico.                       |
| Cobertura del dominio     | 99,74 % de líneas, 99,53 % de sentencias, 98,79 % de funciones y 97,49 % de ramas. Mínimos 90/90/90/80 %. El informe se genera en `packages/dominio/coverage/`.                                                                                             |
| Permisos y seguridad      | 39 casos de matriz HTTP y casos adicionales de SEC-01 a SEC-19. Incluyen rechazos sin efectos operativos, protección de datos, entradas SQL, archivos falsos, origen y límites de intentos. [Evidencia por caso](seguridad.md).                             |
| MySQL                     | 41 pruebas aprobadas en ocho archivos. Incluyen concurrencia, administración de cuentas, migración y paginación de auditoría, consistencia entre instancias y reversión de transacciones.                                                                   |
| CP-32 en archivo y MySQL  | Aprobó el bloqueo de escritura tras restaurar y la conciliación con un corte cifrado posterior. Se conservaron las remisiones, el PDF original, los recibos de sincronización y los contadores. [Procedimiento de recuperación](recuperacion-operativa.md). |
| Navegador y accesibilidad | Fase 1 aprobó 13 recorridos y 9 controles axe. Fase 2 aprobó 18 recorridos y 18 controles axe. Fase 3 verificó un ciclo sin red, escaneo sintético, alerta de faltante, cierre, PDF, respaldo, aislamiento de cuentas y reportes, con 2 controles axe.      |
| Usuarios y auditoría      | Cinco recorridos de navegador y tres controles axe aprobados. Cubren alta con cambio inicial, revocación en otra sesión, rol, desactivación, filtros y permisos. [Detalle funcional](usuarios-auditoria.md).                                                |
| CP-25 y CP-26             | Se recuperaron 503 comandos tras una interrupción, con 501 renglones y un único folio. La migración fallida y la falta de espacio en IndexedDB preservaron la versión recuperable y los pendientes. [Regresiones](matriz-local.md).                         |
| Dependencias              | La auditoría con umbral alto pasó. Encontró 0 altas, 0 críticas, 8 moderadas y 2 bajas. El detalle se conserva en `artifacts/fase-4/auditoria-dependencias.json`.                                                                                           |

Gitleaks revisó el historial de todas las ramas del repositorio sin detectar secretos. El prototipo de fase 0 también aprobó el escaneo, el PDF provisional y la conservación del folio al repetir el envío.

## Corrección de CP-32

La reproducción inicial del 14 de noviembre asignó `REM-2026-000001` a dos remisiones distintas después de restaurar una instantánea anterior a la primera emisión. El almacenamiento recuperado vuelve a aceptar cierres solo después de una conciliación confirmada. En el diagnóstico de archivo se conservó `REM-2026-000001` para su remisión original y la nueva recibió `REM-2026-000002`. La prueba de MySQL repitió el escenario con una copia cifrada restaurada en otra base. Si falta un corte completo con las emisiones posteriores al respaldo, los cierres permanecen bloqueados.

## Regresiones de operación y publicación

- En `operacion.test.js`, CP-08 y CP-29 conservan los bytes del PDF, los importes y el folio después de renombrar el destino y añadir un precio retroactivo. El folio de un envío de 2025 conserva ese año al sincronizar en 2026. CP-11 y CP-24 guardan el conflicto de una edición obsoleta con reloj adelantado y devuelven la remisión cerrada del servidor para revisión.
- En Chromium, los casos CP-03, CP-06 y CP-15 comprueban que la captura manual conserva el código leído, que una remisión cerrada queda fuera de edición y que un faltante se muestra y queda registrado sin impedir el cierre.
- CP-31 mantiene el HTML anterior durante un fallo simulado al despublicar. El panel muestra el fallo, permite regenerar, retira el aviso del portal y actualiza la versión de la entrada. Lighthouse midió LCP de 1 989 ms frente al límite de 2 500 ms y rendimiento de 97/100.

## Carga local

Se sembraron 30 000 renglones distribuidos en 60 remisiones de cinco años, con movimientos, PDF y 30 066 eventos de auditoría. Diez usuarios concurrentes completaron 100 ciclos, con 400 lecturas de catálogo, histórico, inventario y reportes y 300 escrituras de creación, captura y cierre. Las 700 comprobaciones aprobaron y se persistieron 30 100 renglones. La consulta inicial de inventario devolvió los 30 000 movimientos con el saldo esperado.

| Métrica                                | Resultado |   Límite |
| -------------------------------------- | --------: | -------: |
| Lecturas, p95                          | 108,42 ms | < 500 ms |
| Escrituras, p95                        | 484,80 ms | < 800 ms |
| Primera consulta de existencias, CP-18 | 334,46 ms | < 500 ms |

La primera medición de referencia, con 30 000 renglones y menos eventos de auditoría, obtuvo p95 de 1 777 ms en lecturas y 5 310 ms en escrituras. La API ahora reutiliza la lectura confirmada de registros operativos mientras el cursor de MySQL siga vigente y almacena los eventos de auditoría en una tabla independiente con filtros indexados. La comparativa mide la aproximación de carga en el mismo equipo local. RNF-01 y RNF-04 requieren repetirla en staging.

## Repetición y evidencias

Con Node.js 24, dependencias instaladas, Chromium para Playwright, MySQL y k6:

```powershell
npm run check:fase4
npm audit --audit-level=high
```

En Windows se puede indicar la ruta de `k6.exe` en `K6_BIN`. `MYSQLD_BIN` y `MYSQL_BIN_DIR` permiten indicar una instalación de MySQL distinta a la predeterminada. Para repetir un bloque por separado están `npm run check:mysql-local`, `npm run check:usuarios`, `npm run check:cola-extensa` y `npm run check:carga-local`.

El resultado agregado queda en `artifacts/fase-4/ejecucion-local.json`. Los informes de esa carpeta incluyen `folios-restaurados.json`, `usuarios-local.json`, `cola-extensa.json`, `carga-local.json` y `k6-resumen.json`. El respaldo restaurado y Lighthouse se documentan en `artifacts/fase-1/` y las pruebas de talleres en `artifacts/fase-2/`.

La fase completa requiere la instalación institucional, la carga en staging, pruebas manuales de compatibilidad y accesibilidad, el equipo físico, una jornada de aceptación con personal del Módulo y la entrega de manuales y capacitación. El [estado de la fase](estado.md) recoge ese alcance.
