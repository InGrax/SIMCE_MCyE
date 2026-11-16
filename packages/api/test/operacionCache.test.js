import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AlmacenCmsMysql } from '../src/cms/almacen.js';
import { crearConexionBaseDatos } from '../src/infra/baseDatos.js';
import { crearAlmacenOperacion } from '../src/operacion/almacen.js';
import { crearServicioOperacion } from '../src/operacion/servicio.js';
import { prepararEmision } from '../../../scripts/lib/prueba-recuperacion.mjs';

const conMysql = process.env.TEST_MYSQL === '1' ? describe : describe.skip;
conMysql('lectura operativa consistente entre instancias MySQL', () => {
  let db, almacen, prueba, repositorio, servicio;
  beforeAll(async () => {
    if (!process.env.DATABASE_NAME?.endsWith('_test')) throw new Error('Usa una base de prueba.');
    db = crearConexionBaseDatos('test');
    await db.migrate.latest();
    almacen = new AlmacenCmsMysql(db);
    await almacen.iniciar();
    prueba = await prepararEmision(almacen, db);
    repositorio = crearAlmacenOperacion(almacen, prueba.catalogo, db);
    servicio = crearServicioOperacion(repositorio);
  });
  afterAll(async () => {
    await db?.destroy();
  });
  it('detecta escrituras de otra instancia y conserva sus documentos y movimientos', async () => {
    const antes = await servicio.datos();
    expect(await servicio.datos()).toEqual(antes);
    const emitida = await prueba.cerrar(new AlmacenCmsMysql(db), db);
    const despues = await servicio.datos();
    expect(despues.remisiones).toContainEqual(emitida.remision);
    expect(despues.movimientos.some((m) => m.remisionUuid === emitida.remision.uuid)).toBe(true);
    expect(despues.documentos.some((d) => d.uuid === emitida.remision.definitivoUuid)).toBe(true);
    expect(await servicio.datos()).toEqual(despues);
  });
  it('no publica cambios de una transacción fallida en lecturas concurrentes ni posteriores', async () => {
    const antes = await servicio.datos();
    const uuid = randomUUID();
    await expect(
      repositorio.cambiar(async (tx) => {
        await tx.registros();
        const cambios = [
          { tipo: 'lotes', registro: { uuid, version: 1, nombre: 'No debe persistir' } },
        ];
        await tx.guardarCambios(cambios, cambios);
        expect((await servicio.datos()).lotes.some((r) => r.uuid === uuid)).toBe(false);
        throw new Error('Reversión deliberada');
      }),
    ).rejects.toThrow('Reversión deliberada');
    expect(await servicio.datos()).toEqual(antes);
    expect(await db('operacion_registros').where({ uuid })).toEqual([]);
  });
  it('mantiene privada una primera lectura realizada después de escribir y revertir', async () => {
    const antes = await servicio.datos();
    const uuid = randomUUID();
    await expect(
      repositorio.cambiar(async (tx) => {
        const cambios = [{ tipo: 'lotes', registro: { uuid, version: 1 } }];
        await tx.guardarCambios(cambios, cambios);
        expect((await tx.registros()).lotes.some((r) => r.uuid === uuid)).toBe(true);
        expect((await servicio.datos()).lotes.some((r) => r.uuid === uuid)).toBe(false);
        throw new Error('Reversión después de leer');
      }),
    ).rejects.toThrow('Reversión después de leer');
    expect(await servicio.datos()).toEqual(antes);
  });
});
