import request from 'supertest';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, readdir, readFile } from 'node:fs/promises';
import { resolve, join, sep } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAplicacion } from '../src/app.js';
import { AlmacenCmsArchivo } from '../src/cms/almacen.js';
import { crearAutenticacion, hashClave } from '../src/cms/autenticacion.js';
import { crearRutasCms } from '../src/cms/rutas.js';
import { configurarAvisoTalleres } from '../src/talleres/aviso.js';
import {
  registrarInscripcion,
  configurarTaller,
  cambiarInscripcion,
} from '../src/talleres/servicio.js';
import { proyectarTaller } from '../src/talleres/reglas.js';
import { crearCorreoConsultas } from '../src/talleres/correoConsultas.js';
import { configurarCorreo } from '../src/cms/correo.js';
import { crearVerificacionCorreo } from '../src/cms/verificacionCorreo.js';

const origen = 'http://localhost:3000';
const clave = randomBytes(18).toString('base64url');
const id = randomUUID();
const instante = new Date('2026-11-06T18:00:00.000Z');
const participante = (correo = 'participante@example.test') => ({
  nombre: 'María López',
  correo,
  telefono: '5500000000',
  procedencia: 'externa',
  aceptoAviso: true,
  versionAviso: 'sintetico-v1',
});
function tallerPrueba(tallerId = id) {
  const datos = {
    nombre: 'Taller sintético de embutidos',
    descripcion: 'Solo para pruebas',
    inicio: '2099-11-10',
    fin: '2099-11-11',
    estadoTaller: 'abierto',
  };
  return {
    id: tallerId,
    tipo: 'taller',
    borrador: datos,
    publicado: structuredClone(datos),
    version: 1,
    historial: [],
    inscripcion: {
      cupo: 1,
      temario: 'Higiene y elaboración',
      sede: 'Sede de pruebas',
      apertura: '2020-01-01T00:00:00.000Z',
      cierre: '2099-11-09T23:00:00.000Z',
      estado: 'programado',
    },
  };
}
let hash;
beforeAll(async () => {
  hash = await hashClave(clave);
});
describe('talleres e inscripciones', () => {
  let carpeta, almacen, app, auth, enviarReciboConsulta;
  beforeEach(async () => {
    const base = resolve('artifacts/test-talleres');
    await mkdir(base, { recursive: true });
    carpeta = await mkdtemp(join(base, 'ejecucion-'));
    almacen = new AlmacenCmsArchivo(join(carpeta, 'estado.json'));
    await almacen.cambiar((s) => {
      s.entradas.push(tallerPrueba());
      s.avisoTalleres = { url: 'https://example.test/aviso-sintetico', version: 'sintetico-v1' };
      s.usuarios = ['responsable', 'admin', 'editor', 'operador'].map((rol) => ({
        id: randomUUID(),
        correo: `${rol}@example.test`,
        rol,
        hash,
        activo: true,
        debeCambiar: false,
      }));
    });
    auth = await crearAutenticacion({
      almacen,
      secreto: randomBytes(48).toString('hex'),
      origenes: [origen],
    });
    const publicador = { publicar: async () => {}, previsualizar: async () => '' };
    enviarReciboConsulta = crearCorreoConsultas({
      almacen,
      enviarCorreo: null,
      origenPublico: origen,
    });
    app = crearAplicacion({
      cms: {
        auth,
        carpetaPortal: carpeta,
        carpetaPanel: carpeta,
        rutas: crearRutasCms({
          verificarCorreo: (_req, _res, next) => next(),
          almacen,
          auth,
          publicador,
          carpetaMedios: carpeta,
          enviarReciboConsulta: (datos) => enviarReciboConsulta(datos),
        }),
      },
    });
  });
  afterEach(async () => {
    if (carpeta?.startsWith(resolve('artifacts/test-talleres') + sep))
      await rm(carpeta, { recursive: true, force: true });
  });
  async function api(rol, metodo, ruta, datos) {
    const sesion = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', origen)
      .send({ correo: `${rol}@example.test`, clave });
    expect(sesion.status).toBe(200);
    const solicitud = request(app)[metodo](`/api/v1${ruta}`);
    return solicitud.set('Origin', origen).auth(sesion.body.token, { type: 'bearer' }).send(datos);
  }
  const inscribir = (datos = participante()) =>
    request(app)
      .post(`/api/v1/publico/talleres/${id}/inscripciones`)
      .set('Origin', origen)
      .send(datos);
  const preguntar = (datos = {}) =>
    request(app)
      .post(`/api/v1/publico/talleres/${id}/consultas`)
      .set('Origin', origen)
      .send({ ...participante(), mensaje: '¿Qué materiales debo llevar?', ...datos });
  const seguimiento = (acceso) =>
    request(app)
      .post('/api/v1/publico/consultas-talleres/consultar')
      .set('Origin', origen)
      .send(acceso);

  it('caduca la verificación social y bloquea el alta sin transporte o tras cinco errores', async () => {
    let ahora = 0;
    const avisos = [];
    const programa = (await almacen.leer()).entradas.find(
      (e) => e.tipo === 'programa' && e.publicado,
    );
    await almacen.cambiar((s) => {
      s.avisoInteres = s.avisoTalleres;
    });
    const sitio = (verificarCorreo) =>
      crearAplicacion({
        cms: {
          auth,
          carpetaPortal: carpeta,
          carpetaPanel: carpeta,
          rutas: crearRutasCms({ almacen, auth, verificarCorreo }),
        },
      });
    const portal = sitio(
      crearVerificacionCorreo({
        almacen,
        enviarCorreo: async (m) => avisos.push(m.texto.match(/\d{8}/)[0]),
        reloj: () => ahora,
      }),
    );
    const enviar = (sitio, campos = {}) =>
      request(sitio)
        .post('/api/v1/publico/intereses')
        .set('Origin', origen)
        .send({ ...participante(), programa: programa.id, ...campos });
    await enviar(sitio()).expect(503);
    const primera = await enviar(portal).expect(202);
    ahora += 600000;
    await enviar(portal, { ...primera.body, codigoCorreo: avisos[0] }).expect(422);
    const segunda = await enviar(portal).expect(202);
    for (let n = 0; n < 5; n++)
      await enviar(portal, { ...segunda.body, codigoCorreo: 'incorrecto' }).expect(422);
    await enviar(portal, { ...segunda.body, codigoCorreo: avisos[1] }).expect(422);
    const tercera = await enviar(portal).expect(202);
    await enviar(portal, { ...tercera.body, codigoCorreo: avisos[2] }).expect(201);
    await enviar(portal).expect(202);
    expect((await almacen.leer()).intereses).toHaveLength(1);
  });

  it.each(['inscripciones', 'consultas'])(
    'verifica el correo antes de distinguir altas y duplicados de %s',
    async (tipo) => {
      const mensajes = [];
      const rutas = crearRutasCms({ almacen, auth, enviarCorreo: async (m) => mensajes.push(m) });
      const sitio = crearAplicacion({
        cms: { auth, rutas, carpetaPortal: carpeta, carpetaPanel: carpeta },
      });
      const enviar = (campos = {}) =>
        request(sitio)
          .post('/api/v1/publico/talleres/' + id + '/' + tipo)
          .set('Origin', origen)
          .send({ ...participante(), ...campos });
      const antes = await almacen.leer();
      const inicial = await enviar().expect(202);
      expect(await almacen.leer()).toEqual(antes);
      const reto = {
        verificacion: inicial.body.verificacion,
        codigoCorreo: mensajes[0].texto.match(/\d{8}/)[0],
      };
      await enviar({ ...reto, correo: 'otra@example.test' }).expect(422);
      await enviar(reto).expect(201);
      await enviar(reto).expect(422);
      const repetido = await enviar().expect(202);
      expect(repetido.body).toEqual({ verificacion: expect.any(String) });
      expect(inicial.body).toEqual({ verificacion: expect.any(String) });
      expect(mensajes[1].asunto).toBe(mensajes[0].asunto);
      await enviar({
        verificacion: repetido.body.verificacion,
        codigoCorreo: mensajes[1].texto.match(/\d{8}/)[0],
      }).expect(409);
    },
  );

  it('restaurar como editor conserva la propuesta operativa vigente del responsable', async () => {
    const t = tallerPrueba();
    const { sede, temario, apertura, cierre } = t.inscripcion;
    const ruta = `/cms/entradas/${id}`;
    for (const version of [1, 2]) {
      const r = await api('responsable', 'put', ruta, {
        version,
        datos: { ...t.borrador, nombre: 'Versión ' + version, sede: sede + version, temario },
        inscripcion: { apertura, cierre, cupo: version + 1 },
      });
      expect(r.status).toBe(200);
    }
    const restaurada = await api('editor', 'post', ruta + '/restaurar/2', { version: 3 });
    expect(restaurada.status).toBe(200);
    expect(restaurada.body.borrador).toMatchObject({
      nombre: 'Versión 1',
      sede: sede + 2,
      inscripcion: { cupo: 3 },
    });
    const edicion = await api('editor', 'put', ruta, {
      version: 4,
      datos: { ...t.borrador, sede: 'Otro sitio', temario: 'Otro contenido' },
    });
    expect(edicion.body.borrador).toMatchObject({
      sede: sede + 2,
      temario,
      inscripcion: { cupo: 3 },
    });
    expect(edicion.body.inscripcion.cupo).toBe(1);
    const superior = await api('responsable', 'post', ruta + '/restaurar/2', { version: 5 });
    expect(superior.body.borrador.inscripcion.cupo).toBe(2);
  });
  it('mantiene las inscripciones publicadas hasta publicar la ficha y su nuevo cupo', async () => {
    const anterior = tallerPrueba();
    const { sede, temario, apertura, cierre } = anterior.inscripcion;
    const ruta = `/cms/entradas/${id}`;
    const cambio = {
      version: anterior.version,
      datos: { ...anterior.borrador, sede, temario },
      inscripcion: { cupo: 7, apertura, cierre },
    };
    const denegado = await api('editor', 'put', ruta, cambio);
    expect(denegado.status).toBe(403);
    const guardado = await api('responsable', 'put', ruta, cambio);
    expect(guardado.status).toBe(200);
    expect(guardado.body.borrador.inscripcion.cupo).toBe(7);
    const publico = () => request(app).get('/api/v1/publico/talleres');
    expect((await publico()).body.talleres[0].inscripcion.cupo).toBe(1);
    const publicar = (version) =>
      api('responsable', 'post', `${ruta}/publicar`, { version, confirmarRevision: true });
    expect((await publicar(guardado.body.version)).status).toBe(200);
    expect((await publico()).body.talleres[0].inscripcion.cupo).toBe(7);
    expect((await inscribir()).status).toBe(201);
    const publicado = (await almacen.leer()).entradas.find((e) => e.id === id);
    const desactivar = await api('responsable', 'put', ruta, {
      version: publicado.version,
      datos: cambio.datos,
      inscripcion: null,
    });
    expect(desactivar.status).toBe(200);
    expect((await publico()).body.talleres[0].inscripcion.habilitada).toBe(true);
    expect((await publicar(desactivar.body.version)).status).toBe(200);
    expect((await publico()).body.talleres[0].inscripcion.estadoInscripcion).toBe('cerrada');
    expect((await inscribir(participante('otra@example.test'))).body.error).toBe(
      'INSCRIPCION_CERRADA',
    );
    expect((await almacen.leer()).inscripciones[0].estado).toBe('confirmada');
  });

  it('entrega folio, normaliza correo y registra consentimiento sin publicar datos personales', async () => {
    const resultado = await inscribir(participante(' Participante@Example.test '));
    expect(resultado.status).toBe(201);
    expect(resultado.body).toMatchObject({
      folio: expect.stringMatching(/^INS-\d{4}-\d{8}$/),
      estado: 'confirmada',
      acceso: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      correo: 'no_disponible',
    });
    const estado = await new AlmacenCmsArchivo(almacen.archivo).leer();
    expect(estado.inscripciones[0]).toMatchObject({
      correo: 'participante@example.test',
      versionAviso: 'sintetico-v1',
      avisoAceptadoEn: expect.any(String),
    });
    expect(JSON.stringify(estado.auditoria)).not.toContain('María');
    expect(JSON.stringify(estado)).not.toContain(resultado.body.acceso);
    const publico = await request(app).get('/api/v1/publico/talleres');
    expect(publico.body.talleres[0].inscripcion.estadoInscripcion).toBe('cupo_lleno');
    expect(JSON.stringify(publico.body)).not.toMatch(/participante@example|María|avisoAceptadoEn/);
    const contenido = await request(app).get('/api/v1/publico/contenido');
    expect(JSON.stringify(contenido.body)).not.toContain('participante@example');
  });
  it('serializa dos solicitudes simultáneas a la última plaza', async () => {
    const resultados = await Promise.all([
      inscribir(participante('uno@example.test')),
      inscribir(participante('dos@example.test')),
    ]);
    expect(resultados.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(resultados.find((r) => r.status === 409).body.error).toBe('CUPO_AGOTADO');
    expect((await almacen.leer()).inscripciones).toHaveLength(1);
  });
  it('rechaza duplicados normalizados incluso después de cancelar y permite reactivación autorizada', async () => {
    await inscribir();
    let registro = (await almacen.leer()).inscripciones[0];
    expect((await inscribir(participante('PARTICIPANTE@example.test'))).body.error).toBe(
      'INSCRIPCION_DUPLICADA',
    );
    let resultado = await api('responsable', 'post', `/inscripciones/${registro.id}/acciones`, {
      accion: 'cancelar',
      motivo: 'Solicitud del participante',
      version: 1,
    });
    expect(resultado.status).toBe(200);
    expect((await inscribir()).body.error).toBe('INSCRIPCION_DUPLICADA');
    expect(
      proyectarTaller(await almacen.leer(), tallerPrueba(), instante).inscripcion.disponibles,
    ).toBe(1);
    await almacen.cambiar((s) => {
      s.avisoTalleres = { url: 'https://example.test/v2', version: 'sintetico-v2' };
    });
    resultado = await api('responsable', 'post', `/inscripciones/${registro.id}/acciones`, {
      ...participante(),
      versionAviso: 'sintetico-v2',
      accion: 'reactivar',
      motivo: 'Consentimiento renovado',
      version: 2,
    });
    expect(resultado.status).toBe(200);
    registro = (await almacen.leer()).inscripciones[0];
    expect(registro.historial).toHaveLength(3);
    expect(registro.historial[0].versionAviso).toBe('sintetico-v1');
    expect(registro.historial[2].versionAviso).toBe('sintetico-v2');
    expect(registro.estado).toBe('confirmada');
  });
  it('bloquea aviso ausente, consentimiento falso y versión obsoleta sin almacenar datos', async () => {
    expect((await inscribir({ ...participante(), aceptoAviso: false })).body.error).toBe(
      'AVISO_NO_ACEPTADO',
    );
    expect((await inscribir({ ...participante(), versionAviso: 'otra' })).status).toBe(422);
    await almacen.cambiar((s) => {
      s.avisoTalleres = null;
    });
    expect((await inscribir()).body.error).toBe('AVISO_PENDIENTE');
    expect((await almacen.leer()).inscripciones).toHaveLength(0);
  });
  it('exige datos internos cuando corresponde y limita el abuso por IP', async () => {
    expect((await inscribir({ ...participante(), procedencia: 'interna' })).status).toBe(422);
    for (let n = 0; n < 4; n++) await inscribir({});
    expect((await inscribir()).status).toBe(429);
    expect((await almacen.leer()).inscripciones).toHaveLength(0);
  });
  it('no acepta inscripciones a borradores, talleres cancelados ni fuera del periodo', async () => {
    await almacen.cambiar((s) => {
      s.entradas.find((t) => t.id === id).publicado = null;
    });
    expect((await inscribir()).status).toBe(404);
    await almacen.cambiar((s) => {
      const t = s.entradas.find((t) => t.id === id);
      t.publicado = t.borrador;
      t.inscripcion.estado = 'cancelado';
    });
    expect((await inscribir()).body.error).toBe('INSCRIPCION_CERRADA');
    await almacen.cambiar((s) => {
      const t = s.entradas.find((t) => t.id === id);
      t.inscripcion.estado = 'programado';
      t.inscripcion.cierre = '2020-11-06T00:00:00.000Z';
    });
    expect((await inscribir()).body.error).toBe('INSCRIPCION_CERRADA');
  });
  it('usa apertura inclusiva y cierre exclusivo según el reloj del servidor', async () => {
    await almacen.cambiar((s) => {
      const t = s.entradas.find((t) => t.id === id);
      t.inscripcion.apertura = instante.toISOString();
      t.inscripcion.cierre = '2026-11-06T19:00:00.000Z';
      expect(
        proyectarTaller(s, t, new Date(instante.getTime() - 1)).inscripcion.estadoInscripcion,
      ).toBe('proximamente');
      expect(() =>
        registrarInscripcion(s, id, participante(), new Date(t.inscripcion.cierre)),
      ).toThrow('cerrada');
      expect(registrarInscripcion(s, id, participante(), instante).estado).toBe('confirmada');
    });
  });
  it('protege listas y exportaciones de visitantes, editor y operador', async () => {
    await request(app).get(`/api/v1/talleres/${id}/inscripciones`).expect(401);
    for (const rol of ['editor', 'operador'])
      for (const sufijo of ['', '?formato=csv', '?formato=pdf'])
        expect((await api(rol, 'get', `/talleres/${id}/inscripciones${sufijo}`)).status).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/publico/talleres/${id}/inscripciones`)
          .set('Origin', 'https://ajeno.example.test')
          .send(participante())
      ).status,
    ).toBe(403);
  });
  it('exporta CSV seguro para hojas de cálculo y un PDF con acceso autenticado y auditado', async () => {
    await inscribir({ ...participante(), nombre: '=SUM(1,2)' });
    const csv = await api('responsable', 'get', `/talleres/${id}/inscripciones?formato=csv`);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('"\'=SUM(1,2)"');
    expect(csv.headers['cache-control']).toBe('no-store');
    const pdf = await api('admin', 'get', `/talleres/${id}/inscripciones?formato=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
    expect(
      (await almacen.leer()).auditoria.filter((a) => a.accion === 'EXPORTAR_INSCRIPCIONES'),
    ).toHaveLength(2);
  });
  it('impide reducir cupo, cambiar fechas sin motivo, borrar un taller inscrito o perder historial', async () => {
    await inscribir();
    const t = (await almacen.leer()).entradas.find((t) => t.id === id);
    const datos = { ...t.inscripcion, version: t.version };
    expect(
      (
        await api('responsable', 'put', `/talleres/${id}`, {
          ...datos,
          cierre: '2099-11-08T00:00:00.000Z',
        })
      ).status,
    ).toBe(422);
    expect(
      (await api('responsable', 'delete', `/cms/entradas/${id}`, { version: 1 })).body.error,
    ).toBe('TALLER_CON_INSCRIPCIONES');
    await almacen.cambiar((s) => {
      const t = s.entradas.find((t) => t.id === id);
      t.inscripcion.cupo = 2;
      registrarInscripcion(s, id, participante('segundo@example.test'), instante);
      expect(() => configurarTaller(s, id, datos, { id: 'admin' })).toThrow('menor');
    });
  });
  it('cancelar un taller libera plazas y bloquea republicación y reactivación', async () => {
    await inscribir();
    const cancelado = await api('responsable', 'post', `/talleres/${id}/acciones`, {
      accion: 'cancelar',
      motivo: 'Cambio de programación',
      version: 1,
    });
    expect(cancelado.status).toBe(200);
    const s = await almacen.leer();
    const i = s.inscripciones[0];
    expect(i.estado).toBe('cancelada');
    expect(() =>
      cambiarInscripcion(
        s,
        i.id,
        { ...participante(), accion: 'reactivar', motivo: 'Prueba', version: i.version },
        { id: 'admin' },
        instante,
      ),
    ).toThrow('cerrada');
    expect(
      (
        await api('responsable', 'post', `/cms/entradas/${id}/publicar`, {
          version: 2,
          confirmarRevision: true,
        })
      ).body.error,
    ).toBe('TALLER_CANCELADO');
  });
  it('registra consultas de información sin ocupar cupo y conserva solo la huella del acceso', async () => {
    await almacen.cambiar((s) => {
      delete s.entradas.find((e) => e.id === id).inscripcion;
    });
    const respuesta = await preguntar();
    expect(respuesta.status).toBe(201);
    expect(Object.keys(respuesta.body).sort()).toEqual(['acceso', 'correo', 'folio']);
    expect(respuesta.body.correo).toBe('no_disponible');
    const s = await new AlmacenCmsArchivo(almacen.archivo).leer();
    expect(s.inscripciones).toHaveLength(0);
    expect(s.consultasTalleres).toHaveLength(1);
    expect(s.consultasTalleres[0]).toMatchObject({
      nombre: 'María López',
      estado: 'pendiente',
      versionAviso: 'sintetico-v1',
      avisoAceptadoEn: expect.any(String),
    });
    expect(s.consultasTalleres[0].accesoHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(s)).not.toContain(respuesta.body.acceso);
    expect(JSON.stringify(s.auditoria)).not.toContain('materiales');
    const publico = await request(app).get('/api/v1/publico/contenido');
    expect(JSON.stringify(publico.body)).not.toMatch(/materiales|accesoHash|participante@example/);
  });
  it.each([undefined, ''])(
    'emite folio y copia para una consulta sin pregunta (%j)',
    async (mensaje) => {
      const correos = [];
      enviarReciboConsulta = crearCorreoConsultas({
        almacen,
        origenPublico: origen,
        enviarCorreo: async (correo) => {
          correos.push(correo);
          return { modo: 'smtp' };
        },
      });
      const respuesta = await preguntar({ mensaje });
      expect(respuesta.status).toBe(201);
      expect(respuesta.body.folio).toMatch(/^CT-/);
      expect((await seguimiento(respuesta.body)).body).toMatchObject({
        mensaje: '',
        estado: 'pendiente',
      });
      expect(correos).toHaveLength(1);
      expect(correos[0].texto).toContain('Sin mensaje inicial.');
      expect(correos[0].html).toContain('Consulta tu estado');
    },
  );
  it('permite responder dentro del panel y consultar la respuesta solo con el enlace privado correcto', async () => {
    const acceso = (await preguntar()).body;
    const lista = await api('responsable', 'get', `/talleres/${id}/consultas`);
    expect(lista.status).toBe(200);
    expect(JSON.stringify(lista.body)).not.toContain('accesoHash');
    const consulta = lista.body[0];
    const respuesta = await api(
      'responsable',
      'post',
      `/consultas-talleres/${consulta.id}/respuestas`,
      { texto: 'Trae una libreta.\nEl material se proporciona en el taller.', version: 1 },
    );
    expect(respuesta.status).toBe(200);
    const lectura = await seguimiento(acceso);
    expect(lectura.status).toBe(200);
    expect(lectura.headers['cache-control']).toBe('no-store');
    expect(lectura.body).toMatchObject({
      estado: 'respondida',
      respuestas: [
        {
          texto: 'Trae una libreta.\nEl material se proporciona en el taller.',
          momento: expect.any(String),
        },
      ],
    });
    expect(lectura.body.correo).toBeUndefined();
    expect(lectura.body.accesoHash).toBeUndefined();
    expect((await seguimiento({ folio: acceso.folio })).status).toBe(404);
    expect(
      (await seguimiento({ ...acceso, acceso: randomBytes(32).toString('base64url') })).status,
    ).toBe(404);
    expect((await seguimiento({ ...acceso, folio: 'CT-2026-99999999' })).status).toBe(404);
  });
  it('notifica una decisión sin nota por correo y conserva ambos accesos al mismo folio', async () => {
    const recibo = (await preguntar()).body;
    const c = (await almacen.leer()).consultasTalleres[0];
    const ruta = `/consultas-talleres/${c.id}/respuestas`;
    const correos = [];
    enviarReciboConsulta = crearCorreoConsultas({
      almacen,
      origenPublico: origen,
      secreto: randomBytes(48).toString('hex'),
      enviarCorreo: async (correo) => {
        correos.push(correo);
        if (correos.length > 1) throw new Error('Proveedor no disponible');
        return { modo: 'smtp' };
      },
    });
    const aceptada = await api('responsable', 'post', ruta, { decision: 'aceptar', version: 1 });
    expect(aceptada.status).toBe(200);
    expect(aceptada.body).toMatchObject({ estado: 'aceptada', correoRespuesta: 'enviado' });
    expect(aceptada.body.accesoRespuestaHash).toBeUndefined();
    expect(correos[0].texto).toContain('El Módulo aceptó tu solicitud');
    expect(correos[0].html).toContain('Consulta tu estado');
    const enlace = new URL(correos[0].texto.split('\n').find((linea) => linea.startsWith(origen)));
    const parametros = new URLSearchParams(enlace.hash.slice(1));
    const aviso = { folio: parametros.get('consulta-taller'), acceso: parametros.get('acceso') };
    expect(aviso.folio).toBe(recibo.folio);
    expect(aviso.acceso).not.toBe(recibo.acceso);
    expect((await seguimiento(recibo)).body.estado).toBe('aceptada');
    expect((await seguimiento(aviso)).body.estado).toBe('aceptada');
    expect(
      (await api('responsable', 'post', ruta, { decision: 'aceptar', version: 2 })).status,
    ).toBe(409);
    expect(correos).toHaveLength(1);
    const rechazada = await api('responsable', 'post', ruta, {
      decision: 'rechazar',
      texto: 'Acude a la próxima convocatoria.',
      version: 2,
    });
    expect(rechazada.body).toMatchObject({ estado: 'rechazada', correoRespuesta: 'fallido' });
    expect((await seguimiento(aviso)).body.respuestas.at(-1).texto).toContain(
      'Acude a la próxima convocatoria.',
    );
    const estado = await almacen.leer();
    expect(estado.consultasTalleres[0].correoConfirmacion).toEqual(c.correoConfirmacion);
    expect(JSON.stringify(estado)).not.toContain(aviso.acceso);
    expect(
      (await api('responsable', 'get', '/cms/solicitudes')).body.consultas[0].accesoRespuestaHash,
    ).toBeUndefined();
  });
  it('bloquea consultas duplicadas normalizadas sin generar otro folio ni enviar otra copia', async () => {
    const primera = await preguntar();
    const segunda = await preguntar({
      correo: ' PARTICIPANTE@EXAMPLE.TEST ',
      mensaje: 'Otra pregunta',
    });
    expect(primera.status).toBe(201);
    expect(segunda.status).toBe(409);
    expect(segunda.body.error).toBe('CONSULTA_DUPLICADA');
    expect(segunda.body.acceso).toBeUndefined();
    expect(segunda.body.folio).toBeUndefined();
    const s = await almacen.leer();
    expect(s.consultasTalleres).toHaveLength(1);
    expect(s.consecutivoConsultaTaller).toBe(1);
  });
  it('cancela y reabre una consulta con motivo, bloquea mensajes y conserva su conversación privada', async () => {
    const recibo = (await preguntar()).body;
    const c = (await almacen.leer()).consultasTalleres[0];
    const ruta = `/consultas-talleres/${c.id}`;
    await api('responsable', 'post', `${ruta}/respuestas`, {
      texto: 'Material incluido.',
      version: 1,
    });
    const cancelar = { accion: 'cancelar', motivo: 'Solicitud duplicada histórica', version: 2 };
    expect((await api('editor', 'post', `${ruta}/acciones`, cancelar)).status).toBe(403);
    expect(
      (await api('admin', 'post', `${ruta}/acciones`, { ...cancelar, version: 1 })).status,
    ).toBe(409);
    expect(
      (await api('admin', 'post', `${ruta}/acciones`, { ...cancelar, motivo: '' })).status,
    ).toBe(422);
    expect((await api('admin', 'post', `${ruta}/acciones`, cancelar)).body.estado).toBe(
      'cancelada',
    );
    const cancelada = await seguimiento(recibo);
    expect(cancelada.body).toMatchObject({
      folio: recibo.folio,
      estado: 'cancelada',
      respuestas: [{ texto: 'Material incluido.' }],
    });
    expect(cancelada.body.historial.at(-1)).toMatchObject({
      accion: 'CANCELAR_SOLICITUD',
      motivo: cancelar.motivo,
      origen: 'Personal del Módulo',
    });
    expect(JSON.stringify(cancelada.body)).not.toContain('usuarioId');
    const mensaje = await request(app)
      .post('/api/v1/publico/consultas-talleres/mensajes')
      .set('Origin', origen)
      .send({ ...recibo, version: 3, texto: 'Otro mensaje' });
    expect(mensaje.body.error).toBe('SOLICITUD_CANCELADA');
    expect(
      (
        await api('responsable', 'post', `${ruta}/respuestas`, {
          texto: 'Otra respuesta',
          version: 3,
        })
      ).body.error,
    ).toBe('SOLICITUD_CANCELADA');
    const reabierta = await api('responsable', 'post', `${ruta}/acciones`, {
      accion: 'reabrir',
      motivo: 'Atención retomada',
      version: 3,
    });
    expect(reabierta.body).toMatchObject({ folio: recibo.folio, estado: 'pendiente' });
    expect((await seguimiento(recibo)).body.respuestas).toHaveLength(1);
    expect((await almacen.leer()).inscripciones).toHaveLength(0);
  });
  it('conserva solicitudes antiguas de servicio social y habilita su acceso por correo sin exponer la clave al panel', async () => {
    const legado = {
      id: randomUUID(),
      nombre: 'Persona anterior',
      correo: 'legado@example.test',
      mensaje: 'Solicitud anterior',
      versionAviso: 'anterior',
      momento: '2026-09-01T18:00:00.000Z',
    };
    await almacen.cambiar((s) => {
      legado.programaId = s.entradas.find((e) => e.tipo === 'programa').id;
      s.intereses.push(legado);
    });
    const anterior = (await almacen.leer()).intereses[0];
    expect(anterior).toMatchObject({ ...legado, folio: 'SS-2026-00000001', version: 1 });
    const ruta = `/cms/intereses/${legado.id}/seguimiento`;
    expect((await api('editor', 'post', ruta, { version: 1 })).status).toBe(403);
    expect((await api('admin', 'post', ruta, { version: 1 })).body).toEqual({
      correo: 'no_disponible',
    });
    expect((await almacen.leer()).intereses[0].accesoHash).toBeUndefined();
    enviarReciboConsulta = crearCorreoConsultas({
      almacen,
      origenPublico: origen,
      enviarCorreo: configurarCorreo(carpeta, { CORREO_MODO: 'archivo', NODE_ENV: 'test' }),
    });
    const activada = await api('admin', 'post', ruta, { version: 2 });
    expect(activada.body).toEqual({ correo: 'archivo' });
    const archivo = (await readdir(join(carpeta, 'correos')))[0];
    const copia = JSON.parse(await readFile(join(carpeta, 'correos', archivo), 'utf8'));
    expect(copia.para).toBe(legado.correo);
    expect(copia.html).toContain('Programa:');
    const enlace = new URL(copia.texto.split('\n').find((linea) => linea.startsWith(origen)));
    const parametros = new URLSearchParams(enlace.hash.slice(1));
    const consulta = await request(app)
      .post('/api/v1/publico/servicio-social/consultar')
      .set('Origin', origen)
      .send({ folio: parametros.get('servicio-social'), acceso: parametros.get('acceso') });
    expect(consulta.body).toMatchObject({
      folio: anterior.folio,
      mensaje: legado.mensaje,
      creadoEn: legado.momento,
    });
    expect((await api('admin', 'post', ruta, { version: 3 })).body.error).toBe(
      'SEGUIMIENTO_HABILITADO',
    );
    expect(JSON.stringify((await api('admin', 'get', '/cms/solicitudes')).body)).not.toContain(
      'accesoHash',
    );
  });
  it('continúa una consulta con el mismo folio y reabre su atención sin revelar el acceso', async () => {
    const recibo = (await preguntar()).body;
    const c = (await almacen.leer()).consultasTalleres[0];
    await api('admin', 'post', `/consultas-talleres/${c.id}/respuestas`, {
      texto: 'Material incluido.',
      version: 1,
    });
    const enviar = (datos) =>
      request(app)
        .post('/api/v1/publico/consultas-talleres/mensajes')
        .set('Origin', origen)
        .send(datos);
    expect(
      (
        await enviar({
          ...recibo,
          acceso: randomBytes(32).toString('base64url'),
          texto: 'Otra pregunta',
          version: 2,
        })
      ).status,
    ).toBe(404);
    expect((await enviar({ ...recibo, texto: '¿A qué hora comienza?', version: 1 })).status).toBe(
      409,
    );
    const seguimientoNuevo = await enviar({
      ...recibo,
      texto: '¿A qué hora comienza?',
      version: 2,
    });
    expect(seguimientoNuevo.status).toBe(200);
    expect(seguimientoNuevo.body).toMatchObject({
      folio: recibo.folio,
      estado: 'pendiente',
      seguimientos: [{ texto: '¿A qué hora comienza?', momento: expect.any(String) }],
    });
    expect((await almacen.leer()).consultasTalleres).toHaveLength(1);
    expect(JSON.stringify(seguimientoNuevo.body)).not.toMatch(/accesoHash|participante@example/);
  });
  it('permite al participante consultar, cancelar y reactivar su inscripción con historial y el mismo folio', async () => {
    const recibo = (await inscribir()).body;
    const leer = (datos) =>
      request(app)
        .post('/api/v1/publico/inscripciones/consultar')
        .set('Origin', origen)
        .send(datos);
    const gestionar = (datos) =>
      request(app).post('/api/v1/publico/inscripciones/acciones').set('Origin', origen).send(datos);
    expect((await leer({ folio: recibo.folio })).status).toBe(404);
    expect((await leer({ ...recibo, acceso: randomBytes(32).toString('base64url') })).status).toBe(
      404,
    );
    const lectura = await leer(recibo);
    expect(lectura.status).toBe(200);
    expect(lectura.headers['cache-control']).toBe('no-store');
    expect(lectura.body).toMatchObject({
      nombre: 'María López',
      correo: 'participante@example.test',
      puedeCancelar: true,
    });
    expect(JSON.stringify(lectura.body)).not.toMatch(/usuarioId|accesoHash/);
    const cancelar = await gestionar({
      ...recibo,
      accion: 'cancelar',
      motivo: 'Cambio de horario',
      version: 1,
    });
    expect(cancelar.status).toBe(200);
    expect(cancelar.body.estado).toBe('cancelada');
    expect(proyectarTaller(await almacen.leer(), tallerPrueba()).inscripcion.disponibles).toBe(1);
    expect(
      (await gestionar({ ...recibo, accion: 'reactivar', motivo: 'Puedo asistir', version: 2 }))
        .status,
    ).toBe(422);
    const reactivar = await gestionar({
      ...recibo,
      accion: 'reactivar',
      motivo: 'Puedo asistir',
      version: 2,
      aceptoAviso: true,
      versionAviso: 'sintetico-v1',
    });
    expect(reactivar.status).toBe(200);
    expect(reactivar.body).toMatchObject({ folio: recibo.folio, estado: 'confirmada' });
    expect(reactivar.body.historial.map((h) => h.accion)).toEqual([
      'INSCRIBIR',
      'cancelar',
      'reactivar',
    ]);
    expect(reactivar.body.historial[1]).toMatchObject({
      motivo: 'Cambio de horario',
      origen: 'Participante',
    });
    expect(
      (await gestionar({ ...recibo, accion: 'asistencia', motivo: 'Intento propio', version: 3 }))
        .status,
    ).toBe(403);
    const i = (await almacen.leer()).inscripciones[0];
    await api('responsable', 'post', `/inscripciones/${i.id}/acciones`, {
      accion: 'asistencia',
      motivo: 'Verificada en sede',
      version: 3,
    });
    const final = await leer(recibo);
    expect(final.body).toMatchObject({ estado: 'asistio', puedeCancelar: false });
    expect(final.body.historial.at(-1)).toMatchObject({
      accion: 'asistencia',
      origen: 'Personal del Módulo',
      motivo: 'Verificada en sede',
    });
    expect((await almacen.leer()).inscripciones).toHaveLength(1);
  });
  it('rechaza reactivaciones propias sin cupo, fuera de periodo o con versión obsoleta', async () => {
    const recibo = (await inscribir()).body;
    const gestionar = (datos) =>
      request(app).post('/api/v1/publico/inscripciones/acciones').set('Origin', origen).send(datos);
    await gestionar({ ...recibo, accion: 'cancelar', motivo: 'Cambio', version: 1 });
    await inscribir(participante('otra@example.test'));
    const accion = {
      ...recibo,
      accion: 'reactivar',
      motivo: 'Regresar',
      version: 2,
      aceptoAviso: true,
      versionAviso: 'sintetico-v1',
    };
    expect((await gestionar(accion)).body.error).toBe('CUPO_AGOTADO');
    await almacen.cambiar((s) => {
      s.inscripciones[1].estado = 'cancelada';
    });
    expect((await gestionar({ ...accion, version: 1 })).body.error).toBe('VERSION_DESACTUALIZADA');
    await almacen.cambiar((s) => {
      s.entradas.find((e) => e.id === id).inscripcion.cierre = '2021-01-01T00:00:00.000Z';
    });
    expect((await gestionar(accion)).body.error).toBe('INSCRIPCION_CERRADA');
    expect((await almacen.leer()).inscripciones[0].estado).toBe('cancelada');
  });
  it('reúne consultas, participantes y servicio social en el panel solo para responsable y administrador', async () => {
    await preguntar();
    await inscribir();
    await almacen.cambiar((s) => {
      s.intereses.push({
        id: randomUUID(),
        nombre: 'Interés de prueba',
        correo: 'social@example.test',
      });
    });
    await request(app).get('/api/v1/cms/solicitudes').expect(401);
    for (const rol of ['editor', 'operador'])
      expect((await api(rol, 'get', '/cms/solicitudes')).status).toBe(403);
    for (const rol of ['admin', 'responsable']) {
      const lista = await api(rol, 'get', '/cms/solicitudes');
      expect(lista.status).toBe(200);
      expect(lista.body.consultas).toHaveLength(1);
      expect(lista.body.inscripciones).toHaveLength(1);
      expect(lista.body.intereses).toHaveLength(1);
      expect(JSON.stringify(lista.body)).not.toContain('accesoHash');
    }
  });
  it('genera el respaldo de inscripción con su propio enlace privado sin confundirlo con una consulta', async () => {
    const mensajes = [];
    enviarReciboConsulta = crearCorreoConsultas({
      almacen,
      origenPublico: origen,
      enviarCorreo: async (m) => {
        mensajes.push(m);
        return { modo: 'smtp' };
      },
    });
    const recibo = await inscribir();
    expect(recibo.body.correo).toBe('enviado');
    expect(mensajes).toHaveLength(1);
    expect(mensajes[0].texto).toContain(
      `#inscripcion-taller=${recibo.body.folio}&acceso=${recibo.body.acceso}`,
    );
    expect(mensajes[0].html).toContain('Inscripción confirmada');
    const duplicada = await inscribir();
    expect(duplicada.status).toBe(409);
    expect(mensajes).toHaveLength(1);
  });
  it('envía una copia con pregunta y botón privado desde el origen configurado y escapa el HTML', async () => {
    const correos = [];
    enviarReciboConsulta = crearCorreoConsultas({
      almacen,
      origenPublico: 'https://portal.example.test',
      produccion: true,
      enviarCorreo: async (correo) => {
        correos.push(correo);
        return { modo: 'smtp' };
      },
    });
    expect((await preguntar({ aceptoAviso: false })).status).toBe(422);
    expect(correos).toHaveLength(0);
    const resultado = await preguntar({
      nombre: 'Ana "Luz" & José',
      correo: ' PERSONA@EXAMPLE.TEST ',
      mensaje: '¿Incluye material & herramientas?',
    });
    expect(resultado.status).toBe(201);
    expect(resultado.body.correo).toBe('enviado');
    expect(correos).toHaveLength(1);
    const correo = correos[0];
    expect(correo.para).toBe('persona@example.test');
    expect(correo.texto).toContain('¿Incluye material & herramientas?');
    expect(correo.html).toContain('Ana &quot;Luz&quot; &amp; José');
    expect(correo.html).toContain('¿Incluye material &amp; herramientas?');
    expect(correo.html).toContain('>Consulta tu estado</a>');
    const enlace = new URL(correo.texto.split('\n').find((linea) => linea.startsWith('https://')));
    expect(enlace.origin).toBe('https://portal.example.test');
    const datos = new URLSearchParams(enlace.hash.slice(1));
    expect(datos.get('acceso')).toBe(resultado.body.acceso);
    expect(
      (await seguimiento({ folio: datos.get('consulta-taller'), acceso: datos.get('acceso') }))
        .status,
    ).toBe(200);
    const s = await new AlmacenCmsArchivo(almacen.archivo).leer();
    expect(s.consultasTalleres[0].correoConfirmacion.estado).toBe('enviado');
    expect(JSON.stringify(s)).not.toContain(resultado.body.acceso);
    expect(JSON.stringify(s.auditoria)).not.toContain('persona@example');
  });
  it('conserva la consulta y su acceso si falla el envío, sin filtrar errores del proveedor', async () => {
    enviarReciboConsulta = crearCorreoConsultas({
      almacen,
      origenPublico: origen,
      enviarCorreo: async () => {
        throw new Error('detalle privado del proveedor');
      },
    });
    const resultado = await preguntar();
    expect(resultado.status).toBe(201);
    expect(resultado.body.correo).toBe('fallido');
    expect((await seguimiento(resultado.body)).status).toBe(200);
    const s = await almacen.leer();
    expect(s.consultasTalleres).toHaveLength(1);
    expect(s.consultasTalleres[0].correoConfirmacion.estado).toBe('fallido');
    expect(JSON.stringify(s) + JSON.stringify(resultado.body)).not.toContain('detalle privado');
  });
  it('distingue el buzón de archivos del envío real y conserva ambas versiones del mensaje', async () => {
    enviarReciboConsulta = crearCorreoConsultas({
      almacen,
      origenPublico: origen,
      enviarCorreo: configurarCorreo(carpeta, { CORREO_MODO: 'archivo', NODE_ENV: 'test' }),
    });
    const resultado = await preguntar();
    expect(resultado.status).toBe(201);
    expect(resultado.body.correo).toBe('archivo');
    const archivos = await readdir(join(carpeta, 'correos'));
    expect(archivos).toHaveLength(1);
    const copia = JSON.parse(await readFile(join(carpeta, 'correos', archivos[0]), 'utf8'));
    expect(copia.texto).toContain(resultado.body.acceso);
    expect(copia.html).toContain('Consulta tu estado');
    expect(copia.para).toBe('participante@example.test');
    expect((await almacen.leer()).consultasTalleres[0].correoConfirmacion.estado).toBe('archivo');
  });
  it('rechaza orígenes inseguros o con rutas para los enlaces enviados por correo', () => {
    for (const origenPublico of [
      'http://ajeno.example.test',
      'https://example.test/ruta',
      'https://usuario:clave@example.test',
    ])
      expect(() => crearCorreoConsultas({ almacen, origenPublico })).toThrow(
        'PORTAL_ORIGEN_PUBLICO',
      );
    expect(() =>
      crearCorreoConsultas({ almacen, origenPublico: origen, produccion: true }),
    ).toThrow('HTTPS');
  });
  it('protege consultas y respuestas de visitantes y roles sin permiso, y rechaza cambios obsoletos', async () => {
    await preguntar();
    const c = (await almacen.leer()).consultasTalleres[0];
    await request(app).get(`/api/v1/talleres/${id}/consultas`).expect(401);
    for (const rol of ['editor', 'operador']) {
      expect((await api(rol, 'get', `/talleres/${id}/consultas`)).status).toBe(403);
      expect(
        (
          await api(rol, 'post', `/consultas-talleres/${c.id}/respuestas`, {
            texto: 'Respuesta',
            version: 1,
          })
        ).status,
      ).toBe(403);
    }
    expect(
      (
        await api('admin', 'post', `/consultas-talleres/${c.id}/respuestas`, {
          texto: '<script>texto</script>',
          version: 1,
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await api('admin', 'post', `/consultas-talleres/${c.id}/respuestas`, {
          texto: 'Respuesta válida',
          version: 1,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await api('admin', 'post', `/consultas-talleres/${c.id}/respuestas`, {
          texto: 'Otra respuesta',
          version: 1,
        })
      ).body.error,
    ).toBe('VERSION_DESACTUALIZADA');
    expect((await api('admin', 'delete', `/cms/entradas/${id}`, { version: 1 })).body.error).toBe(
      'TALLER_CON_CONSULTAS',
    );
  });
  it('exige aviso y consentimiento vigente para consultas y bloquea talleres no publicados', async () => {
    expect((await preguntar({ aceptoAviso: false })).status).toBe(422);
    expect((await preguntar({ versionAviso: 'obsoleto' })).status).toBe(422);
    await almacen.cambiar((s) => {
      s.entradas.find((e) => e.id === id).publicado = null;
    });
    expect((await preguntar()).status).toBe(404);
    await almacen.cambiar((s) => {
      const t = s.entradas.find((e) => e.id === id);
      t.publicado = t.borrador;
      s.avisoTalleres = null;
    });
    expect((await preguntar()).body.error).toBe('AVISO_PENDIENTE');
    expect((await almacen.leer()).consultasTalleres).toHaveLength(0);
  });
  it('limita consultas por IP y rechaza orígenes ajenos sin almacenar datos', async () => {
    await request(app)
      .post(`/api/v1/publico/talleres/${id}/consultas`)
      .set('Origin', 'https://ajeno.example.test')
      .send(participante())
      .expect(403);
    for (let n = 0; n < 5; n++)
      expect((await preguntar({ mensaje: '<inválido>' })).status).toBe(422);
    expect((await preguntar()).status).toBe(429);
    expect((await almacen.leer()).consultasTalleres).toHaveLength(0);
  });
  it('conserva versiones de avisos y rechaza reutilizarlas con otra URL', async () => {
    await configurarAvisoTalleres(almacen, {
      AVISO_TALLERES_URL: 'https://example.test/v1',
      AVISO_TALLERES_VERSION: 'v1',
    });
    await expect(
      configurarAvisoTalleres(almacen, {
        AVISO_TALLERES_URL: 'https://example.test/otro',
        AVISO_TALLERES_VERSION: 'v1',
      }),
    ).rejects.toThrow('inmutable');
    await configurarAvisoTalleres(almacen, {});
    expect((await almacen.leer()).avisosTalleres).toHaveLength(1);
    await expect(
      configurarAvisoTalleres(almacen, {
        AVISO_TALLERES_URL: 'http://example.test/v2',
        AVISO_TALLERES_VERSION: 'v2',
      }),
    ).rejects.toThrow('HTTPS');
  });
  it('exige motivo al cambiar las fechas publicadas aunque se despublique primero', async () => {
    expect(
      (await api('responsable', 'post', `/cms/entradas/${id}/despublicar`, { version: 1 })).status,
    ).toBe(200);
    const t = (await almacen.leer()).entradas.find((e) => e.id === id);
    expect(
      (
        await api('editor', 'put', `/cms/entradas/${id}`, {
          version: 2,
          datos: { ...t.borrador, inicio: '2099-11-09' },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await api('responsable', 'post', `/cms/entradas/${id}/publicar`, {
          version: 3,
          confirmarRevision: true,
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await api('responsable', 'post', `/cms/entradas/${id}/publicar`, {
          version: 3,
          confirmarRevision: true,
          motivo: 'Cambio autorizado de fecha',
        })
      ).status,
    ).toBe(200);
    expect(
      (await almacen.leer()).entradas.find((e) => e.id === id).historialOperativo[0],
    ).toMatchObject({ anterior: { inicio: '2099-11-10' }, motivo: 'Cambio autorizado de fecha' });
  });
  it('la asistencia conserva la plaza y las acciones rechazan versiones antiguas', async () => {
    await inscribir();
    const i = (await almacen.leer()).inscripciones[0];
    expect(
      (
        await api('responsable', 'post', `/inscripciones/${i.id}/acciones`, {
          accion: 'asistencia',
          motivo: 'Asistencia verificada',
          version: 1,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await api('responsable', 'post', `/inscripciones/${i.id}/acciones`, {
          accion: 'cancelar',
          motivo: 'Prueba obsoleta',
          version: 1,
        })
      ).body.error,
    ).toBe('VERSION_DESACTUALIZADA');
    expect((await inscribir(participante('otro@example.test'))).body.error).toBe('CUPO_AGOTADO');
  });
});
