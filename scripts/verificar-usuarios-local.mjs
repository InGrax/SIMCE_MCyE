import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, dirname } from 'node:path';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { crearAplicacion } from '../packages/api/src/app.js';
import { AlmacenCmsArchivo } from '../packages/api/src/cms/almacen.js';
import { crearAutenticacion, hashClave } from '../packages/api/src/cms/autenticacion.js';
import { crearRutasCms } from '../packages/api/src/cms/rutas.js';

const raiz = resolve(import.meta.dirname, '..');
const temporal = await mkdtemp(join(tmpdir(), 'simce-panel-usuarios-'));
const evidencia = join(raiz, 'artifacts/fase-4');
await mkdir(evidencia, { recursive: true });
const almacen = new AlmacenCmsArchivo(join(temporal, 'estado.json'));
const clave = randomBytes(20).toString('base64url');
const hash = await hashClave(clave);
await almacen.cambiar((s) => {
  for (const rol of ['admin', 'responsable'])
    s.usuarios.push({
      id: randomUUID(),
      correo: `${rol}@example.test`,
      rol,
      hash,
      activo: true,
      debeCambiar: false,
    });
});
const origenes = [];
const auth = await crearAutenticacion({
  almacen,
  secreto: randomBytes(32).toString('hex'),
  origenes,
});
const rutas = crearRutasCms({ almacen, auth });
const servidor = crearAplicacion({
  cms: {
    auth,
    rutas,
    carpetaPanel: join(raiz, 'packages/panel/dist'),
    carpetaPortal: join(raiz, 'packages/portal/dist'),
  },
}).listen(0, '127.0.0.1');
await new Promise((ok, no) => {
  servidor.once('listening', ok);
  servidor.once('error', no);
});
const origen = `http://127.0.0.1:${servidor.address().port}`;
origenes.push(origen);
const reporte = { fecha: new Date().toISOString(), recorridos: [], accesibilidad: [], errores: [] };
let browser;
async function acceder(pagina, correo, password = clave) {
  await pagina.goto(`${origen}/panel/`);
  await pagina.getByLabel('Correo', { exact: true }).fill(correo);
  await pagina.getByLabel('Contraseña', { exact: true }).fill(password);
  await pagina.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
}
async function axe(pagina, nombre) {
  const r = await new AxeBuilder({ page: pagina })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const problemas = r.violations
    .filter((v) => ['serious', 'critical'].includes(v.impact))
    .map((v) => ({ id: v.id, nodos: v.nodes.map((n) => n.target) }));
  reporte.accesibilidad.push({ nombre, problemas });
  assert.deepEqual(problemas, [], nombre);
}
try {
  browser = await chromium.launch({ headless: true });
  const contexto = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const pagina = await contexto.newPage();
  pagina.on('pageerror', (e) => reporte.errores.push(e.message));
  await acceder(pagina, 'admin@example.test');
  const nav = pagina.getByRole('navigation', { name: 'Navegación del panel' });
  await nav.getByRole('button', { name: 'Usuarios', exact: true }).click();
  await pagina.getByLabel('Correo de la cuenta').fill('operador-nuevo@example.test');
  await pagina.getByLabel('Rol de la cuenta').selectOption('operador');
  await pagina.getByLabel('Contraseña inicial').fill(clave);
  await pagina.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  await pagina.getByRole('status').filter({ hasText: 'Cuenta creada' }).waitFor();
  reporte.recorridos.push('Alta de usuario con contraseña inicial y cambio obligatorio');
  const otra = await browser.newContext();
  const operadora = await otra.newPage();
  await acceder(operadora, 'operador-nuevo@example.test');
  await operadora.getByRole('heading', { name: /Cambia tu contraseña/ }).waitFor();
  const id = (await almacen.leer()).usuarios.find(
    (u) => u.correo === 'operador-nuevo@example.test',
  ).id;
  await pagina.getByRole('button', { name: /operador-nuevo@example.test · Operador/ }).click();
  await pagina.getByRole('button', { name: 'Consultar sesiones' }).click();
  await pagina.getByRole('status').filter({ hasText: 'Sesiones activas: 1' }).waitFor();
  await pagina.getByLabel('Motivo de revocación').fill('Prueba local de pérdida de dispositivo');
  await pagina.getByRole('button', { name: 'Revocar todas las sesiones' }).click();
  await pagina.getByRole('status').filter({ hasText: 'Sesiones revocadas' }).waitFor();
  await operadora.reload();
  await operadora.getByRole('button', { name: 'Iniciar sesión', exact: true }).waitFor();
  reporte.recorridos.push('Consulta y revocación de sesiones; otro navegador pierde acceso');
  await pagina.getByLabel('Rol de la cuenta').selectOption('editor');
  await pagina.getByLabel('Cuenta activa', { exact: true }).uncheck();
  await pagina.getByRole('button', { name: 'Guardar cuenta' }).click();
  await pagina
    .getByRole('button', { name: /operador-nuevo@example.test · Editor · Inactiva/ })
    .waitFor();
  assert.equal((await almacen.leer()).usuarios.find((u) => u.id === id).activo, false);
  reporte.recorridos.push('Cambio de rol y desactivación persistidos desde el panel');
  await axe(pagina, 'Usuarios escritorio');
  await pagina.screenshot({ path: join(evidencia, 'usuarios-escritorio.png'), fullPage: true });
  await pagina.setViewportSize({ width: 390, height: 844 });
  await axe(pagina, 'Usuarios móvil');
  assert.ok(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await pagina.screenshot({ path: join(evidencia, 'usuarios-movil.png'), fullPage: true });
  await pagina.getByRole('button', { name: 'Abrir menú', exact: true }).click();
  await nav.getByRole('button', { name: 'Bitácora', exact: true }).click();
  await pagina.getByLabel('Entidad', { exact: true }).fill('usuarios');
  await pagina.getByLabel('ID del recurso', { exact: true }).fill(id);
  await pagina.getByRole('button', { name: 'Filtrar bitácora' }).click();
  await pagina.getByRole('status').filter({ hasText: '3 eventos' }).waitFor();
  await pagina.getByText('Ver cambio registrado', { exact: true }).first().click();
  assert.ok((await pagina.locator('pre').first().textContent()).includes('"activo": false'));
  await axe(pagina, 'Bitácora móvil filtrada');
  assert.ok(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  reporte.recorridos.push('Filtros de auditoría y valores anteriores/posteriores en móvil');
  const ctxResponsable = await browser.newContext();
  const responsable = await ctxResponsable.newPage();
  await acceder(responsable, 'responsable@example.test');
  const menuResponsable = responsable.getByRole('navigation', { name: 'Navegación del panel' });
  await menuResponsable.waitFor();
  assert.equal(
    await menuResponsable.getByRole('button', { name: 'Usuarios', exact: true }).count(),
    0,
  );
  await menuResponsable.getByRole('button', { name: 'Bitácora', exact: true }).click();
  await responsable.getByRole('heading', { name: 'Actividad registrada' }).waitFor();
  reporte.recorridos.push('Responsable consulta auditoría y no tiene administración de usuarios');
  assert.deepEqual(reporte.errores, []);
  await writeFile(join(evidencia, 'usuarios-local.json'), JSON.stringify(reporte, null, 2));
  console.log(JSON.stringify(reporte));
} finally {
  await browser?.close();
  await new Promise((ok) => servidor.close(ok));
  if (
    dirname(temporal) === resolve(tmpdir()) &&
    temporal.startsWith(join(resolve(tmpdir()), 'simce-panel-usuarios-'))
  )
    await rm(temporal, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
