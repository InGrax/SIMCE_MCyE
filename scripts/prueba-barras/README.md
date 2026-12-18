# Prueba de escaneo continuo

Los nueve productos, sus precios en MXN/kg, especies, presentaciones y pesos de ejemplo están en [muestras.js](./muestras.js). Se usan los mismos datos para las etiquetas y el catálogo del simulador. Los precios son ficticios y la fuente de la remisión es **Simulador de báscula (prueba)**.

## Iniciar la prueba

Con Node.js 24 y las dependencias instaladas, ejecuta desde la raíz del proyecto lo siguiente.

```powershell
npm run build --workspace @simce/panel
npm run prueba:barras
```

1. Abre [Etiquetas de prueba](http://127.0.0.1:3091/) en la computadora. Imprime las nueve a tamaño real (100 %) en papel carta o A4 sin encabezados ni pies. Puedes recortar las piezas o escanearlas en pantalla una por una.
2. Abre el [panel local de ensayo](http://127.0.0.1:3091/panel/) y entra con los datos del archivo `acceso.json` que indica la terminal. Cada arranque crea una cuenta temporal, **Destino de prueba** y 2.500 kg ficticios por producto en un almacén independiente.
3. En **Operación → Remisiones → Nueva remisión**, elige **Destino de prueba** y pulsa **Crear borrador**.
4. Pulsa **Leer con cámara** y enfoca una etiqueta completa. Al aparecer **Agregado**, pasa a la siguiente. También puedes usar **Ingresar código** y pulsar Intro después de cada número. El panel calcula el peso y asigna el precio y la fuente automáticamente.
5. Con una lectura de cada etiqueta original, comprueba **9 piezas · 3.920 kg · $638.08 MXN**. Pulsa **Cerrar remisión** para probar el descuento de existencias y la descarga del PDF. Si hay lecturas repetidas, revísalas antes del cierre.

## Usar el celular

El enlace de 127.0.0.1 corresponde a la computadora. En Android con reenvío USB del puerto 3091, abre `http://localhost:3091/panel/` en el teléfono. Para una red privada con HTTPS, inicia el servidor con `npm run prueba:barras -- --ip IP_DE_LA_COMPUTADORA`. El teléfono debe reconocer el certificado para esa IP. El servidor busca `panel-cert.pem` y `panel-key.pem` en `tmp/prueba-fisica-barras/.local` o en la carpeta indicada con `--datos`. Mantén los archivos de acceso y las llaves fuera de la web.

La opción `--perfil-ios` es voluntaria y requiere `--ip`. Solo sirve `simce-prueba.mobileconfig` desde el mismo origen HTTPS del ensayo. Úsela únicamente en una red privada controlada, con un certificado que el dispositivo ya reconozca y un perfil autorizado. Verifique su contenido y firmante por un canal independiente antes de instalarlo. Si necesita configurar la confianza inicial, use el canal de gestión de dispositivos de la institución. El servidor de ensayo no comprueba la firma del perfil.

## Otras comprobaciones

- La etiqueta inicial de nuggets de conejo lleva el código `2010101086955`. Debe agregar 0.470 kg a $185.00/kg por un importe de $86.95.
- Cambia el peso en pasos de 5 g para simular otras piezas. La hoja y su total se actualizan juntos. Usa **Restablecer pesos** para volver al lote original.
- En **Probar otro PLU o importe**, genera el PLU `000000` con $86.95. La lectura debe quedar pendiente de revisión y no sumar al total.
- Para generar únicamente el HTML sin servidor, ejecuta `node scripts/prueba-barras/generar.mjs` y abre `tmp/prueba-fisica-barras/index.html`. Funciona sin conexión.
- `npm run check:barras` usa Chromium de Playwright y una cuenta aislada para leer las nueve imágenes impresas con una cámara simulada y comprobar la remisión y el inventario.

Al terminar, detén el servidor con Ctrl+C. Antes de usar una báscula física, sustituye los precios de prueba por las tarifas autorizadas y verifica cada PLU con una etiqueta real.
