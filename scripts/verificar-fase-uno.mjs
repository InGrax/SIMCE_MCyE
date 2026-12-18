import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import lighthouse from 'lighthouse';
import { launch } from 'chrome-launcher';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, writeFile, readFile, readdir, cp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import { crearAplicacion } from '../packages/api/src/app.js';
import { AlmacenCmsArchivo } from '../packages/api/src/cms/almacen.js';
import { crearAutenticacion, hashClave } from '../packages/api/src/cms/autenticacion.js';
import { crearRutasCms } from '../packages/api/src/cms/rutas.js';
import { crearPublicador } from '../packages/api/src/cms/publicacion.js';
import { crearRecuperacion } from '../packages/api/src/cms/recuperacion.js';
import { configurarCorreo } from '../packages/api/src/cms/correo.js';

const raiz = resolve(import.meta.dirname, '..');
const artefactos = join(raiz, 'artifacts/fase-1');
await mkdir(artefactos, { recursive: true });
const temporal = await mkdtemp(join(artefactos, 'ejecucion-'));
const puerto = Number(process.env.FASE1_PORT ?? 4178);
const origen = `http://127.0.0.1:${puerto}`;
const carpetaPortal = join(temporal, 'portal');
await cp(join(raiz, 'packages/portal/dist'), carpetaPortal, { recursive: true });
const almacen = new AlmacenCmsArchivo(join(temporal, 'estado.json'));
const clave = randomBytes(18).toString('base64url');
const nuevaClave = randomBytes(18).toString('base64url');
const hash = await hashClave(clave);
await almacen.cambiar((s) => {
  s.usuarios.push({
    id: randomUUID(),
    correo: 'prueba@example.test',
    rol: 'admin',
    hash,
    activo: true,
    debeCambiar: true,
  });
});
const auth = await crearAutenticacion({
  almacen,
  secreto: randomBytes(48).toString('hex'),
  origenes: [origen],
});
const carpetaMedios = join(temporal, 'medios');
const publicador = crearPublicador({
  almacen,
  carpetaPortal,
  carpetaMedios,
  moduloSsr: join(raiz, 'packages/portal/dist-ssr/entry-server.js'),
});
await publicador.publicar();
let falloRegeneracion = false;
const recuperacion = crearRecuperacion({
  almacen,
  origenPublico: origen,
  enviarCorreo: configurarCorreo(temporal, { NODE_ENV: 'test', CORREO_MODO: 'archivo' }),
  limpiarCookie: auth.limpiarCookie,
});
const rutas = crearRutasCms({
  almacen,
  auth,
  carpetaMedios,
  recuperacion,
  publicador: {
    ...publicador,
    async publicar() {
      if (falloRegeneracion) throw new Error('Fallo de regeneración simulado para CP-31');
      return publicador.publicar();
    },
  },
});
const app = crearAplicacion({
  cms: { auth, rutas, carpetaPortal, carpetaPanel: join(raiz, 'packages/panel/dist') },
});
const servidor = app.listen(puerto, '127.0.0.1');
await new Promise((ok, no) => {
  servidor.once('listening', ok);
  servidor.once('error', no);
});
let browser, chrome;
const reporte = { flujo: [], accesibilidad: [], errores: [] };
try {
  browser = await chromium.launch({ headless: true });
  const contexto = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const pagina = await contexto.newPage();
  pagina.on('pageerror', (e) => reporte.errores.push(e.message));
  async function axe(nombre, page = pagina) {
    const auditoria = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      // Centinelas internos que redirigen el foco, no controles del portal.
      // Base UI documenta este aviso de axe como comportamiento esperado:
      // https://github.com/mui/base-ui/issues/4845
      .exclude('[data-base-ui-focus-guard]')
      .analyze();
    const problemas = auditoria.violations
      .filter((v) => ['serious', 'critical'].includes(v.impact))
      .map((v) => ({ id: v.id, nodos: v.nodes.map((n) => n.target) }));
    assert.deepEqual(problemas, [], nombre);
    reporte.accesibilidad.push({ nombre, graves: problemas.length });
  }
  await pagina.goto(origen);
  await pagina.evaluate(() => document.fonts.ready);
  await axe('Portal escritorio');
  assert.equal(await pagina.locator('.area-galeria summary').count(), 3);
  for (const resumen of await pagina.locator('.area-galeria summary').all()) {
    await resumen.focus();
    await pagina.keyboard.press('Enter');
  }
  assert.equal(await pagina.locator('.area-galeria[open]').count(), 3);
  await axe('Galerías por área abiertas');
  for (const ancho of [320, 390, 768, 1024, 1440]) {
    await pagina.setViewportSize({ width: ancho, height: 1000 });
    assert.equal(
      await pagina.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      `Galerías a ${ancho}px`,
    );
  }
  await pagina.locator('#areas').scrollIntoViewIfNeeded();
  await pagina.screenshot({ path: join(artefactos, 'galerias-areas-escritorio.png') });
  await pagina.setViewportSize({ width: 390, height: 844 });
  await pagina.locator('.area-galeria summary').first().scrollIntoViewIfNeeded();
  await pagina.screenshot({ path: join(artefactos, 'galerias-areas-movil.png') });
  await pagina.setViewportSize({ width: 1440, height: 1000 });
  reporte.flujo.push('Galerías por área con teclado y sin desbordamiento entre 320 y 1440 px');
  await pagina.getByRole('combobox', { name: 'Filtrar por licenciatura' }).click();
  await axe('Selector de licenciatura abierto');
  await pagina.getByRole('option', { name: 'MVZ', exact: true }).click();
  assert.ok((await pagina.locator('.practica h3').count()) > 0);
  await pagina.getByRole('button', { name: 'Mostrar todas', exact: true }).click();
  await pagina.emulateMedia({ reducedMotion: 'no-preference' });
  for (const nombre of ['Pastor', 'Jamón', 'Hamburguesa']) {
    await pagina.getByRole('button', { name: nombre, exact: true }).click();
  }
  await pagina.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('#producto-detalle')).opacity === '1' &&
      !document.querySelector('[data-saliendo]'),
  );
  assert.equal(await pagina.locator('#producto-detalle h3').textContent(), 'Hamburguesa');
  assert.equal(await pagina.locator('.producto-ficha[aria-hidden="false"]').count(), 1);
  for (const nombre of ['Asesorías académicas', 'Formación de estudiantes', 'Matanza y faenado']) {
    await pagina.getByRole('button', { name: nombre, exact: true }).click();
  }
  await pagina.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('#actividad-detalle')).opacity === '1' &&
      !document.querySelector('[data-saliendo]'),
  );
  assert.equal(await pagina.locator('#actividad-detalle h3').textContent(), 'Matanza y faenado');
  await pagina.getByRole('combobox', { name: 'Filtrar por licenciatura' }).click();
  await pagina.getByRole('listbox').waitFor();
  await pagina.keyboard.press('Escape');
  await pagina.getByRole('listbox').waitFor({ state: 'hidden' });
  await pagina.waitForFunction(() => document.activeElement.id === 'filtro-licenciatura');
  assert.equal(
    await pagina
      .getByRole('combobox', { name: 'Filtrar por licenciatura' })
      .evaluate((elemento) => elemento === document.activeElement),
    true,
  );
  await pagina.emulateMedia({ reducedMotion: 'reduce' });
  await pagina.getByRole('button', { name: 'Pastor', exact: true }).focus();
  await pagina.keyboard.press('Enter');
  assert.equal(
    await pagina
      .locator('#producto-detalle')
      .evaluate((elemento) => getComputedStyle(elemento).opacity),
    '1',
  );
  reporte.flujo.push('Selecciones rápidas, desplegable accesible, Escape y movimiento reducido');
  await pagina.goto(`${origen}/panel/`);
  async function entrar(contrasena) {
    await pagina.getByLabel('Correo', { exact: true }).fill('prueba@example.test');
    await pagina.getByLabel('Contraseña', { exact: true }).fill(contrasena);
    await pagina.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  }
  await entrar(clave);
  await pagina.getByRole('button', { name: 'Volver al inicio de sesión', exact: true }).click();
  await pagina.getByRole('button', { name: 'Iniciar sesión', exact: true }).waitFor();
  await pagina.reload();
  await pagina.getByRole('button', { name: 'Iniciar sesión', exact: true }).waitFor();
  await entrar(clave);
  await pagina.getByLabel('Contraseña inicial', { exact: true }).waitFor();
  await almacen.cambiar((s) => {
    for (const sesion of s.sesiones) sesion.ultimaActividad = Date.now() - 8 * 3600_000 - 1;
  });
  await pagina.getByLabel('Contraseña inicial', { exact: true }).fill(clave);
  await pagina.getByLabel('Nueva contraseña', { exact: true }).fill(nuevaClave);
  await pagina.getByRole('button', { name: 'Actualizar contraseña' }).click();
  await pagina.getByRole('button', { name: 'Iniciar sesión', exact: true }).waitFor();
  assert.equal(
    await pagina.getByRole('heading', { name: 'Cambia tu contraseña inicial' }).count(),
    0,
  );
  await entrar(clave);
  await pagina.getByLabel('Contraseña inicial', { exact: true }).fill('Contraseña incorrecta');
  await pagina.getByLabel('Nueva contraseña', { exact: true }).fill(nuevaClave);
  await pagina.getByRole('button', { name: 'Actualizar contraseña' }).click();
  await pagina
    .getByRole('alert')
    .filter({ hasText: 'La contraseña actual no es correcta' })
    .waitFor();
  await pagina.getByRole('heading', { name: 'Cambia tu contraseña inicial' }).waitFor();
  await pagina.setViewportSize({ width: 390, height: 844 });
  await axe('Cambio de contraseña móvil con error');
  await pagina.screenshot({ path: join(artefactos, 'cambio-clave-movil.png'), fullPage: true });
  await pagina.setViewportSize({ width: 1440, height: 1000 });
  await pagina.getByLabel('Contraseña inicial', { exact: true }).fill(clave);
  await pagina.getByLabel('Nueva contraseña', { exact: true }).fill(nuevaClave);
  await pagina.getByRole('button', { name: 'Actualizar contraseña' }).click();
  await pagina.getByRole('heading', { name: 'Solicitudes', exact: true }).waitFor();
  await pagina.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
  await entrar(nuevaClave);
  await pagina
    .getByRole('navigation', { name: 'Navegación del panel' })
    .getByRole('button', { name: 'Contenido', exact: true })
    .click();
  await pagina.getByLabel('Tipo de contenido').waitFor();
  const seccionesEntrada = pagina.getByRole('navigation', { name: 'Secciones de la entrada' });
  const seccion = (name) => seccionesEntrada.getByRole('button', { name, exact: true });
  reporte.flujo.push(
    'Volver al login desde el cambio inicial',
    'Recuperar el login al vencer la sesión',
    'Corregir contraseña actual errónea sin perder la sesión',
    'Cerrar sesión y acceder con la contraseña nueva',
  );
  await pagina.getByLabel('Nombre o título', { exact: true }).fill('Área de prueba');
  await seccion('Imágenes').click();
  await pagina.getByRole('heading', { name: 'Imágenes de la entrada' }).waitFor();
  await pagina.getByLabel('Imagen asociada').waitFor();
  await pagina.getByText('Esta entrada no tiene fotografía.', { exact: true }).waitFor();
  assert.equal(await pagina.getByLabel('Nombre o título', { exact: true }).count(), 0);
  await seccion('Ficha').click();
  assert.equal(
    await pagina.getByLabel('Nombre o título', { exact: true }).inputValue(),
    'Área de prueba',
  );
  pagina.once('dialog', (dialog) => dialog.accept());
  await pagina.locator('.cms-entrada').filter({ hasText: 'Área de Rastro' }).click();
  await seccion('Imágenes').click();
  const fotoActual = pagina
    .getByRole('figure')
    .filter({ hasText: 'Fotografía actual' })
    .getByRole('img');
  await fotoActual.evaluate((imagen) => imagen.decode());
  assert.match(await fotoActual.getAttribute('src'), /\/figma\/BioseguridadRastros31\.png$/);
  await pagina.getByLabel('Imagen asociada').selectOption('');
  await pagina.getByText('Sin fotografía seleccionada.').waitFor();
  await pagina.getByLabel('Imagen asociada').selectOption({ label: 'Fotografía actual' });
  await pagina.getByText('Selección sin guardar').waitFor({ state: 'hidden' });
  assert.equal(
    await pagina.getByLabel('Texto alternativo de esta imagen').inputValue(),
    'Imagen de referencia: Área de Rastro',
  );

  await pagina.getByText('Subir y recortar una imagen', { exact: true }).click();
  await pagina
    .locator('.cms-medios input[type="file"]')
    .setInputFiles(join(carpetaPortal, 'figma', 'Saladespiec2E495X4001.png'));
  await pagina.getByLabel('Texto alternativo', { exact: true }).fill('Fotografía de reemplazo');
  await pagina.getByRole('button', { name: 'Subir imagen', exact: true }).click();
  const reemplazo = pagina
    .getByRole('figure')
    .filter({ hasText: 'Selección sin guardar' })
    .getByRole('img', { name: 'Fotografía de reemplazo' });
  await reemplazo.evaluate((imagen) => imagen.decode());
  assert.match(await reemplazo.getAttribute('src'), /^blob:/);
  assert.equal(await fotoActual.isVisible(), true);
  await pagina.setViewportSize({ width: 390, height: 844 });
  await axe('Fotografías de Contenido en móvil');
  assert.ok(await pagina.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await pagina.setViewportSize({ width: 1440, height: 1000 });
  const rutaReemplazo = await pagina.getByLabel('Imagen asociada').inputValue();
  await pagina.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await pagina.getByRole('status').filter({ hasText: 'Borrador guardado' }).waitFor();
  await seccion('Ficha').click();
  await seccion('Imágenes').click();
  await fotoActual.evaluate((imagen) => imagen.decode());
  assert.equal(await fotoActual.getAttribute('alt'), 'Fotografía de reemplazo');
  assert.equal((await fetch(`${origen}${rutaReemplazo}`)).status, 404);
  reporte.flujo.push(
    'Mostrar la fotografía actual, comparar un reemplazo y ver el borrador privado',
  );

  await pagina.getByLabel('Tipo de contenido').selectOption('aviso');
  const titulo = `Aviso técnico ${randomUUID().slice(0, 8)}`;
  await pagina.getByLabel('Nombre o título', { exact: true }).fill(titulo);
  await pagina
    .getByLabel('Descripción', { exact: true })
    .fill('Contenido sintético para verificar el flujo de publicación.');
  await pagina.getByLabel('Fecha del aviso').fill('2026-10-27');
  await pagina.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await pagina.getByRole('status').filter({ hasText: 'Borrador guardado' }).waitFor();
  assert.ok(!(await (await fetch(`${origen}/`)).text()).includes(titulo));
  await pagina.getByLabel('Descripción').fill('Segunda versión del aviso de prueba.');
  await pagina.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await pagina.getByRole('status').filter({ hasText: 'Borrador guardado' }).waitFor();
  await pagina.getByRole('button', { name: 'Vista previa', exact: true }).click();
  await pagina
    .frameLocator('iframe')
    .getByRole('dialog', { name: 'Aviso del módulo' })
    .getByRole('heading', { name: titulo, exact: true })
    .waitFor();
  assert.equal(await pagina.getByLabel('Nombre o título').count(), 0);
  await pagina.getByRole('button', { name: 'Cerrar vista previa', exact: true }).click();
  const estadoFicha = pagina.locator('.cms-editor-estado');
  const botonEntrada = (name) => pagina.getByRole('button', { name, exact: true });
  const confirmarContenido = async (accion) => {
    await botonEntrada(accion).click();
    await pagina.getByRole('heading', { name: 'Confirmar publicación', exact: true }).waitFor();
    const confirmacion = botonEntrada('Confirmar publicación');
    assert.equal(await confirmacion.isDisabled(), true);
    await pagina
      .getByLabel('Revisé el texto, las imágenes y la información antes de publicar.')
      .check();
    await confirmacion.click();
  };
  await confirmarContenido('Publicar aviso');
  await pagina.getByRole('status').filter({ hasText: 'Aviso publicado' }).waitFor();
  assert.match(await estadoFicha.innerText(), /Publicado\s+Al día/);
  assert.equal(await botonEntrada('Publicar aviso').count(), 0);
  assert.equal(await botonEntrada('Publicar cambios').count(), 0);
  assert.equal(await botonEntrada('Guardar borrador').count(), 0);
  assert.ok((await (await fetch(`${origen}/`)).text()).includes(titulo));
  const visitanteAviso = await contexto.newPage();
  await visitanteAviso.setViewportSize({ width: 390, height: 844 });
  visitanteAviso.on('pageerror', (e) => reporte.errores.push(e.message));
  const emergente = visitanteAviso.getByRole('dialog', { name: 'Aviso del módulo' });
  await visitanteAviso.goto(origen);
  await emergente.getByRole('heading', { name: titulo, exact: true }).waitFor();
  assert.equal(
    await emergente
      .getByRole('button', { name: 'Cerrar avisos' })
      .evaluate((boton) => boton === document.activeElement),
    true,
  );
  await axe('Aviso emergente en móvil', visitanteAviso);
  await emergente.getByRole('button', { name: 'Cerrar avisos' }).click();
  await emergente.waitFor({ state: 'hidden' });
  await visitanteAviso.getByRole('heading', { name: titulo, exact: true }).waitFor();
  await visitanteAviso.reload();
  await emergente.waitFor();
  await emergente.getByRole('heading', { name: titulo, exact: true }).click();
  assert.equal(await emergente.isVisible(), true);
  await visitanteAviso.mouse.click(4, 4);
  await emergente.waitFor({ state: 'hidden' });
  await visitanteAviso.reload();
  await emergente.waitFor();
  await visitanteAviso.keyboard.press('Escape');
  await emergente.waitFor({ state: 'hidden' });
  const sinJs = await browser.newPage({ javaScriptEnabled: false });
  await sinJs.goto(origen);
  assert.equal(await sinJs.getByRole('heading', { name: titulo, exact: true }).count(), 1);
  await sinJs.locator('.area-galeria summary').first().click();
  assert.ok((await sinJs.locator('.area-galeria[open] figure').count()) > 0);
  await sinJs.close();
  const descripcion = pagina.getByRole('textbox', { name: 'Descripción', exact: true });
  await descripcion.fill('Tercera versión del aviso de prueba.');
  await botonEntrada('Publicar cambios').waitFor();
  await descripcion.fill('Segunda versión del aviso de prueba.');
  assert.equal(await botonEntrada('Publicar cambios').count(), 0);
  await descripcion.fill('Tercera versión del aviso de prueba.');
  await confirmarContenido('Publicar cambios');
  await pagina.getByRole('status').filter({ hasText: 'Cambios publicados' }).waitFor();
  assert.match(await (await fetch(`${origen}/`)).text(), /Tercera versión del aviso de prueba/);
  await pagina.getByLabel('Orden en la lista').fill('6');
  await botonEntrada('Guardar borrador').click();
  await pagina.getByRole('status').filter({ hasText: 'Borrador guardado' }).waitFor();
  assert.match(await estadoFicha.innerText(), /Cambios pendientes de publicación/);
  await confirmarContenido('Publicar cambios');
  await pagina.getByRole('status').filter({ hasText: 'Cambios publicados' }).waitFor();
  assert.match(await estadoFicha.innerText(), /Publicado\s+Al día/);

  await pagina.getByText('Acciones de la entrada', { exact: true }).click();
  const htmlPublicado = await (await fetch(`${origen}/`)).text();
  falloRegeneracion = true;
  pagina.once('dialog', (dialog) => dialog.accept());
  await botonEntrada('Archivar aviso').click();
  await pagina.getByText(/El cambio quedó guardado, pero el portal no se actualizó/).waitFor();
  assert.equal(await (await fetch(`${origen}/`)).text(), htmlPublicado);
  falloRegeneracion = false;
  await pagina.getByRole('button', { name: 'Regenerar portal', exact: true }).click();
  await pagina.getByRole('status').filter({ hasText: 'Portal regenerado' }).waitFor();
  assert.ok(!(await (await fetch(`${origen}/`)).text()).includes(titulo));
  assert.match(await estadoFicha.innerText(), /Archivado\s+Fuera del portal/);
  await visitanteAviso.reload();
  assert.equal(await emergente.count(), 0);
  assert.equal(await botonEntrada('Archivar aviso').count(), 0);
  assert.equal(await botonEntrada('Regenerar portal').count(), 0);
  await botonEntrada('Historial').click();
  assert.equal(await botonEntrada('Publicar cambios').count(), 0);
  const versionInicial = pagina.locator('.cms-editor-version').filter({
    has: pagina.getByText('Versión 1', { exact: true }),
  });
  await versionInicial.getByText('Versión 1', { exact: true }).click();
  await versionInicial.getByText('Archivada el').waitFor();
  await versionInicial
    .getByText('Contenido sintético para verificar el flujo de publicación.', { exact: true })
    .waitFor();
  await pagina.setViewportSize({ width: 390, height: 844 });
  await axe('Historial de Contenido en móvil');
  assert.ok(
    await pagina.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    'El historial de Contenido cabe en el ancho del móvil',
  );
  await pagina.screenshot({
    path: join(artefactos, 'historial-contenido-movil.png'),
    fullPage: true,
  });
  await pagina.setViewportSize({ width: 1440, height: 1000 });
  await botonEntrada('Restaurar versión 1 como borrador').click();
  await pagina.getByRole('status').filter({ hasText: 'Versión restaurada' }).waitFor();
  assert.equal(
    await pagina.getByLabel('Descripción').inputValue(),
    'Contenido sintético para verificar el flujo de publicación.',
  );
  assert.equal(await pagina.getByLabel('Orden en la lista').inputValue(), '0');
  await confirmarContenido('Volver a publicar aviso');
  await pagina.getByRole('status').filter({ hasText: 'Aviso publicado' }).waitFor();
  await visitanteAviso.reload();
  await emergente.waitFor();
  pagina.once('dialog', (dialog) => dialog.accept());
  await botonEntrada('Eliminar aviso').click();
  await pagina.getByRole('status').filter({ hasText: 'Aviso eliminado' }).waitFor();
  await visitanteAviso.reload();
  assert.equal(await emergente.count(), 0);
  assert.ok(!(await (await fetch(`${origen}/`)).text()).includes(titulo));
  await visitanteAviso.close();

  reporte.flujo.push(
    'Acceso y cambio inicial de contraseña',
    'Guardar borrador sin filtrarlo al visitante',
    'Vista previa privada',
    'Publicar y generar HTML legible sin JavaScript',
    'Contenido oculta la publicación cuando está al día y publica cambios en una sola operación',
    'Contenido identifica y restaura versiones de texto y orden como borrador',
    'Mostrar el aviso al abrir el portal, cerrarlo desde el fondo y volver a mostrarlo al recargar',
    'Archivar, volver a publicar y eliminar avisos desde el panel',
    'CP-31: mantener el HTML previo si falla el archivo y retirar el aviso al regenerar',
  );
  await pagina
    .getByRole('navigation', { name: 'Navegación del panel' })
    .getByRole('button', { name: 'Talleres', exact: true })
    .click();
  const taller = `Taller de prueba ${randomUUID().slice(0, 8)}`;
  await pagina.getByLabel('Nombre del taller', { exact: true }).fill(taller);
  await pagina
    .getByLabel('Descripción', { exact: true })
    .fill('Convocatoria sintética: no corresponde a un evento institucional.');
  await pagina.getByText('Datos adicionales', { exact: true }).click();
  await pagina.getByLabel('Estado del taller').selectOption('abierto');
  await pagina.getByLabel('Fecha de inicio del evento').fill('2026-11-01');
  await pagina.getByLabel('Fecha de conclusión del evento').fill('2026-11-02');
  await pagina.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await pagina.getByRole('status').filter({ hasText: 'Borrador guardado' }).waitFor();
  await pagina.getByRole('button', { name: 'Publicar taller', exact: true }).click();
  await pagina.getByLabel('Revisé los datos del taller antes de publicar.').check();
  await pagina.getByRole('button', { name: 'Confirmar publicación', exact: true }).click();
  await pagina.getByRole('status').filter({ hasText: 'Taller publicado' }).waitFor();
  const publico = await contexto.newPage();
  await publico.goto(`${origen}/#talleres`);
  await publico.getByRole('heading', { name: taller, exact: true }).waitFor();
  assert.equal(await publico.getByText('Convocatoria abierta', { exact: true }).count(), 1);
  await publico.close();
  await pagina.getByText('Acciones del taller', { exact: true }).click();
  await pagina.getByRole('button', { name: 'Despublicar', exact: true }).click();
  await pagina.getByRole('status').filter({ hasText: 'ya no aparece' }).waitFor();
  assert.ok(!(await (await fetch(`${origen}/`)).text()).includes(taller));
  reporte.flujo.push('Publicar un taller con estado y fechas; retirarlo del portal');
  await axe('Gestor escritorio');
  await pagina.screenshot({ path: join(artefactos, 'gestor-escritorio.png'), fullPage: true });
  await pagina.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await pagina.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
  );
  await axe('Gestor móvil');
  await pagina.screenshot({ path: join(artefactos, 'gestor-movil.png'), fullPage: true });
  await pagina.getByRole('button', { name: 'Abrir menú', exact: true }).click();
  await pagina.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
  await pagina.getByRole('button', { name: 'Olvidé mi contraseña', exact: true }).click();
  await pagina.getByLabel('Correo de tu cuenta', { exact: true }).fill('prueba@example.test');
  await pagina.getByRole('button', { name: 'Solicitar enlace', exact: true }).click();
  await pagina.getByRole('status').filter({ hasText: 'Si el correo corresponde' }).waitFor();
  await axe('Recuperación de acceso móvil');
  const archivosCorreo = await readdir(join(temporal, 'correos'));
  assert.equal(archivosCorreo.length, 1);
  const correo = JSON.parse(await readFile(join(temporal, 'correos', archivosCorreo[0]), 'utf8'));
  const enlace = correo.texto.match(/http:\/\/[^\s]+/)[0];
  const claveRestablecida = randomBytes(20).toString('hex');
  await pagina.goto(enlace);
  await pagina.getByRole('heading', { name: 'Define tu nueva contraseña' }).waitFor();
  assert.equal(new URL(pagina.url()).hash, '', 'El enlace secreto se retira del historial visible');
  await pagina.getByLabel('Nueva contraseña', { exact: true }).fill(claveRestablecida);
  await pagina.getByLabel('Confirma la nueva contraseña', { exact: true }).fill(claveRestablecida);
  await axe('Restablecer contraseña móvil');
  await pagina.getByRole('button', { name: 'Guardar nueva contraseña', exact: true }).click();
  await pagina.getByRole('status').filter({ hasText: 'Contraseña actualizada' }).waitFor();
  await entrar(claveRestablecida);
  await pagina.getByRole('button', { name: 'Abrir menú', exact: true }).click();
  await pagina
    .getByRole('navigation', { name: 'Navegación del panel' })
    .getByRole('button', { name: 'Contenido', exact: true })
    .click();
  await pagina.getByLabel('Tipo de contenido').waitFor();
  reporte.flujo.push(
    'Recuperación mediante buzón local, enlace de un solo uso y acceso con contraseña restablecida',
  );
  await pagina.goto(origen);
  await axe('Portal móvil');
  assert.equal(
    await pagina.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
  );
  await pagina.screenshot({ path: join(artefactos, 'portal-movil.png'), fullPage: true });
  assert.deepEqual(reporte.errores, [], 'Errores JavaScript');
  if (process.env.OMITIR_LIGHTHOUSE !== '1') {
    chrome = await launch({
      chromePath: chromium.executablePath(),
      chromeFlags: ['--headless', '--no-sandbox', '--disable-dev-shm-usage'],
    });
    const resultado = await lighthouse(origen, {
      port: chrome.port,
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance', 'accessibility'],
      throttlingMethod: 'devtools',
    });
    await writeFile(join(artefactos, 'lighthouse.json'), JSON.stringify(resultado.lhr, null, 2));
    const lcp = resultado.lhr.audits['largest-contentful-paint'].numericValue;
    reporte.lighthouse = {
      lcp,
      performance: resultado.lhr.categories.performance.score,
      accesibilidad: resultado.lhr.categories.accessibility.score,
    };
    assert.ok(
      lcp < 2500,
      `LCP ${Math.round(lcp)} ms; la especificación exige menos de 2500 ms en móvil/4G simulada.`,
    );
  }
  await writeFile(join(artefactos, 'resultado.json'), JSON.stringify(reporte, null, 2));
  console.log(JSON.stringify(reporte));
} finally {
  await browser?.close();
  await chrome?.kill();
  await new Promise((ok) => servidor.close(ok));
  if (temporal.startsWith(join(artefactos, 'ejecucion-')))
    await rm(temporal, { recursive: true, force: true });
}
