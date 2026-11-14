import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AlmacenCmsArchivo, AlmacenCmsMysql } from '../src/cms/almacen.js';
import { auditar } from '../src/cms/contenido.js';
import { contextoAuditoria } from '../src/cms/auditoria.js';
import { crearConexionBaseDatos } from '../src/infra/baseDatos.js';
import { prepararEmision } from '../../../scripts/lib/prueba-recuperacion.mjs';

describe.each(process.env.TEST_MYSQL === '1' ? ['archivo', 'mysql'] : ['archivo'])(
  'trazabilidad inmutable en %s',
  (modo) => {
    let almacen, carpeta, db, prueba;
    beforeAll(async () => {
      carpeta = await mkdtemp(join(tmpdir(), 'simce-auditoria-'));
      if (modo === 'mysql') {
        if (!process.env.DATABASE_NAME?.endsWith('_test'))
          throw new Error('Usa una base de prueba.');
        db = crearConexionBaseDatos('test');
        await db.migrate.latest();
        almacen = new AlmacenCmsMysql(db);
        await almacen.iniciar();
      } else almacen = new AlmacenCmsArchivo(join(carpeta, 'estado.json'));
      prueba = await prepararEmision(almacen, db);
    });
    afterAll(async () => {
      await db?.destroy();
      if (carpeta && resolve(carpeta).startsWith(join(resolve(tmpdir()), 'simce-auditoria-')))
        await rm(carpeta, { recursive: true, force: true });
    });
    it('registra antes/después del borrador y todas las inscripciones afectadas por una escritura múltiple', async () => {
      const id = randomUUID(),
        inscripcion = randomUUID();
      await almacen.cambiar((s) => {
        s.entradas.push({ id, tipo: 'aviso', borrador: { nombre: 'Antes' }, version: 1 });
        s.inscripciones.push({
          id: inscripcion,
          estado: 'confirmada',
          accesoHash: 'secreto-privado',
        });
      });
      await contextoAuditoria.run(
        { canal: 'http', ip: '127.0.0.1', usuarioId: prueba.usuario.id },
        () =>
          almacen.cambiar((s) => {
            s.entradas.find((e) => e.id === id).borrador.nombre = 'Después';
            s.inscripciones.find((i) => i.id === inscripcion).estado = 'cancelada';
            auditar(s, prueba.usuario, 'EDITAR_BORRADOR', id);
          }),
      );
      const eventos = (await almacen.leer()).auditoria;
      const entrada = eventos.findLast((e) => e.recurso === id);
      expect(entrada).toMatchObject({
        entidad: 'entradas',
        anterior: { borrador: { nombre: 'Antes' } },
        posterior: { borrador: { nombre: 'Después' } },
        origen: { canal: 'http', ip: '127.0.0.1' },
      });
      expect(eventos.findLast((e) => e.recurso === inscripcion)).toMatchObject({
        usuarioId: prueba.usuario.id,
        entidad: 'inscripciones',
        anterior: { estado: 'confirmada' },
        posterior: { estado: 'cancelada' },
      });
      expect(JSON.stringify(eventos)).not.toContain('secreto-privado');
    });
    it('conserva valores reales de cada renglón, folio y dispositivo sin repetir el evento al reenviar', async () => {
      const { remision, comandos } = await prueba.cerrar(almacen, db);
      const eventos = (await almacen.leer()).auditoria.filter((e) => e.recurso === remision.uuid);
      const alta = eventos.find((e) => e.accion === 'AGREGAR_RENGLON');
      expect(alta.anterior[0].registro.renglon).toBeNull();
      expect(alta.posterior[0].registro.renglon).toMatchObject({ gramos: 1000 });
      expect(alta.dispositivoUuid).toBe(comandos[1].dispositivoUuid);
      const cierre = eventos.find((e) => e.accion === 'CERRAR_REMISION');
      expect(cierre.anterior[0].registro.estado).toBe('BORRADOR');
      expect(cierre.posterior[0].registro.folioFinal).toBe(remision.folioFinal);
      const antes = await almacen.leer();
      await prueba.servicio(almacen, db).procesar(comandos.at(-1), prueba.usuario);
      expect((await almacen.leer()).auditoria).toEqual(antes.auditoria);
    });
    it('rechaza eliminación y alteración de eventos sin persistir cambios parciales', async () => {
      const antes = await almacen.leer();
      for (const alterar of [
        (s) => s.auditoria.pop(),
        (s) => {
          s.auditoria[0].accion = 'ALTERADA';
        },
      ]) {
        await expect(
          almacen.cambiar((s) => {
            s.usuarios[0].correo = 'no-debe-persistir@example.test';
            alterar(s);
          }),
        ).rejects.toMatchObject({ codigo: 'BITACORA_INMUTABLE' });
        expect(await almacen.leer()).toEqual(antes);
      }
    });
  },
);
