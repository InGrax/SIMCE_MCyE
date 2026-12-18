import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hoyOperativo } from '@simce/dominio';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { crearAplicacion } from '../packages/api/src/app.js';
import { crearAlmacenCatalogo } from '../packages/api/src/catalogo/almacen.js';
import { AlmacenCmsArchivo } from '../packages/api/src/cms/almacen.js';
import { crearAutenticacion, hashClave } from '../packages/api/src/cms/autenticacion.js';
import { crearRutasCms } from '../packages/api/src/cms/rutas.js';
import { crearAlmacenOperacion } from '../packages/api/src/operacion/almacen.js';
import { crearServicioOperacion } from '../packages/api/src/operacion/servicio.js';

function fotogramaEtiqueta(ean) {
  const codigos = [
    '0001101',
    '0011001',
    '0010011',
    '0111101',
    '0100011',
    '0110001',
    '0101111',
    '0111011',
    '0110111',
    '0001011',
  ];
  const invertir = (bits) => [...bits].map((b) => (b === '0' ? '1' : '0')).join('');
  const izquierda = [...ean.slice(1, 7)]
    .map((d, i) =>
      'LLGGLG'[i] === 'L' ? codigos[d] : [...invertir(codigos[d])].reverse().join(''),
    )
    .join('');
  const barras =
    '101' +
    izquierda +
    '01010' +
    [...ean.slice(7)].map((d) => invertir(codigos[d])).join('') +
    '101';
  const ancho = 640;
  const alto = 480;
  const cuadro = Buffer.alloc(ancho * alto * 1.5, 128);
  cuadro.fill(235, 0, ancho * alto);
  for (let y = 126; y < 354; y++)
    for (const [i, barra] of [...barras].entries())
      if (barra === '1') cuadro.fill(16, y * ancho + 82 + i * 5, y * ancho + 87 + i * 5);
  return Buffer.concat([Buffer.from('FRAME\n'), cuadro]);
}
function videoDePrueba() {
  return Buffer.concat([
    Buffer.from('YUV4MPEG2 W640 H480 F5:1 Ip A1:1 C420jpeg\n'),
    ...Array(15).fill(fotogramaEtiqueta('2010101086955')),
    ...Array(60).fill(fotogramaEtiqueta('2010102010003')),
  ]);
}

const carpeta = await mkdtemp(join(tmpdir(), 'simce-fase-tres-'));
const archivo = join(carpeta, 'estado.json');
const video = join(carpeta, 'ean-13.y4m');
const almacen = new AlmacenCmsArchivo(archivo);
const clave = randomBytes(18).toString('base64url');
const usuario = {
  id: randomUUID(),
  correo: 'responsable@example.test',
  rol: 'responsable',
  activo: true,
  debeCambiar: false,
  hash: await hashClave(clave),
};
const otraCuenta = { ...usuario, id: randomUUID(), correo: 'otra-cuenta@example.test' };
await almacen.cambiar((s) => s.usuarios.push(usuario, otraCuenta));
const catalogo = crearAlmacenCatalogo(almacen);
const guardar = (tipo, fila) =>
  catalogo.guardar(usuario, () => ({ tipo, fila, accion: 'DATOS_SINTETICOS' }));
