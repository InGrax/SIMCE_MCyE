import { expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test } from './panel.local.js';

const secciones = [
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

test('Bandeja, búsqueda, filtros y decisión con nota', async ({ page, panel }) => {
  await panel();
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
  await boton(detalle, 'Aceptar').click();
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
