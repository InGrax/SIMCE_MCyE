import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AlmacenCmsMysql } from '../src/cms/almacen.js';
import { auditar } from '../src/cms/contenido.js';
import { consultarAuditoria } from '../src/cms/auditoria.js';
import { crearConexionBaseDatos } from '../src/infra/baseDatos.js';
import { up, down } from '../migraciones/202611140001_auditoria_independiente.js';

const conMysql = process.env.TEST_MYSQL === '1' ? describe : describe.skip;
conMysql('migración y consulta del historial completo de auditoría', () => {
  let db, almacen;
  beforeAll(async () => {
    if (!process.env.DATABASE_NAME?.endsWith('_test')) throw new Error('Usa una base de prueba.');
    db = crearConexionBaseDatos('test');
    await db.migrate.latest();
    almacen = new AlmacenCmsMysql(db);
    await almacen.iniciar();
  });
  afterAll(async () => {
    await db?.destroy();
  });
  it('conserva más de 200 eventos, su orden y detalles al revertir y aplicar la migración', async () => {
    const recurso = randomUUID();
    await almacen.cambiar((s) => {
      for (let i = 0; i < 250; i++)
        auditar(s, { id: 'usuario-sintetico' }, 'MIGRACION_SINTETICA', recurso, {
          entidad: 'prueba',
          anterior: { valor: i },
          posterior: { valor: i + 1 },
        });
    });
    const antes = await almacen.leer();
    await down(db);
    try {
      const fila = await db('cms_estado').where({ id: 1 }).first();
      const estado =
        typeof fila.documento === 'string' ? JSON.parse(fila.documento) : fila.documento;
      expect(estado.auditoria).toEqual(antes.auditoria);
    } finally {
      await up(db);
    }
    expect(await almacen.leer()).toEqual(antes);
    const filtros = {
      recurso,
      entidad: 'prueba',
      usuario: 'usuario-sintetico',
      limite: '100',
      pagina: '3',
    };
    expect(await almacen.consultarAuditoria(filtros)).toEqual(consultarAuditoria(antes, filtros));
    expect(await almacen.consultarAuditoria(filtros)).toHaveLength(50);
    await almacen.cambiar((s) => auditar(s, { id: 'usuario-sintetico' }, 'POSTERIOR', recurso));
    expect((await almacen.leer()).auditoria.slice(0, antes.auditoria.length)).toEqual(
      antes.auditoria,
    );
  });
});