const linea = await guardar('lineas', {
  uuid: randomUUID(),
  nombre: 'Hamburguesas',
  activo: true,
  version: 1,
});
const especie = await guardar('especies', {
  uuid: randomUUID(),
  nombre: 'Conejo',
  activo: true,
  version: 1,
});
const destino = await guardar('destinos', {
  uuid: randomUUID(),
  nombre: 'Destino sintético',
  activo: true,
  version: 1,
});
const producto = await guardar('productos', {
  uuid: randomUUID(),
  nombre: 'Hamburguesa de prueba',
  activo: true,
  version: 1,
  plu: '010101',
  linea_uuid: linea.uuid,
  especie_uuid: especie.uuid,
  presentacion: 'Estándar',
});
await guardar('precios', {
  uuid: randomUUID(),
  producto_uuid: producto.uuid,
  precio_kg_centavos: 18500,
  vigente_desde: '2025-01-01',
  revision_documentos: false,
});
const operacion = crearServicioOperacion(crearAlmacenOperacion(almacen, catalogo));
const otroProducto = await guardar('productos', {
  ...producto,
  uuid: randomUUID(),
  plu: '010199',
  nombre: 'Chorizo de prueba',
});
await guardar('precios', {
  uuid: randomUUID(),
  producto_uuid: otroProducto.uuid,
  precio_kg_centavos: 9850,
  vigente_desde: '2025-01-01',
  revision_documentos: false,
});
const origenes = [];
const auth = await crearAutenticacion({
  almacen,
  secreto: randomBytes(48).toString('hex'),
  origenes,
});
const rutas = crearRutasCms({ almacen, auth, catalogo, operacion });
const app = crearAplicacion({
  cms: { auth, rutas, carpetaPortal: carpeta, carpetaPanel: resolve('packages/panel/dist') },
});
const servidor = app.listen(0, '127.0.0.1');
await new Promise((ok, no) => {
  servidor.once('listening', ok);
  servidor.once('error', no);
});
const origen = `http://127.0.0.1:${servidor.address().port}`;
origenes.push(origen);

