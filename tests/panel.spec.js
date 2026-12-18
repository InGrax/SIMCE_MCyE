import { expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test } from './panel.local.js';

const secciones = [
  'Inicio',
  'Solicitudes',
  'Participantes',
  'Talleres',
  'Contenido',
  'Operación',
  'Bitácora',
  'Usuarios',
];
const boton = (p, name) => p.getByRole('button', { name, exact: true });
const navegacion = (page) => page.getByRole('navigation', { name: 'Navegación del panel' });

async function abrirMenu(page) {
  if (page.viewportSize().width < 1000) await boton(page, 'Abrir menú').click();
  return navegacion(page);
}

async function comprobarVista(page, nombre) {
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    nombre,
  ).toBeLessThanOrEqual(1);
  await page.screenshot({ path: test.info().outputPath(nombre + '.png'), animations: 'disabled' });
}

async function verificarAccesibilidad(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const errores = violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  expect(errores.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
}

async function conPeticionPendiente(page, ruta, control, comprobar) {
  const pausa = Promise.withResolvers();
  await page.route(
    ruta,
    async (peticion) => {
      await pausa.promise;
      await peticion.continue();
    },
    { times: 1 },
  );
  try {
    const [peticion] = await Promise.all([page.waitForRequest(ruta), control.click()]);
    await comprobar();
    return peticion;
  } finally {
    pausa.resolve();
  }
}

test('Inicio muestra el resumen, permite explorar los meses y abre las acciones correctas', async ({
  page,
  panel,
}) => {
  await panel();
  const inicio = page.getByRole('heading', { name: 'Inicio', level: 1 });
  await expect(inicio).toBeVisible();
  const indicadores = page.getByRole('group', { name: 'Indicadores del departamento' });
  await expect(indicadores.getByRole('button', { name: /^Por atender/ })).toContainText('5');
  await expect(indicadores).toContainText('2 talleres publicados');
  await expect(indicadores).toContainText('1 producto activo');
  const atencion = page.getByRole('region', { name: 'Estado de solicitudes' });
  await expect(atencion).toContainText('7En total');
  const grafica = page.getByRole('group', { name: 'Solicitudes recibidas por mes' });
  await expect(grafica.getByRole('button')).toHaveCount(6);
  await comprobarVista(page, 'inicio');
  await page.screenshot({ path: test.info().outputPath('inicio-completo.png'), fullPage: true });
  await verificarAccesibilidad(page);
  await grafica.getByRole('button').first().click();
  await expect(grafica.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
  await boton(page.getByRole('group', { name: 'Datos de la gráfica' }), 'Operación').click();
  await expect(page.getByRole('group', { name: 'Kilogramos por mes' })).toBeVisible();
  const ruta = '**/api/v1/cms/resumen';
  const actualizar = boton(page, 'Actualizar');
  await conPeticionPendiente(page, ruta, actualizar, async () => {
    await expect(indicadores).toBeVisible();
    await expect(boton(page, 'Nueva remisión')).toBeEnabled();
    await expect(page.locator('nav button:disabled')).toHaveCount(0);
  });
  await expect(actualizar).toBeEnabled();
  await page.route(ruta, (peticion) => peticion.abort(), { times: 1 });
  await actualizar.click();
  await expect(page.getByRole('alert')).toContainText('Se conserva el último resumen');
  await expect(indicadores).toBeVisible();
  await actualizar.click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  for (const [nombre, persona] of [
    ['Servicio social', /Valeria Gómez/],
    ['Consultas de talleres', /Ana López/],
  ]) {
    await atencion.getByRole('button', { name: new RegExp('^' + nombre) }).click();
    await expect(page.getByRole('combobox', { name: 'Estado', exact: true })).toHaveValue(
      'pendiente',
    );
    await expect(page.getByRole('button', { name: persona })).toBeVisible();
    await boton(await abrirMenu(page), 'Inicio').click();
  }
  for (const [nombre, titulo] of [
    ['Nueva remisión', 'Nueva remisión'],
    ['Registrar lote', 'Registrar lote de producción'],
    ['Catálogo', 'Editar producto'],
    ['PLU y báscula', 'Cambiar PLU'],
    ['Ver reportes', 'Reportes operativos'],
  ]) {
    await boton(page.getByRole('main'), nombre).click();
    await expect(page.getByRole('heading', { name: titulo, exact: true })).toBeVisible();
    await boton(await abrirMenu(page), 'Inicio').click();
  }
});

test('Las consultas no bloquean el menú ni muestran listas vacías mientras llegan los datos', async ({
  page,
  panel,
}) => {
  await panel();
  await boton(await abrirMenu(page), 'Solicitudes').click();
  await expect(page.getByRole('button', { name: /Ana López/ })).toBeVisible();
  const menu = page.locator('nav[aria-label="Navegación del panel"]');
  const contenido = page.getByRole('main');
  const ancho = (await contenido.boundingBox()).width;
  const cargando = contenido.locator('[aria-busy="true"]');
  async function duranteConsulta(ruta, control, comprobar) {
    await conPeticionPendiente(page, ruta, control, async () => {
      await expect(cargando).toHaveCount(1);
      await expect(menu.locator('button:disabled')).toHaveCount(0);
      expect((await contenido.boundingBox()).width).toBe(ancho);
      await comprobar();
    });
    await expect(cargando).toHaveCount(0);
    expect((await contenido.boundingBox()).width).toBe(ancho);
  }

  for (const [nombre, persona] of [
    [/^Servicio social/, /Valeria Gómez/],
    [/^Consultas de talleres/, /Ana López/],
  ]) {
    await duranteConsulta(
      '**/api/v1/cms/solicitudes',
      page.getByRole('button', { name: nombre }),
      async () => {
        await expect(page.getByRole('button', { name: persona })).toBeEnabled();
        await expect(page.getByRole('searchbox')).toBeEnabled();
      },
    );
  }
  await duranteConsulta(
    '**/api/v1/cms/auditoria?*',
    boton(await abrirMenu(page), 'Bitácora'),
    async () => {
      await expect(page.getByText('No hay movimientos para estos filtros.')).toHaveCount(0);
      await expect(boton(page, 'Filtrar bitácora')).toBeEnabled();
    },
  );
  await expect(page.getByRole('status')).toContainText(/Página 1 · [1-9]/);
  await duranteConsulta(
    '**/api/v1/usuarios',
    boton(await abrirMenu(page), 'Usuarios'),
    async () => {
      await expect(page.getByText('0 cuentas')).toHaveCount(0);
      await expect(boton(page, 'Nueva cuenta')).toBeEnabled();
    },
  );
  await expect(page.getByText('4 cuentas')).toBeVisible();
  await page.getByRole('button', { name: /editor@example.test · Editor/ }).click();
  await duranteConsulta(
    '**/api/v1/usuarios/*/sesiones',
    boton(page, 'Consultar sesiones'),
    async () => {
      await expect(boton(page, 'Actualizar cuentas')).toBeEnabled();
    },
  );
  await expect(page.getByText('Sesiones activas: 0')).toBeVisible();
});

test('Una respuesta atrasada no sustituye los resultados del último filtro', async ({
  page,
  panel,
}) => {
  await panel();
  const ruta = '**/api/v1/cms/auditoria?*';
  const menu = await abrirMenu(page);
  const vacio = page.getByText('No hay movimientos para estos filtros.');
  const inicial = await conPeticionPendiente(page, ruta, boton(menu, 'Bitácora'), async () => {
    await page.getByLabel('Entidad', { exact: true }).fill('sin-coincidencias');
    await boton(page, 'Filtrar bitácora').click();
    await expect(vacio).toBeVisible();
  });
  await (await inicial.response()).finished();
  await page.evaluate(
    () => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))),
  );
  await expect(vacio).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Página 1 · 0 eventos');

  await page.route(ruta, (peticion) => peticion.abort(), { times: 1 });
  await boton(page, 'Actualizar bitácora').click();
  await expect(page.getByRole('alert')).toContainText('No pudimos conectar');
  await expect(vacio).toBeVisible();
  await boton(page, 'Actualizar bitácora').click();
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(vacio).toBeVisible();
});

