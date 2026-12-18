import { expect } from '@playwright/test';
import { hoyOperativo } from '@simce/dominio';
import { test } from './panel.local.js';

const boton = (zona, name) => zona.getByRole('button', { name, exact: true });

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

async function capturar(page, archivo) {
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: test.info().outputPath(archivo),
    animations: 'disabled',
    fullPage: true,
  });
}

test('Catálogo permite editar y registrar una vigencia en la misma ficha y actualiza la báscula', async ({
  page,
  panel,
}) => {
  await panel();
  if (page.viewportSize().width < 1000) await boton(page, 'Abrir menú').click();
  await boton(page.getByRole('navigation', { name: 'Navegación del panel' }), 'Operación').click();
  await herramienta(page, 'Catálogo');
  const catalogo = page.getByRole('region', { name: 'Catálogo operativo', exact: true });
  await catalogo.getByRole('searchbox').fill('de prueba');
  const detalle = catalogo.getByRole('region', { name: 'Detalle y acciones' });
  const ficha = detalle.getByRole('region', { name: 'Editar producto' });
  const vigencia = detalle.getByRole('region', { name: 'Registrar vigencia de precio' });
  const historial = detalle.getByRole('region', { name: 'Historial de precios' });
  await expect(ficha.getByLabel('Nombre del producto')).toBeVisible();
  await expect(vigencia.getByLabel('Vigente desde')).toBeVisible();
  await expect(historial.getByText('$185.00 MXN/kg')).toBeVisible();
  await capturar(page, 'catalogo.png');

  const precio = vigencia.getByLabel('Precio por kilogramo (MXN)');
  await precio.fill('193.50');
  const nombre = 'Hamburguesa de conejo';
  await ficha.getByLabel('Nombre del producto').fill(nombre);
  await boton(ficha, 'Guardar producto').click();
  await expect(detalle.getByRole('heading', { name: nombre })).toBeVisible();
  await expect(detalle.getByText('PLU 010101', { exact: true })).toBeVisible();
  await expect(precio).toHaveValue('193.50');

  const desde = vigencia.getByLabel('Vigente desde');
  const guardar = boton(vigencia, 'Guardar precio');
  await desde.fill('2025-01-01');
  await expect(vigencia.getByRole('alert')).toContainText('Ya hay un precio');
  await expect(guardar).toBeDisabled();
  const hoy = hoyOperativo();
  await desde.fill(hoy);
  await guardar.click();
  const precios = historial.getByRole('listitem');
  await expect(precios).toHaveCount(2);
  await expect(precios.first()).toContainText('$193.50 MXN/kg');
  await expect(precios.first()).toContainText(hoy);
  await expect(precios.first()).toContainText('Vigente');

  await herramienta(page, 'PLU y báscula');
  const bascula = page.getByRole('region', { name: 'Detalle y acciones de báscula' });
  await expect(bascula.getByRole('heading', { name: nombre })).toBeVisible();
  await expect(bascula.getByText('$193.50 MXN/kg · Por confirmar')).toBeVisible();
  await expect(boton(bascula, 'Confirmar precio en báscula')).toBeVisible();
  await expect(boton(bascula, 'Guardar precio')).toBeVisible();
  await expect(boton(bascula, 'Guardar nuevo PLU')).toBeVisible();
  await expect(boton(bascula, 'Comprobar PLU')).toBeVisible();
  await capturar(page, 'bascula.png');
});