let browser;
const errores = [];
try {
  await writeFile(video, videoDePrueba());
  browser = await chromium.launch({
    headless: true,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-video-capture=${video}`,
    ],
  });
  const contexto = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: 'reduce',
    acceptDownloads: true,
  });
  const pagina = await contexto.newPage();
  const descargar = async (nombre) => {
    const descarga = pagina.waitForEvent('download');
    await pagina.getByRole('button', { name: nombre }).click();
    const archivo = await descarga;
    assert.equal(await archivo.failure(), null);
    return { nombre: archivo.suggestedFilename(), bytes: await readFile(await archivo.path()) };
  };
  pagina.setDefaultTimeout(12_000);
  pagina.on('pageerror', (error) => errores.push(error.message));
  await pagina.goto(`${origen}/panel/`);
  await pagina.getByLabel('Correo', { exact: true }).fill(usuario.correo);
  await pagina.getByLabel('Contraseña', { exact: true }).fill(clave);
  await pagina.getByRole('button', { name: 'Iniciar sesión' }).click();
  await pagina.getByRole('heading', { name: 'Inicio', exact: true }).waitFor();
  await pagina.getByRole('button', { name: 'Abrir menú', exact: true }).click();
  const navegacion = pagina.getByRole('navigation', { name: 'Navegación del panel' });
  for (const nombre of [
    'Inicio',
    'Solicitudes',
    'Participantes',
    'Talleres',
    'Contenido',
    'Bitácora',
  ])
    await navegacion.getByRole('button', { name: nombre, exact: true }).waitFor();
  await navegacion.getByRole('button', { name: 'Operación', exact: true }).click();
  const herramienta = pagina.getByRole('combobox', { name: 'Herramienta' });
  await pagina.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await herramienta.selectOption('bascula');
  const claves = pagina.getByRole('region', { name: 'Productos y claves propuestas' });
  const ficha = pagina.getByRole('region', { name: 'Detalle y acciones de báscula' });
  const filaBascula = (nombre) => claves.getByRole('button', { name: nombre });
  const hamburguesa = filaBascula(/010101 · Hamburguesa de prueba/);
  await hamburguesa.waitFor();
  assert.equal(await hamburguesa.getAttribute('aria-pressed'), 'true');
  assert.equal(await ficha.getByLabel('Producto programado').count(), 0);
  const etiqueta = ficha.getByLabel('Etiqueta de comprobación');
  const comprobar = ficha.getByRole('button', { name: 'Comprobar PLU' });
  const nuevoPlu = ficha.getByLabel('Nuevo PLU');
  const editarPrecio = ficha.getByRole('heading', { name: 'Cambiar precio por kg' });
  const importe = ficha.getByLabel('Precio por kilogramo (MXN)');
  const vigencia = ficha.getByLabel('Vigente desde');
  const guardarPrecio = ficha.getByRole('button', { name: 'Guardar precio' });
  for (const control of [
    etiqueta,
    comprobar,
    nuevoPlu,
    editarPrecio,
    importe,
    vigencia,
    guardarPrecio,
  ])
    assert.equal(await control.isVisible(), true);
  await etiqueta.fill('2010101086955');
  await comprobar.click();
  await ficha.getByText(/Coincide con Hamburguesa de prueba/).waitFor();
  await hamburguesa.press('Enter');
  assert.equal(await hamburguesa.getAttribute('aria-pressed'), 'true');
  assert.equal(await etiqueta.inputValue(), '2010101086955');
  const propuesta = filaBascula(/010103 · Salchicha/);
  await propuesta.press('Enter');
  assert.equal(await hamburguesa.getAttribute('aria-pressed'), 'false');
  assert.equal(await propuesta.getAttribute('aria-pressed'), 'true');
  assert.equal(await ficha.getByLabel('Nombre del producto').inputValue(), 'Salchicha');
  const chorizo = filaBascula(/010199 · Chorizo de prueba/);
  await chorizo.click();
  assert.equal(await ficha.getByLabel('Nombre del producto').count(), 0);
  assert.equal(await etiqueta.inputValue(), '');
  await etiqueta.fill('2010101086955');
  await comprobar.click();
  await ficha
    .getByRole('alert')
    .filter({ hasText: /corresponde a otro producto/ })
    .waitFor();
  await nuevoPlu.fill('010102');
  await ficha.getByRole('button', { name: 'Guardar nuevo PLU' }).click();
  const filaPrecio = filaBascula(/010102 · Chorizo de prueba/);
  await filaPrecio.waitFor();
  assert.equal(await filaPrecio.getAttribute('aria-pressed'), 'true');
  const confirmar = ficha.getByRole('button', { name: 'Confirmar precio en báscula' });
  for (const plu of ['010101', '010102']) {
    await filaBascula(new RegExp(plu + ' · .*Por confirmar')).click();
    await confirmar.click();
    await filaBascula(new RegExp(plu + ' · .*Confirmado')).waitFor();
  }
  await filaBascula(/010102 · Chorizo de prueba.*98\.50 MXN\/kg · Confirmado/).waitFor();
  assert.equal(await vigencia.inputValue(), hoyOperativo());
  await importe.fill('100,00');
  await guardarPrecio.click();
  await ficha.getByText('Precio guardado.', { exact: true }).waitFor();
  await filaBascula(/010102 · Chorizo de prueba.*100\.00 MXN\/kg · Por confirmar/).waitFor();
  assert.ok((await vigencia.inputValue()) > hoyOperativo());
  await vigencia.fill(hoyOperativo());
  assert.equal(await guardarPrecio.isDisabled(), true);
  await vigencia.fill('2026-01-01');
  assert.equal(await ficha.getByLabel('Motivo del precio retroactivo').isVisible(), true);
  await vigencia.fill('2099-01-01');
  await importe.fill('120.75');
  await guardarPrecio.click();
  await ficha.getByText('Precio programado.', { exact: true }).waitFor();
  await ficha.getByText(/01\/01\/2099 · \$120\.75 MXN\/kg/).waitFor();
  await confirmar.click();
  await filaBascula(/010102 · Chorizo de prueba.*100\.00 MXN\/kg · Confirmado/).waitFor();
  const precios = (await catalogo.leer()).precios;
  assert.deepEqual(
    precios.filter((p) => p.producto_uuid === otroProducto.uuid).map((p) => p.precio_kg_centavos),
    [9850, 10000, 12075],
  );
  assert.deepEqual(
    precios.filter((p) => p.producto_uuid === producto.uuid).map((p) => p.precio_kg_centavos),
    [18500],
  );
  await pagina.getByText('Sincronización', { exact: true }).click();
  await pagina.getByRole('button', { name: 'Preparar dispositivo' }).click();
  await pagina.getByText(/Dispositivo preparado para continuar/).waitFor();
  await contexto.setOffline(true);
  await pagina.reload();
  await pagina.getByRole('heading', { name: 'Remisiones', exact: true }).waitFor();
  await pagina.getByText(/Sin conexión · 0 pendientes/).waitFor();
  await herramienta.selectOption('bascula');
  await filaPrecio.click();
  assert.equal(await editarPrecio.count(), 0);
  assert.equal(await nuevoPlu.count(), 0);
  assert.equal(await etiqueta.isVisible(), true);
  await herramienta.selectOption('inventario');
  await pagina.getByRole('button', { name: 'Registrar lote de producción', exact: true }).click();
  await pagina.getByRole('combobox', { name: 'Producto del lote' }).selectOption(producto.uuid);
  await pagina.getByLabel('Área', { exact: true }).fill('Prueba local');
  await pagina.getByLabel('Persona responsable').fill('Responsable de ensayo');
  await pagina.getByLabel('Cantidad producida (kg)').fill('0.500');
  await pagina.getByLabel('Caducidad', { exact: true }).fill('2099-12-31');
  await pagina.getByRole('button', { name: 'Registrar lote', exact: true }).click();
  await pagina.getByText('Existencia 0.500 kg', { exact: true }).waitFor();
  await herramienta.selectOption('remisiones');
  await pagina.getByRole('button', { name: 'Nueva remisión', exact: true }).click();
  await pagina.getByRole('combobox', { name: 'Destino del envío' }).selectOption(destino.uuid);
  await pagina.getByLabel('Folio de la hoja en papel (opcional)').fill('P-01');
  await pagina.getByRole('button', { name: 'Crear borrador' }).click();
  const camara = pagina.getByRole('button', { name: 'Leer con cámara' });
  const agregar = pagina.getByRole('button', { name: 'Agregar a la remisión', exact: true });
  await camara.waitFor();
  const caja = await camara.boundingBox();
  assert.ok(caja && caja.height >= 44 && caja.y >= 0 && caja.y + caja.height <= 844);
  await pagina.setViewportSize({ width: 320, height: 640 });
  assert.ok(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await pagina.setViewportSize({ width: 390, height: 844 });
  assert.equal(await agregar.isVisible(), false);
  await pagina.evaluate(() => {
    const dispositivos = navigator.mediaDevices;
    const original = dispositivos.getUserMedia.bind(dispositivos);
    dispositivos.getUserMedia = () => {
      dispositivos.getUserMedia = original;
      return Promise.reject(new DOMException('Permiso denegado', 'NotAllowedError'));
    };
  });
  await camara.tap();
  await pagina.getByRole('alert').filter({ hasText: 'Permite el acceso a la cámara' }).waitFor();
  await pagina.getByRole('button', { name: 'Ingresar código' }).tap();
  const ean = pagina.getByLabel('Código EAN-13', { exact: true });
  await ean.fill('2000000086958');
  await ean.press('Enter');
  await pagina.getByText(/El código no identifica un producto/).waitFor();
  await pagina.getByRole('button', { name: 'Revisar etiqueta' }).click();
  assert.equal(await pagina.getByLabel('Código leído (opcional)').inputValue(), '2000000086958');
  await pagina.getByRole('button', { name: 'Omitir lectura' }).tap();
  await camara.tap();
  await pagina.getByText('Total de remisión 0.470 kg · $86.95 MXN').waitFor();
  await pagina.getByText('Total de remisión 0.570 kg · $96.95 MXN').waitFor();
  assert.equal(await pagina.locator('video').count(), 1);
  assert.equal(await agregar.isVisible(), false);
  await pagina.getByRole('button', { name: 'Cerrar cámara' }).click();
  await pagina.getByRole('button', { name: 'Deshacer última lectura' }).click();
  await pagina.getByRole('button', { name: 'Ingresar código' }).click();
  await ean.fill('2010101086955');
  await ean.press('Enter');
  await pagina.getByRole('button', { name: 'Contar otra pieza' }).waitFor();
  await pagina.getByRole('button', { name: 'Omitir lectura' }).click();
  await pagina.getByRole('button', { name: 'Cambiar método' }).click();
  const fuente = pagina.getByLabel('¿Dónde verificaste el precio?');
  await pagina.getByRole('button', { name: 'Captura manual', exact: true }).click();
  await pagina
    .getByRole('combobox', { name: 'Producto de la captura' })
    .selectOption(producto.uuid);
  await pagina
    .getByRole('combobox', { name: 'Precio de etiquetado por kg' })
    .selectOption({ label: '$185.00 MXN · desde 2025-01-01' });
  await fuente.selectOption('otra');
  await pagina.getByLabel('Especifica la fuente').fill(' ');
  await pagina.getByLabel('Peso capturado (kg)').fill('0.530');
  await agregar.tap();
  await pagina.getByRole('region', { name: 'Agregar producto' }).getByRole('alert').waitFor();
  await pagina.getByLabel('Especifica la fuente').fill('Registro de etiquetado de prueba');
  await agregar.tap();
  await pagina.getByText('Total de remisión 1.000 kg · $185.00 MXN').waitFor();
  await pagina.getByText(/Existencia insuficiente al cierre.*0\.500 kg/).waitFor();
  await pagina.getByRole('button', { name: 'Cerrar remisión', exact: true }).click();
  await pagina.getByText(/Sin conexión · 11 pendientes/).waitFor();
  await herramienta.selectOption('respaldo');
  const copia = await descargar('Exportar respaldo local');
  await pagina
    .getByLabel('Seleccionar respaldo local')
    .setInputFiles({ name: copia.nombre, mimeType: 'application/json', buffer: copia.bytes });
  await pagina.getByRole('button', { name: 'Restaurar operaciones' }).click();
  await pagina.getByText(/0 recuperadas · 11 duplicadas/).waitFor();
  // El reloj avanza solo en esta vista hasta que se recargue la página.
  await pagina.evaluate(() => {
    const posterior = Date.now() + 73 * 3600000;
    Date.now = () => posterior;
    window.dispatchEvent(new Event('focus'));
  });
  await pagina.getByRole('button', { name: 'Iniciar sesión' }).waitFor();
  await pagina.getByText(/El acceso local terminó/).waitFor();
  assert.equal(await herramienta.count(), 0);
  await pagina.reload();
  await pagina.getByText(/Sin conexión · 11 pendientes/).waitFor();
  const listado = pagina.getByRole('region', {
    name: 'Histórico de remisiones',
    includeHidden: true,
  });
  const detalle = pagina.getByRole('region', { name: 'Detalle y acciones', includeHidden: true });
  const fila = listado.getByRole('button', { name: /Destino sintético.*PROV-/ });
  await fila.click();
  assert.equal(await listado.isVisible(), false);
  await detalle.getByRole('button', { name: 'Volver a remisiones' }).click();
  await fila.waitFor();
  await fila.evaluate(() => new Promise((ok) => requestAnimationFrame(ok)));
  assert.equal(await fila.evaluate((boton) => boton === document.activeElement), true);
  await fila.click();
  const provisional = await descargar('Descargar PDF provisional');
  assert.match(provisional.nombre, /^PROV-.+\.pdf$/);
  assert.equal((await operacion.datos()).remisiones.length, 0);
  // SEC-19: la cola conserva su autor al salir y cambiar de cuenta en el mismo navegador.
  await pagina.getByRole('button', { name: 'Abrir menú', exact: true }).click();
  await pagina.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
  await pagina.getByRole('button', { name: 'Iniciar sesión' }).waitFor();
  await contexto.setOffline(false);
  const entrar = async (correo) => {
    await pagina.getByLabel('Correo', { exact: true }).fill(correo);
    await pagina.getByLabel('Contraseña', { exact: true }).fill(clave);
    await pagina.getByRole('button', { name: 'Iniciar sesión' }).click();
    await pagina.getByRole('button', { name: 'Abrir menú', exact: true }).click();
    await pagina
      .getByRole('navigation', { name: 'Navegación del panel' })
      .getByRole('button', { name: 'Operación', exact: true })
      .click();
  };
  await entrar(otraCuenta.correo);
  await pagina.getByText(/Con conexión · 0 pendientes/).waitFor();
  assert.equal(await pagina.getByRole('button', { name: /Destino sintético.*PROV-/ }).count(), 0);
  assert.equal((await operacion.datos()).remisiones.length, 0);
  await pagina.getByRole('button', { name: 'Abrir menú', exact: true }).click();
  await pagina.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
  await entrar(usuario.correo);
  await pagina.getByText(/Con conexión · 0 pendientes/).waitFor({ timeout: 35_000 });
  await listado.getByRole('button', { name: /Destino sintético/ }).click();
  await detalle.getByText(/^REM-\d{4}-\d+$/).waitFor({ timeout: 35_000 });
  await pagina.getByText(/Con conexión · 0 pendientes/).waitFor();
  assert.match((await descargar('Descargar PDF definitivo')).nombre, /^REM-\d{4}-\d+\.pdf$/);
  assert.equal(await detalle.getByRole('heading', { name: 'Agregar producto' }).count(), 0);
  assert.equal(await detalle.getByRole('button', { name: 'Cerrar remisión' }).count(), 0);
  await pagina.setViewportSize({ width: 1366, height: 900 });
  const [columnaLista, columnaDetalle] = await Promise.all([
    listado.boundingBox(),
    detalle.boundingBox(),
  ]);
  assert.ok(columnaLista && columnaDetalle && columnaLista.x < columnaDetalle.x);
  assert.equal(columnaLista.y, columnaDetalle.y);
  const estado = await operacion.datos();
  assert.equal(estado.remisiones.length, 1);
  assert.equal(estado.remisiones[0].autorUuid, usuario.id);
  assert.equal(estado.remisiones[0].renglones[0].gramos, 470);
  assert.deepEqual(
    estado.remisiones[0].renglones.map((r) => r.fuentePrecio),
    ['Programación confirmada de báscula', 'Registro de etiquetado de prueba'],
  );
  assert.equal(estado.remisiones[0].faltantes[0].gramos, 500);
  assert.equal(estado.movimientos.filter((m) => m.tipo === 'SALIDA').length, 2);
  assert.equal(
    createHash('sha256').update(provisional.bytes).digest('hex'),
    estado.documentos.find((d) => d.tipo === 'PROVISIONAL').sha256,
  );
  await pagina.getByRole('button', { name: 'Reportes', exact: true }).click();
  await pagina.getByRole('combobox', { name: 'Tipo de reporte' }).selectOption('salidas');
  await pagina.getByRole('button', { name: 'Consultar reporte' }).click();
  await pagina.getByRole('table').waitFor();
  await pagina.getByRole('cell', { name: '185.00', exact: true }).first().waitFor();
  const csv = await descargar('Descargar reporte CSV');
  assert.match(csv.bytes.toString('utf8'), /185\.00/);
  assert.equal((await descargar('Descargar reporte PDF')).bytes.subarray(0, 4).toString(), '%PDF');
  for (const ancho of [320, 1366]) {
    await pagina.setViewportSize({ width: ancho, height: 900 });
    assert.ok(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const axe = await new AxeBuilder({ page: pagina })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    assert.deepEqual(
      axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id),
      [],
    );
  }
  assert.deepEqual(errores, []);
  console.log(
    'Fase 3: PWA, escaneo por teclado y cámara sintética, captura manual, lote y cierre sin conexión, respaldo, recarga, recuperación y reportes validados.',
  );
} finally {
  await browser?.close();
  await new Promise((ok) => servidor.close(ok));
  await rm(archivo, { force: true });
  await rm(video, { force: true });
  await rmdir(carpeta);
}