test('Bandeja, búsqueda, filtros y decisión con nota', async ({ page, panel }) => {
  await panel();
  await boton(await abrirMenu(page), 'Solicitudes').click();
  const fila = page.getByRole('button', { name: /Ana López/ });
  await expect(fila).toBeInViewport({ ratio: 1 });
  await comprobarVista(page, 'solicitudes');
  await verificarAccesibilidad(page);
  const ultimaFila = page.getByRole('button', { name: /Jorge Martínez/ });
  await ultimaFila.scrollIntoViewIfNeeded();
  await expect(ultimaFila).toBeInViewport({ ratio: 1 });
  await boton(page, '4 pendientes').click();
  await expect(page.getByRole('combobox', { name: 'Estado' })).toHaveValue('pendiente');
  await expect(page.getByText('4 registros', { exact: true })).toBeVisible();
  await boton(page, 'Limpiar filtros').click();
  const buscar = page.getByRole('searchbox', { name: 'Buscar por nombre, correo o folio' });
  await buscar.fill('sin coincidencia');
  await expect(page.getByText('Sin resultados', { exact: true })).toBeVisible();
  await boton(page, 'Limpiar filtros').click();
  await expect(buscar).toHaveValue('');
  await page.getByRole('combobox', { name: 'Estado', exact: true }).selectOption('aceptada');
  await expect(page.getByText('2 registros', { exact: true })).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Taller' })
    .selectOption({ label: 'Buenas prácticas de higiene' });
  await expect(page.getByText('Sin resultados', { exact: true })).toBeVisible();
  await boton(page, 'Limpiar filtros').click();
  await buscar.fill('00000006');
  await expect(page.getByText('1 registro', { exact: true })).toBeVisible();
  await fila.click();
  const detalle = page.getByRole('region', { name: 'Detalle del registro' });
  await expect(detalle.getByRole('heading', { name: 'Ana López' })).toBeVisible();
  await comprobarVista(page, 'detalle');
  await detalle.getByText('Añadir una nota (opcional)').click();
  await detalle.getByLabel('Nota para el solicitante').fill('Puedes traer una libreta.');
  await conPeticionPendiente(
    page,
    '**/api/v1/consultas-talleres/*/respuestas',
    boton(detalle, 'Aceptar'),
    async () => {
      await expect(boton(detalle, 'Aceptar')).toBeDisabled();
      await expect(boton(detalle, 'Rechazar')).toBeDisabled();
    },
  );
  await expect(detalle.getByRole('status')).toContainText('aceptada');
  await expect(detalle.getByText(/Puedes traer una libreta/)).toBeVisible();
  await expect(boton(detalle, 'Aceptar')).toBeDisabled();
  if (page.viewportSize().width <= 760) {
    await boton(detalle, 'Volver a la lista').click();
    await expect(fila).toBeFocused();
  }
  await expect(buscar).toHaveValue('00000006');
  await page.getByRole('button', { name: /^Servicio social/ }).click();
  await expect(buscar).toHaveValue('');
  await expect(page.getByRole('button', { name: /Valeria Gómez/ })).toBeVisible();
});

