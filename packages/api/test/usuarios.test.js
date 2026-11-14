import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAplicacion } from '../src/app.js';
import { AlmacenCmsArchivo, AlmacenCmsMysql } from '../src/cms/almacen.js';
import { crearAutenticacion, hashClave } from '../src/cms/autenticacion.js';
import { crearRutasCms } from '../src/cms/rutas.js';
import { crearConexionBaseDatos } from '../src/infra/baseDatos.js';

const origen = 'https://panel.example.test';
const clave = randomBytes(24).toString('base64url');
let hash;
beforeAll(async () => {
  hash = await hashClave(clave);
});
describe.each(process.env.TEST_MYSQL === '1' ? ['archivo', 'mysql'] : ['archivo'])(
  'administración de usuarios en %s',
  (modo) => {
    let almacen, carpeta, db, app, sesiones;
    beforeAll(async () => {
      if (modo === 'mysql') {
        if (!process.env.DATABASE_NAME?.endsWith('_test'))
          throw new Error('Usa una base de prueba.');
        db = crearConexionBaseDatos('test');
        await db.migrate.latest();
      }
    });
    beforeEach(async () => {
      carpeta = await mkdtemp(join(tmpdir(), 'simce-usuarios-'));
      almacen = db ? new AlmacenCmsMysql(db) : new AlmacenCmsArchivo(join(carpeta, 'estado.json'));
      if (db) await almacen.iniciar();
      await almacen.cambiar((s) => {
        s.usuarios = ['admin', 'responsable', 'operador', 'editor'].map((rol) => ({
          id: randomUUID(),
          correo: `${rol}@example.test`,
          rol,
          hash,
          activo: true,
          debeCambiar: false,
        }));
        s.sesiones = [];
        s.recuperaciones = [];
      });
      const auth = await crearAutenticacion({
        almacen,
        secreto: randomBytes(32).toString('hex'),
        origenes: [origen],
      });
      app = crearAplicacion({
        cms: {
          auth,
          rutas: crearRutasCms({ almacen, auth }),
          carpetaPanel: carpeta,
          carpetaPortal: carpeta,
        },
      });
      sesiones = {};
      for (const rol of ['admin', 'responsable', 'operador', 'editor'])
        sesiones[rol] = await login(`${rol}@example.test`);
    });
    afterEach(async () => {
      if (carpeta && resolve(carpeta).startsWith(join(resolve(tmpdir()), 'simce-usuarios-')))
        await rm(carpeta, { recursive: true, force: true });
    });
    afterAll(async () => {
      await db?.destroy();
    });
    const login = (correo, password = clave) =>
      request(app)
        .post('/api/v1/auth/login')
        .set('Origin', origen)
        .send({ correo, clave: password })
        .expect(200);
    const api = (rol, metodo, ruta) => {
      const req = request(app)[metodo](`/api/v1${ruta}`);
      return req.set('Origin', origen).auth(sesiones[rol].body.token, { type: 'bearer' });
    };
    const cuenta = (rol) => sesiones[rol].body.usuario;
    const alta = () => ({ correo: `${randomUUID()}@example.test`, rol: 'operador', clave });

    it('SEC-07: deniega todas las acciones administrativas a los otros roles y al visitante sin efectos', async () => {
      const id = cuenta('operador').id;
      const antes = await almacen.leer();
      for (const rol of ['responsable', 'operador', 'editor', null])
        for (const [metodo, ruta] of [
          ['get', '/usuarios'],
          ['post', '/usuarios'],
          ['patch', `/usuarios/${id}`],
          ['get', `/usuarios/${id}/sesiones`],
          ['post', `/usuarios/${id}/revocar-sesiones`],
        ]) {
          const req = rol
            ? api(rol, metodo, ruta)
            : request(app)[metodo](`/api/v1${ruta}`).set('Origin', origen);
          const r = await req
            .send({ ...alta(), activo: false, version: 1, motivo: 'Prueba de permisos' })
            .expect(rol ? 403 : 401);
          expect(r.text).not.toContain(clave);
        }
      expect(await almacen.leer()).toEqual(antes);
    });
    it('crea una cuenta con cambio inicial obligatorio, oculta secretos y conserva auditoría', async () => {
      const datos = {
        ...alta(),
        correo: ' NUEVA@EXAMPLE.TEST ',
        activo: false,
        debeCambiar: false,
        hash: 'invasión',
      };
      const creada = (await api('admin', 'post', '/usuarios').send(datos).expect(201)).body;
      expect(creada).toMatchObject({
        correo: 'nueva@example.test',
        activo: true,
        debeCambiar: true,
        version: 1,
      });
      expect(creada).not.toHaveProperty('hash');
      const ingreso = await login(creada.correo);
      await request(app)
        .get('/api/v1/usuarios')
        .auth(ingreso.body.token, { type: 'bearer' })
        .expect(403);
      const cambio = await request(app)
        .post('/api/v1/auth/clave')
        .set('Origin', origen)
        .auth(ingreso.body.token, { type: 'bearer' })
        .send({ anterior: clave, nueva: randomBytes(24).toString('hex') })
        .expect(200);
      expect(cambio.body.usuario.debeCambiar).toBe(false);
      const listado = await api('admin', 'get', '/usuarios').expect(200);
      expect(listado.text).not.toMatch(/argon2|invasión/);
      const eventos = (
        await api('admin', 'get', `/cms/auditoria?entidad=usuarios&recurso=${creada.id}`).expect(
          200,
        )
      ).body;
      expect(eventos.find((e) => e.accion === 'CREAR_USUARIO')).toMatchObject({
        accion: 'CREAR_USUARIO',
        usuarioId: cuenta('admin').id,
        anterior: null,
        posterior: creada,
        origen: { canal: 'http' },
      });
      expect(JSON.stringify(eventos)).not.toContain(clave);
    });
    it('valida correo, rol y contraseña, y serializa dos altas concurrentes del mismo correo', async () => {
      const antes = await almacen.leer();
      for (const cambio of [{ correo: 'inválido' }, { rol: 'superadmin' }, { clave: '123' }])
        await api('admin', 'post', '/usuarios')
          .send({ ...alta(), ...cambio })
          .expect(422);
      expect(await almacen.leer()).toEqual(antes);
      const datos = alta();
      const respuestas = await Promise.all([
        api('admin', 'post', '/usuarios').send(datos),
        api('admin', 'post', '/usuarios').send({ ...datos, correo: datos.correo.toUpperCase() }),
      ]);
      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
      expect((await almacen.leer()).usuarios.filter((u) => u.correo === datos.correo)).toHaveLength(
        1,
      );
    });
    it('edita rol/correo, rechaza versiones obsoletas y revoca JWT, refrescos y enlaces anteriores', async () => {
      const usuario = cuenta('operador');
      await almacen.cambiar((s) => s.recuperaciones.push({ usuarioId: usuario.id, usado: false }));
      const cambios = { correo: 'editada@example.test', rol: 'editor', activo: true, version: 1 };
      const editada = (
        await api('admin', 'patch', `/usuarios/${usuario.id}`).send(cambios).expect(200)
      ).body;
      expect(editada).toMatchObject({ ...cambios, version: 2 });
      await api('operador', 'get', '/auth/yo').expect(401);
      await request(app)
        .post('/api/v1/auth/refrescar')
        .set('Origin', origen)
        .set('Cookie', sesiones.operador.headers['set-cookie'][0].split(';')[0])
        .expect(401);
      expect(
        (await almacen.leer()).recuperaciones.find((r) => r.usuarioId === usuario.id).usado,
      ).toBe(true);
      const antes = await almacen.leer();
      await api('admin', 'patch', `/usuarios/${usuario.id}`).send(cambios).expect(409);
      expect(await almacen.leer()).toEqual(antes);
      expect((await login(editada.correo)).body.usuario.rol).toBe('editor');
    });
    it('desactiva y reactiva sin borrar el historial y nunca elimina el último administrador', async () => {
      const operador = cuenta('operador');
      await api('admin', 'patch', `/usuarios/${operador.id}`)
        .send({ ...operador, activo: false, version: 1 })
        .expect(200);
      await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', origen)
        .send({ correo: operador.correo, clave })
        .expect(401);
      await api('operador', 'get', '/auth/yo').expect(401);
      await api('admin', 'patch', `/usuarios/${operador.id}`)
        .send({ ...operador, activo: true, version: 2 })
        .expect(200);
      await login(operador.correo);
      const admin = cuenta('admin');
      const antes = await almacen.leer();
      for (const cambios of [{ activo: false }, { rol: 'editor' }]) {
        const r = await api('admin', 'patch', `/usuarios/${admin.id}`)
          .send({ ...admin, activo: true, version: 1, ...cambios })
          .expect(409);
        expect(r.body.error).toBe('ULTIMO_ADMIN');
      }
      expect(await almacen.leer()).toEqual(antes);
    });
    it('revoca todas las sesiones con motivo, sin desactivar la cuenta ni revelar tokens', async () => {
      const id = cuenta('operador').id;
      await login('operador@example.test');
      const sesionesActivas = await api('admin', 'get', `/usuarios/${id}/sesiones`).expect(200);
      expect(sesionesActivas.body).toHaveLength(2);
      expect(sesionesActivas.text).not.toMatch(/hash|familia|token/);
      await api('admin', 'post', `/usuarios/${id}/revocar-sesiones`)
        .send({ version: 1, motivo: '' })
        .expect(422);
      await api('admin', 'post', `/usuarios/${id}/revocar-sesiones`)
        .send({ version: 1, motivo: 'Dispositivo extraviado' })
        .expect(200);
      await api('operador', 'get', '/auth/yo').expect(401);
      expect((await api('admin', 'get', `/usuarios/${id}/sesiones`).expect(200)).body).toEqual([]);
      await login('operador@example.test');
    });
    it('SEC-12: rechaza otro origen en alta, edición y revocación sin cambios', async () => {
      const antes = await almacen.leer();
      for (const [metodo, ruta] of [
        ['post', '/usuarios'],
        ['patch', `/usuarios/${cuenta('operador').id}`],
        ['post', `/usuarios/${cuenta('operador').id}/revocar-sesiones`],
      ]) {
        const r = await api('admin', metodo, ruta)
          .set('Origin', 'https://ajeno.example.test')
          .send(alta())
          .expect(403);
        expect(r.body.error).toBe('ORIGEN_NO_PERMITIDO');
        expect(r.headers['access-control-allow-origin']).toBeUndefined();
      }
      expect(await almacen.leer()).toEqual(antes);
    });
    it('filtra bitácora por usuario, entidad, recurso y fechas antes de paginar y rechaza rangos inválidos', async () => {
      const id = cuenta('admin').id;
      await almacen.cambiar((s) => {
        for (let i = 1; i <= 3; i++)
          s.auditoria.push({
            id: randomUUID(),
            usuarioId: id,
            accion: 'PRUEBA',
            entidad: 'usuarios',
            recurso: 'cuenta-sintetica',
            momento: `2020-01-0${i}T18:00:00.000Z`,
          });
      });
      const ruta = `/cms/auditoria?usuario=${id}&entidad=usuarios&recurso=cuenta-sintetica&desde=2020-01-01&hasta=2020-01-02&limite=1`;
      const primero = (await api('responsable', 'get', ruta).expect(200)).body;
      const segundo = (await api('responsable', 'get', `${ruta}&pagina=2`).expect(200)).body;
      expect(primero[0].momento).toBe('2020-01-02T18:00:00.000Z');
      expect(segundo[0].momento).toBe('2020-01-01T18:00:00.000Z');
      for (const query of [
        'desde=2020-02-30',
        'desde=2020-02-02&hasta=2020-01-01',
        'limite=201',
        'usuario[]=1',
        'pagina=-1',
      ])
        await api('admin', 'get', `/cms/auditoria?${query}`).expect(422);
      for (const rol of ['editor', 'operador']) await api(rol, 'get', ruta).expect(403);
      const antes = await almacen.leer();
      await api('admin', 'patch', '/cms/auditoria').send({}).expect(404);
      await api('admin', 'delete', '/cms/auditoria').expect(404);
      expect(await almacen.leer()).toEqual(antes);
    });
  },
);
