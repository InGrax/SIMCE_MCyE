import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AlmacenCmsArchivo } from '../src/cms/almacen.js';
import {
  exportarCorteOperativo,
  conciliarCorteOperativo,
  marcarRestauracionOperativa,
} from '../src/operacion/recuperacion.js';
import { prepararEmision } from '../../../scripts/lib/prueba-recuperacion.mjs';

let carpeta, almacen, prueba;
const opciones = {
  confirmarCorteCompleto: true,
  motivo: 'Prueba de recuperación con evidencia completa',
};
beforeEach(async () => {
  carpeta = await mkdtemp(join(tmpdir(), 'simce-corte-'));
  almacen = new AlmacenCmsArchivo(join(carpeta, 'estado.json'));
  prueba = await prepararEmision(almacen);
});
afterEach(async () => {
  if (carpeta && resolve(carpeta).startsWith(join(resolve(tmpdir()), 'simce-corte-')))
    await rm(carpeta, { recursive: true, force: true });
});

it('rechaza un corte anterior sin perder operaciones, documentos ni el bloqueo', async () => {
  await prueba.cerrar(almacen);
  const viejo = await exportarCorteOperativo(almacen, prueba.catalogo);
  await prueba.cerrar(almacen);
  await almacen.cambiar(marcarRestauracionOperativa);
  const antes = await almacen.leer();
  await expect(conciliarCorteOperativo(almacen, viejo, opciones)).rejects.toMatchObject({
    codigo: 'RECUPERACION_INVALIDA',
  });
  expect(await almacen.leer()).toEqual(antes);
  await expect(prueba.cerrar(almacen)).rejects.toMatchObject({
    codigo: 'RECONCILIACION_REQUERIDA',
  });
});

it('rechaza una réplica incompleta, un recibo alterado y una bitácora incompatible de forma atómica', async () => {
  await prueba.cerrar(almacen);
  const corte = await exportarCorteOperativo(almacen, prueba.catalogo);
  await almacen.cambiar(marcarRestauracionOperativa);
  const antes = await almacen.leer();
  for (const alterar of [
    (c) => c.operacion.eventos.pop(),
    (c) => {
      Object.values(c.operacion.recibos)[0].huella = 'otra';
    },
    (c) => {
      c.auditoria[0].accion = 'ALTERADA';
    },
    (c) => {
      c.operacion.series['REM-2026'] = 0;
    },
    (c) => {
      delete c.operacion.pdf[Object.keys(c.operacion.pdf)[0]];
    },
  ]) {
    const incompatible = structuredClone(corte);
    alterar(incompatible);
    await expect(conciliarCorteOperativo(almacen, incompatible, opciones)).rejects.toMatchObject({
      codigo: 'RECUPERACION_INVALIDA',
    });
    expect(await almacen.leer()).toEqual(antes);
  }
});

it('mantiene bloqueo y revocación al reiniciar y rechaza escrituras del catálogo', async () => {
  await almacen.cambiar((s) => {
    s.sesiones.push({ usuarioId: prueba.usuario.id, revocado: false });
    s.recuperaciones.push({ usuarioId: prueba.usuario.id, usado: false });
  });
  await almacen.cambiar(marcarRestauracionOperativa);
  const reiniciado = new AlmacenCmsArchivo(join(carpeta, 'estado.json'));
  expect((await reiniciado.leer()).sesiones.every((s) => s.revocado)).toBe(true);
  expect((await reiniciado.leer()).recuperaciones.every((s) => s.usado)).toBe(true);
  await expect(prueba.cerrar(reiniciado)).rejects.toMatchObject({
    codigo: 'RECONCILIACION_REQUERIDA',
  });
  await expect(
    prueba.catalogo.guardar(prueba.usuario, () => ({
      tipo: 'destinos',
      fila: { uuid: randomUUID() },
    })),
  ).rejects.toMatchObject({ codigo: 'RECONCILIACION_REQUERIDA' });
});

it('ejecuta exportación cifrada, restauración y conciliación por la CLI sin sobrescribir archivos', async () => {
  const ejecutar = promisify(execFile);
  const script = resolve('../../scripts/recuperar-operacion.mjs');
  const env = {
    ...process.env,
    STORAGE: 'archivo',
    CMS_DIR: carpeta,
    RESPALDO_CLAVE: randomBytes(32).toString('hex'),
  };
  const respaldo = join(carpeta, 'instantanea.json');
  const destino = join(carpeta, 'restaurado.json');
  const corte = join(carpeta, 'corte.simceop');
  await writeFile(respaldo, JSON.stringify(await almacen.leer()));
  const emitida = await prueba.cerrar(almacen);
  await ejecutar(process.execPath, [script, 'exportar', corte], { env, windowsHide: true });
  expect((await readFile(corte)).includes(Buffer.from(emitida.remision.folioFinal))).toBe(false);
  await expect(
    ejecutar(process.execPath, [script, 'exportar', corte], { env, windowsHide: true }),
  ).rejects.toBeDefined();
  await ejecutar(process.execPath, [script, 'restaurar-archivo', respaldo, destino], {
    env,
    windowsHide: true,
  });
  const restaurado = new AlmacenCmsArchivo(destino);
  await expect(prueba.cerrar(restaurado)).rejects.toMatchObject({
    codigo: 'RECONCILIACION_REQUERIDA',
  });
  // La CLI selecciona estado.json dentro de CMS_DIR, como el servicio.
  await writeFile(join(carpeta, 'estado.json'), await readFile(destino));
  await ejecutar(
    process.execPath,
    [script, 'conciliar', corte, '--confirmar-corte-completo', opciones.motivo],
    { env, windowsHide: true },
  );
  expect((await almacen.leer()).operacion.registros.remisiones[0]).toEqual(emitida.remision);
});