test('Navegación de administración, teclado y cierre de sesión', async ({ page, panel }) => {
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await expect(boton(page, 'Iniciar sesión')).toBeVisible();
  await comprobarVista(page, 'acceso');
  await panel();
  const menu = await abrirMenu(page);
  await expect(menu.getByRole('button')).toHaveText(secciones);
  await expect(page.getByRole('link', { name: 'Ver portal público' })).toHaveAttribute('href', '/');
  if (page.viewportSize().width < 1000) {
    await comprobarVista(page, 'menu');
    await verificarAccesibilidad(page);
    await page.keyboard.press('Escape');
    await expect(boton(page, 'Abrir menú')).toBeFocused();
  }
  const contenido = [
    page.getByRole('button', { name: /Ana López/ }),
    page.getByText('Todavía no hay inscripciones'),
    page.getByLabel('Nombre del taller', { exact: true }),
    page.getByRole('button', { name: /Área de Rastro/ }),
    boton(page, 'Nueva remisión'),
    boton(page, 'Filtrar bitácora'),
    page.getByRole('button', { name: /admin@example.test · Administrador/ }),
  ];
  for (const [i, nombre] of secciones.slice(1).entries()) {
    await boton(await abrirMenu(page), nombre).click();
    await expect(page.getByRole('heading', { name: nombre, level: 1 })).toBeVisible();
    await expect(contenido[i]).toBeVisible();
    await comprobarVista(page, nombre);
  }
  await page.getByRole('button', { name: /editor@example.test · Editor/ }).click();
  const editor = page.getByRole('heading', { name: 'Editar cuenta' });
  await expect(editor).toBeVisible();
  if (page.viewportSize().width <= 800) await expect(editor).toBeFocused();
  await abrirMenu(page);
  await boton(page, 'Cerrar sesión').click();
  await expect(boton(page, 'Iniciar sesión')).toBeVisible();
  expect(errores).toEqual([]);
});

test('Accesos por rol', async ({ page, panel }) => {
  for (const [rol, permitidas] of [
    ['editor', ['Talleres', 'Contenido']],
    ['responsable', secciones.slice(0, -1)],
    ['operador', ['Operación']],
  ]) {
    await panel(rol);
    const menu = await abrirMenu(page);
    await expect(menu.getByRole('button')).toHaveText(permitidas);
    await boton(page, 'Cerrar sesión').click();
    await expect(boton(page, 'Iniciar sesión')).toBeVisible();
  }
});
