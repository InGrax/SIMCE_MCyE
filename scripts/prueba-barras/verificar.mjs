import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { saldoPorProducto, totalesRenglones } from '@simce/dominio';
import { iniciarEnsayo } from './panel-prueba.mjs';
import { etiqueta, muestras } from './muestras.js';

const csv = await readFile(
  new URL('../../packages/panel/src/paginas/operacion/plu-iniciales.csv', import.meta.url),
  'utf8',
);
assert.deepEqual(
  csv.trim().split(/\r?\n/).slice(1),
  muestras.map((m) => m.plu + ',' + m.nombre),
);
const datos = await mkdtemp(join(tmpdir(), 'simce-lector-'));
let ensayo;
let navegador;
try {
  await assert.rejects(iniciarEnsayo({ datos, 'perfil-ios': true }, 0), /HTTPS/);
  ensayo = await iniciarEnsayo({ datos }, 0);
  const { origen, entrada, operacion } = ensayo;
  assert.equal((await fetch(origen + '/simce-prueba.mobileconfig')).status, 404);
  navegador = await chromium.launch();
  const pagina = await navegador.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  pagina.setDefaultTimeout(10000);
  await pagina.goto(origen + '/');
  assert.ok(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await pagina.locator('#peso').fill('472');
  assert.ok(await pagina.locator('#imprimir-todas').isDisabled());
  await pagina.locator('#peso').fill('500');
  assert.equal(
    await pagina.locator('#vista output').innerText(),
    etiqueta(muestras[0], 500).codigo,
  );
  await pagina.locator('#restaurar').click();
  await pagina.emulateMedia({ media: 'print' });
  const codigos = await pagina.locator('#hoja output').allTextContents();
  assert.deepEqual(
    codigos,
    muestras.map((m) => etiqueta(m).codigo),
  );
  // El vídeo procede de los SVG imprimibles, sin enviar los números al lector.
  const barras = await pagina
    .locator('#hoja svg')
    .evaluateAll((svgs) => svgs.map((svg) => new XMLSerializer().serializeToString(svg)));
  await pagina.emulateMedia({ media: 'screen' });
  await pagina.goto(origen + '/panel/');
  await pagina.getByLabel('Correo', { exact: true }).fill(entrada.correo);
  await pagina.getByLabel('Contraseña', { exact: true }).fill(entrada.clave);
  await pagina.getByRole('button', { name: 'Iniciar sesión' }).click();
  await pagina.getByRole('button', { name: 'Abrir menú', exact: true }).click();
  await pagina
    .getByRole('navigation', { name: 'Navegación del panel' })
    .getByRole('button', { name: 'Operación', exact: true })
    .click();
  await pagina.getByText(/Hay precios de prueba/).waitFor();
  await pagina.getByRole('button', { name: 'Nueva remisión', exact: true }).click();
  await pagina.getByLabel('Destino del envío').selectOption({ label: 'Destino de prueba' });
  await pagina.getByRole('button', { name: 'Crear borrador' }).click();
  await pagina.evaluate(() => {
    const lienzo = document.createElement('canvas');
    lienzo.width = 640;
    lienzo.height = 480;
    const ctx = lienzo.getContext('2d');
    const imagen = new Image();
    window.mostrarBarras = (svg) => {
      imagen.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = lienzo.captureStream(8);
      const refrescar = setInterval(() => {
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 640, 480);
        if (imagen.naturalWidth) ctx.drawImage(imagen, 86, 86, 468, 308);
        if (!stream.active) clearInterval(refrescar);
      }, 110);
      return stream;
    };
  });
  await pagina.getByRole('button', { name: 'Leer con cámara' }).click();
  for (const [i, svg] of barras.entries()) {
    await pagina.evaluate((s) => window.mostrarBarras(s), svg);
    await pagina.getByText('Escaneo · ' + codigos[i], { exact: true }).waitFor();
  }
  await pagina.getByRole('button', { name: 'Cerrar cámara' }).click();
  await pagina.getByText('Total de remisión 3.920 kg · $638.08 MXN').waitFor();
  assert.equal(await pagina.getByText(/Existencia insuficiente/).count(), 0);
  await pagina.getByRole('button', { name: 'Cerrar remisión', exact: true }).click();
  await pagina.getByRole('button', { name: 'Descargar PDF definitivo' }).waitFor();
  const { remisiones, movimientos } = await operacion.datos();
  const [remision] = remisiones;
  assert.equal(remision.estado, 'CERRADA');
  assert.deepEqual(remision.etiquetasPendientes ?? [], []);
  assert.equal(remision.renglones.length, 9);
  assert.deepEqual(totalesRenglones(remision.renglones), { gramos: 3920, centavos: 63808 });
  const saldos = saldoPorProducto(movimientos);
  for (const [i, r] of remision.renglones.entries()) {
    const m = muestras[i];
    assert.equal(r.fuentePrecio, 'Simulador de báscula (prueba)');
    assert.equal(r.codigo, codigos[i]);
    assert.equal(r.productoNombre, m.nombre);
    assert.equal(r.precioKgCentavos, m.precioKg);
    assert.equal(r.gramos, m.gramos);
    assert.equal(r.centavos, etiqueta(m).centavos);
    assert.equal(saldos.get(r.productoUuid), 2500 - m.gramos);
  }
  console.log(
    '9 etiquetas leídas por cámara simulada, remisión cerrada, total e inventario correctos.',
  );
} finally {
  await navegador?.close();
  if (ensayo) await new Promise((ok) => ensayo.servidor.close(ok));
  await rm(datos, { recursive: true, force: true });
}
