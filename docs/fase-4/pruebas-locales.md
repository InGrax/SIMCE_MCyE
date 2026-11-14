# Pruebas locales del 14 de noviembre de 2026

Ejecutadas con Node.js 24.22.1, Chromium y MySQL 8.0.44. Las pruebas utilizan cuentas y datos sintéticos en carpetas y bases temporales aisladas. Los scripts MySQL crean su propia instancia en loopback y la eliminan al terminar.

La suite general aprobó 171 pruebas, análisis estático, formato y revisión del repositorio. La compilación de API, panel y portal pasó. Las cinco pruebas MySQL omitidas por la suite general sí se ejecutaron mediante el comando específico de integración. El diagnóstico CP-32 se ejecutó por separado y falló como se detalla abajo.

| Comprobación                  | Resultado                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seguridad adicional           | 26 pruebas en `seguridadFase4.test.js`. Se añadieron manipulación de parámetros de borrador, intercambio de folios y claves privadas, ejecutables disfrazados de imagen, diez intentos de login con recuperación tras el plazo y privacidad en dos páginas de réplica.                                              |
| Integración MySQL             | 15 pruebas aprobadas. Incluyen entradas SQL en consultas y escaneos, comparación del estado antes/después y comprobación de que se conserva el esquema. El parámetro `q` de productos se ignora actualmente, por lo que ese recorrido no acredita una búsqueda SQL aún inexistente.                                 |
| Respaldo y restauración MySQL | Aprobados. Cifrado AES-256-GCM, restauración en otra base vacía, igualdad de registros operativos y PDF, imagen conservada por SHA-256, HTML regenerado y sesiones/enlaces anteriores invalidados.                                                                                                                  |
| Fase 1                        | 13 recorridos aprobados y nueve controles de accesibilidad sin incidencias graves. Lighthouse midió LCP de 2075,802 ms y rendimiento de 96/100.                                                                                                                                                                     |
| Fase 2                        | 18 recorridos y 18 controles de accesibilidad aprobados.                                                                                                                                                                                                                                                            |
| Fase 3 y SEC-19               | Aprobados captura, escaneo sintético, PDF y respaldo sin conexión. Se añadió salida sin red, ingreso de otra cuenta en el mismo navegador y regreso al autor original. La segunda cuenta tuvo cero pendientes y no vio la remisión local. Al regresar se sincronizaron las cinco operaciones con su autor original. |
| CP-32, copia antigua          | **Falló**. La reproducción sobre instantáneas de archivo asignó `REM-2026-000001` a dos remisiones distintas.                                                                                                                                                                                                       |

## Repetición

Con Node.js 24 activo y el proyecto compilado:

```powershell
npm run check
npm run check:mysql-local
npm run check:fase1
npm run check:fase2
npm run check:fase3
node scripts/verificar-folios-restaurados.mjs
```

El último comando devuelve código 1 mientras siga presente el defecto CP-32. El diagnóstico está separado de la suite general para permitir ejecutar y leer ambos resultados explícitamente. Sus datos temporales se eliminan incluso al detectar la colisión. El informe queda en `artifacts/fase-4/folios-restaurados.json`. Las evidencias de MySQL, respaldo y Lighthouse quedan en `artifacts/fase-1/`, y las de talleres en `artifacts/fase-2/`.

## Defecto reproducido en CP-32

1. Preparar el catálogo y una cuenta sintéticos y conservar una instantánea antes del primer cierre.
2. Cerrar una remisión en el estado original. Se emite `REM-2026-000001`.
3. Abrir otra instancia desde la instantánea antigua y cerrar una remisión distinta.
4. El contador restaurado vuelve a asignar `REM-2026-000001`.

La reproducción utiliza el servicio operativo real con almacenamiento de archivo. La restauración MySQL probada restaura íntegramente los registros incluidos en el respaldo, pero no acredita recuperación de operaciones posteriores a su fecha. El caso CP-32 sigue abierto hasta implementar un procedimiento que concilie las operaciones, documentos y consecutivos emitidos después del corte, y que impida nuevos cierres mientras esa conciliación esté pendiente. Reenviar cierres sin conciliar el orden tampoco garantiza conservar los folios originales.

## Alcance pendiente

La administración de usuarios desde el panel, la revocación administrativa y los filtros de auditoría todavía necesitan implementación. Las pruebas de roles y sesiones existentes verifican los mecanismos disponibles. Continúan pendientes la matriz completa de seguridad, la prueba de carga con 30 000 renglones y 10 usuarios mediante k6, y las comprobaciones institucionales de alojamiento, equipo real y aceptación.
