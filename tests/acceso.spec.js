import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { test } from './panel.local.js';

async function comprobarPantalla(page, nombre) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, (imagen) => imagen.decode()));
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    nombre,
  ).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: test.info().outputPath(nombre + '.png'),
    animations: 'disabled',
    fullPage: true,
  });
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const errores = violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  expect(
    errores.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    nombre,
  ).toEqual([]);
}

test('Acceso por teclado, credenciales incorrectas y regreso de recuperación', async ({
  page,
  panel,
}) => {
  const boton = (name) => page.getByRole('button', { name, exact: true });
  const acceso = page.getByRole('heading', { name: 'Acceso al panel', level: 1 });
  const correo = page.getByLabel('Correo', { exact: true });
  const clave = page.getByLabel('Contraseña', { exact: true });
  await expect(acceso).toBeVisible();
  await expect(page.getByRole('link', { name: /portal público/i })).toHaveAttribute('href', '/');
  await expect(correo).toHaveAttribute('autocomplete', 'username');
  await expect(clave).toHaveAttribute('autocomplete', 'current-password');
  await expect(clave).toHaveAttribute('type', 'password');
  await comprobarPantalla(page, 'login');

  await correo.fill('admin@example.test');
  await clave.fill('Entrada incorrecta');
  await boton('Mostrar contraseña').press('Enter');
  await expect(clave).toHaveAttribute('type', 'text');
  await expect(clave).toHaveValue('Entrada incorrecta');
  await boton('Ocultar contraseña').press('Space');
  await expect(clave).toHaveAttribute('type', 'password');
  await clave.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Correo o contraseña incorrectos.');
  await expect(correo).toHaveValue('admin@example.test');
  await expect(boton('Iniciar sesión')).toBeEnabled();
  await comprobarPantalla(page, 'login-error');

  await boton('Olvidé mi contraseña').click();
  await expect(page.getByRole('heading', { name: 'Recupera tu acceso' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Correo de tu cuenta')).toBeVisible();
  await expect(boton('Solicitar enlace')).toBeVisible();
  await comprobarPantalla(page, 'recuperar');
  await boton('Volver al inicio de sesión').click();
  await expect(acceso).toBeVisible();
  await expect(clave).toHaveValue('');
  await expect(clave).toHaveAttribute('type', 'password');
  await panel();
  await expect(page.getByRole('heading', { name: 'Inicio', level: 1 })).toBeVisible();
});
