import { expect } from '@playwright/test';
import { Buffer } from 'node:buffer';
import { test } from './panel.local.js';

const boton = (p, name) => p.getByRole('button', { name, exact: true });

async function seccion(page, nombre) {
  if (page.viewportSize().width < 1000) await boton(page, 'Abrir menú').click();
  const menu = page.getByRole('navigation', { name: 'Navegación del panel' });
  await boton(menu, nombre).click();
}

async function herramienta(page, nombre) {
  if (page.viewportSize().width <= 760) {
    await page.getByRole('combobox', { name: 'Herramienta' }).selectOption({ label: nombre });
  } else {
    await boton(
      page.getByRole('navigation', { name: 'Herramientas de operación' }),
      nombre,
    ).click();
  }
}

// Retiene la respuesta hasta poder observar el estado intermedio, incluso con la API local.
async function consultar(page, nombre, ruta, control) {
  await test.step(nombre, async () => {
    const pausa = Promise.withResolvers();
    const contenido = page.getByRole('main');
    const ancho = (await contenido.boundingBox()).width;
    await page.route(
      ruta,
      async (peticion) => {
        await pausa.promise;
        await peticion.fallback();
      },
      { times: 1 },
    );
    let peticion;
    try {
      [peticion] = await Promise.all([page.waitForRequest(ruta), boton(page, nombre).click()]);
      await expect(contenido.locator('[aria-busy="true"]').first()).toBeVisible();
      const bloqueados = await page
        .locator(
          'nav button:is(:disabled, [aria-disabled="true"]), .operacion-selector select:disabled',
        )
        .allTextContents();
      expect.soft(bloqueados, nombre).toEqual([]);
      if (control) expect.soft(await control.isEnabled(), nombre).toBe(true);
      expect((await contenido.boundingBox()).width).toBe(ancho);
    } finally {
      pausa.resolve();
    }
    const respuesta = await peticion.response();
    expect(respuesta.ok()).toBe(true);
    await respuesta.finished();
    await expect(contenido.locator('[aria-busy="true"]')).toHaveCount(0);
    expect((await contenido.boundingBox()).width).toBe(ancho);
  });
}

test('Participantes, Talleres y Contenido conservan la navegación al consultar', async ({
  page,
  panel,
}) => {
  await panel();
  await seccion(page, 'Participantes');
  await expect(page.getByText('Todavía no hay inscripciones')).toBeVisible();
  await consultar(page, 'Actualizar', '**/api/v1/cms/solicitudes', page.getByRole('searchbox'));
  await seccion(page, 'Talleres');
  await page.getByRole('button', { name: /Buenas prácticas de higiene/ }).click();
  await page.getByText('Gestionar taller', { exact: true }).click();
  await consultar(
    page,
    'CSV · hoja de cálculo',
    '**/api/v1/talleres/*/inscripciones?formato=csv',
    boton(page, 'Ver participantes'),
  );
  const ruta = '**/api/v1/cms/vista-previa';
  await page.route(ruta, (r) =>
    r.fulfill({ contentType: 'text/html', body: '<h1>Vista previa</h1>' }),
  );
  for (const [seccionEditor, nombre, crear] of [
    ['Talleres', /Elaboración de embutidos/, 'Crear taller'],
    ['Contenido', /Área de Rastro/, 'Crear entrada'],
  ]) {
    await seccion(page, seccionEditor);
    await page.getByRole('button', { name: nombre }).click();
    await consultar(page, 'Vista previa', ruta, boton(page, crear));
    await boton(page, 'Cerrar vista previa').click();
  }
});

test('Las consultas y descargas mantienen activas las herramientas de operación', async ({
  page,
  panel,
}) => {
  await panel();
  await seccion(page, 'Operación');
  await expect(boton(page, 'Nueva remisión')).toBeVisible();
  await herramienta(page, 'Inventario');
  await expect(boton(page, 'Registrar movimiento')).toBeVisible();
  await herramienta(page, 'Catálogo');
  await expect(boton(page, 'Dar de alta un producto')).toBeVisible();
  await consultar(
    page,
    'Actualizar catálogo',
    '**/api/v1/productos',
    boton(page, 'Dar de alta un producto'),
  );
  await consultar(
    page,
    'Descargar lista para programar la báscula',
    '**/api/v1/productos/exportar-bascula',
    boton(page, 'Actualizar catálogo'),
  );
  await herramienta(page, 'PLU y báscula');
  await page.getByRole('button', { name: /Hamburguesa de prueba/ }).click();
  const confirmar = boton(page, 'Confirmar precio en báscula');
  await expect(confirmar).toBeVisible();
  await consultar(
    page,
    'Descargar lista registrada',
    '**/api/v1/productos/exportar-bascula',
    confirmar,
  );
  await herramienta(page, 'Reportes');
  await consultar(
    page,
    'Consultar reporte',
    '**/api/v1/reportes/produccion?*',
    page.getByLabel('Tipo de reporte'),
  );
  await consultar(
    page,
    'Descargar reporte CSV',
    '**/api/v1/reportes/produccion?*',
    boton(page, 'Descargar reporte PDF'),
  );
  await herramienta(page, 'Por revisar');
  await expect(page.getByText('Sin conflictos registrados.')).toBeVisible();
  await consultar(page, 'Actualizar revisión', '**/api/v1/operacion/conflictos');
  await herramienta(page, 'Respaldo');
  // Una lectura local puede deshabilitar y reactivar toda la barra antes del siguiente cuadro.
  const bloqueo = await page.locator('.operacion-herramientas').evaluateHandle((barra) => {
    let cambios = 0;
    const observador = new MutationObserver((registros) => (cambios += registros.length));
    observador.observe(barra, { subtree: true, attributeFilter: ['disabled', 'aria-disabled'] });
    return () => {
      observador.disconnect();
      return cambios;
    };
  });
  await boton(page, 'Exportar respaldo local').click();
  await expect(page.getByText(/Esta cuenta no tiene operaciones pendientes/)).toBeVisible();
  await page.getByLabel('Seleccionar respaldo local').setInputFiles({
    name: 'incompatible.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await expect(page.getByText('La versión del respaldo no es compatible.')).toBeVisible();
  expect(await bloqueo.evaluate((leer) => leer())).toBe(0);
});

test('Una sincronización atrasada no bloquea ni revierte la confirmación del precio en báscula', async ({
  page,
  panel,
}) => {
  await panel();
  await seccion(page, 'Operación');
  await expect(boton(page, 'Nueva remisión')).toBeVisible();
  await herramienta(page, 'PLU y báscula');
  const confirmar = boton(page, 'Confirmar precio en báscula');
  await expect(confirmar).toBeVisible();
  await page.getByText('Sincronización', { exact: true }).click();
  // Guarda una réplica anterior a la escritura y entrégala después de confirmar.
  const lectura = Promise.withResolvers();
  await page.route('**/api/v1/sync/pull?*', (ruta) => lectura.resolve(ruta), { times: 1 });
  await boton(page, 'Sincronizar').click();
  const ruta = await lectura.promise;
  const respuesta = await ruta.fetch();
  try {
    expect(await confirmar.isEnabled()).toBe(true);
    const [guardado] = await Promise.all([
      page.waitForResponse('**/api/v1/productos/*/bascula'),
      confirmar.click(),
    ]);
    expect(guardado.ok()).toBe(true);
  } finally {
    await ruta.fulfill({ response: respuesta });
  }
  await expect(page.getByRole('button', { name: /Hamburguesa de prueba/ })).toContainText(
    'Confirmado',
  );
  await expect(confirmar).toHaveCount(0);
});
