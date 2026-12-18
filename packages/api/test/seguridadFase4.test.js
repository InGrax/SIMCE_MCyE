import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeJwt, SignJWT } from 'jose';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { crearAplicacion } from '../src/app.js';
import { crearAlmacenCatalogo } from '../src/catalogo/almacen.js';
import { AlmacenCmsArchivo } from '../src/cms/almacen.js';
import { crearAutenticacion, hashClave } from '../src/cms/autenticacion.js';
import { crearRutasCms } from '../src/cms/rutas.js';
import { crearAlmacenOperacion } from '../src/operacion/almacen.js';
import { crearServicioOperacion } from '../src/operacion/servicio.js';
import { crearAccesoPrivado } from '../src/talleres/accesoPrivado.js';

const origen = 'https://panel.example.test';
it('distingue las direcciones normalizadas por Nginx y solo confía en el último salto', () => {
  vi.stubEnv('TRUST_PROXY_HOPS', '1');
  try {
    const app = crearAplicacion();
    function direccion(cabecera) {
      const req = Object.create(app.request);
      req.socket = { remoteAddress: '192.0.2.5' };
      req.headers = { 'x-forwarded-for': cabecera };
      return req.ip;
    }
    const clientes = ['192.0.2.11', '192.0.2.12'];
    const frontal = '198.51.100.7';
    expect(clientes.map((ip) => direccion(ip + ', ' + frontal))).toEqual([frontal, frontal]);
    expect(clientes.map(direccion)).toEqual(clientes);
    expect(direccion('203.0.113.8, ' + clientes[0])).toBe(clientes[0]);
  } finally {
    vi.unstubAllEnvs();
  }
});
const clave = randomBytes(24).toString('hex');
let hash;
beforeAll(async () => {
  hash = await hashClave(clave);
});

describe('seguridad de Fase 4', () => {
  let carpeta, almacen, app, secreto, operacion;
  const sesiones = {};
  beforeEach(async () => {
    carpeta = await mkdtemp(join(tmpdir(), 'simce-seguridad-'));
    almacen = new AlmacenCmsArchivo(join(carpeta, 'estado.json'));
    await almacen.cambiar((s) => {
      s.usuarios = ['editor', 'operador', 'responsable', 'admin'].map((rol) => ({
        id: randomUUID(),
        correo: `${rol}@example.test`,
        rol,
        hash,
        activo: true,
        debeCambiar: false,
      }));
    });
    secreto = randomBytes(48).toString('hex');
    const auth = await crearAutenticacion({ almacen, secreto, origenes: [origen], segura: true });
    const catalogo = crearAlmacenCatalogo(almacen);
    operacion = crearServicioOperacion(crearAlmacenOperacion(almacen, catalogo));
    const rutas = crearRutasCms({ almacen, auth, catalogo, operacion });
    app = crearAplicacion({ cms: { rutas, auth, carpetaPortal: carpeta, carpetaPanel: carpeta } });
    for (const rol of ['editor', 'operador', 'responsable', 'admin']) {
      sesiones[rol] = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', origen)
        .send({ correo: `${rol}@example.test`, clave })
        .expect(200);
    }
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    if (carpeta?.startsWith(join(tmpdir(), 'simce-seguridad-')))
      await rm(carpeta, { recursive: true, force: true });
  });
  const api = (rol, metodo, ruta) => {
    const peticion = request(app)[metodo](`/api/v1${ruta}`);
    return peticion.set('Origin', origen).auth(sesiones[rol].body.token, { type: 'bearer' });
  };
  const comando = (rol, tipo = 'CREAR_LOTE') => ({
    tipo,
    operacionUuid: randomUUID(),
    agregadoId: randomUUID(),
    autorUuid: sesiones[rol].body.usuario.id,
    dispositivoUuid: randomUUID(),
    secuencia: 1,
    versionBase: 0,
    ocurridaEn: new Date().toISOString(),
    payload: {},
  });

  it.each([
    ['editor', 'get', '/remisiones'],
    ['editor', 'get', '/operacion/inventario'],
    ['editor', 'get', '/sync/pull'],
    ['editor', 'post', '/sync/push'],
    ['editor', 'post', '/cms/entradas/id/publicar'],
    ['editor', 'delete', '/cms/entradas/id'],
    ['operador', 'post', '/productos/id/precios'],
    ['operador', 'post', '/productos'],
    ['operador', 'patch', '/productos/id'],
    ['operador', 'post', '/catalogos-operativos/lineas'],
    ['operador', 'patch', '/catalogos-operativos/lineas/id'],
    ['operador', 'get', '/reportes/existencias'],
    ['editor', 'get', '/talleres/id/inscripciones'],
    ['operador', 'get', '/talleres/id/inscripciones'],
  ])('SEC-01/02/04/05/16: deniega %s %s %s sin modificar el estado', async (rol, metodo, ruta) => {
    const antes = await almacen.leer();
    const r = await api(rol, metodo, ruta)
      .send({ operaciones: [comando(rol)] })
      .expect(403);
    expect(r.body.error).toBe('SIN_PERMISO');
    expect(await almacen.leer()).toEqual(antes);
  });

  it('SEC-04: protege listas y exportaciones sin sesión', async () => {
    for (const formato of ['', '?formato=csv', '?formato=pdf']) {
      const r = await request(app)
        .get(`/api/v1/talleres/${randomUUID()}/inscripciones${formato}`)
        .expect(401);
      expect(r.body).toEqual({
        error: 'NO_AUTENTICADO',
        mensaje: 'Inicia sesión para continuar.',
        detalles: {},
      });
    }
  });

  it('SEC-11: rechaza un JWT vencido aunque la familia siga activa', async () => {
    const payload = decodeJwt(sesiones.admin.body.token);
    const token = await new SignJWT({ ...payload, exp: Math.floor(Date.now() / 1000) - 1 })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode(secreto));
    const r = await request(app).get('/api/v1/auth/yo').auth(token, { type: 'bearer' }).expect(401);
    expect(r.body.error).toBe('NO_AUTENTICADO');
    await api('admin', 'get', '/auth/yo').expect(200);
  });

  it('CP-27: aplica el rol vigente a una cola capturada antes del cambio', async () => {
    const pendiente = comando('operador');
    await almacen.cambiar((s) => {
      s.usuarios.find((u) => u.rol === 'operador').rol = 'editor';
    });
    const antes = await almacen.leer();
    const r = await api('operador', 'post', '/sync/push')
      .send({ operaciones: [pendiente] })
      .expect(403);
    expect(r.body.error).toBe('SIN_PERMISO');
    expect(await almacen.leer()).toEqual(antes);
    // El token conserva el rol anterior, pero la autorización consulta el servidor.
    expect(decodeJwt(sesiones.operador.body.token).rol).toBe('operador');
  });

  it('deniega una cuenta desactivada y un rol no reconocido con tokens aún vigentes', async () => {
    await almacen.cambiar((s) => {
      s.usuarios.find((u) => u.rol === 'admin').activo = false;
      s.usuarios.find((u) => u.rol === 'operador').rol = 'desconocido';
    });
    await api('admin', 'get', '/cms/entradas').expect(401);
    await api('operador', 'get', '/operacion/inventario').expect(403);
    await request(app)
      .post('/api/v1/auth/refrescar')
      .set('Origin', origen)
      .set('Cookie', sesiones.admin.headers['set-cookie'][0].split(';')[0])
      .expect(401);
  });

  it('SEC-12: rechaza refresco y cierre de otro origen sin revocar la sesión', async () => {
    const cookie = sesiones.admin.headers['set-cookie'][0];
    expect(cookie).toContain('; Secure');
    expect(cookie).toContain('; HttpOnly');
    expect(cookie).toContain('; SameSite=Strict');
    expect(cookie).toContain('Path=/api/v1/auth;');
    const antes = await almacen.leer();
    for (const ruta of ['refrescar', 'salir']) {
      const r = await request(app)
        .post(`/api/v1/auth/${ruta}`)
        .set('Origin', 'https://ajeno.example.test')
        .set('Cookie', cookie.split(';')[0])
        .expect(403);
      expect(r.headers['access-control-allow-origin']).toBeUndefined();
      expect(r.body.error).toBe('ORIGEN_NO_PERMITIDO');
    }
    expect(await almacen.leer()).toEqual(antes);
    await api('admin', 'get', '/auth/yo').expect(200);
  });

  it('rechaza atribuir una operación a otra cuenta sin crear movimientos ni recibos', async () => {
    const antes = await operacion.datos();
    const r = await api('operador', 'post', '/sync/push')
      .send({ operaciones: [comando('admin')] })
      .expect(207);
    expect(r.body.resultados[0]).toMatchObject({ estado: 'RECHAZADA', codigo: 'SIN_PERMISO' });
    expect(await operacion.datos()).toEqual(antes);
    expect((await almacen.leer()).operacion?.recibos ?? {}).toEqual({});
  });

  it('SEC-15: oculta mensaje interno y traza al fallar en producción', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fallida = crearAplicacion({
      repositorio: {
        verificarConexion() {
          throw new Error('Fallo privado en /servidor/credenciales');
        },
      },
    });
    const r = await request(fallida).get('/api/v1/salud/listo').expect(500);
    expect(r.body).toEqual({ error: 'ERROR_INTERNO', mensaje: 'Ocurrió un error no controlado.' });
    expect(r.text).not.toMatch(/stack|credenciales|servidor/);
    expect(console.error).toHaveBeenCalledWith('ERROR_INTERNO', 'Error');
  });

  it('SEC-06: ignora parámetros que intentan publicar borradores', async () => {
    const privada = 'Borrador privado de seguridad';
    await api('editor', 'post', '/cms/entradas')
      .send({ tipo: 'aviso', datos: { nombre: privada } })
      .expect(201);
    for (const consulta of [
      'estado=borrador',
      'publicado=false',
      'estado=*&incluirPrivados=true',
    ]) {
      const r = await request(app).get(`/api/v1/publico/contenido?${consulta}`).expect(200);
      expect(r.text).not.toContain(privada);
      expect(r.body).not.toHaveProperty('usuarios');
    }
  });

  it('SEC-08: intercambiar claves y folios privados responde igual que un registro inexistente', async () => {
    const accesos = [crearAccesoPrivado(), crearAccesoPrivado()];
    const folios = ['INS-2026-00000001', 'INS-2026-00000002'];
    await almacen.cambiar((s) => {
      s.inscripciones.push(
        ...folios.map((folio, i) => ({
          folio,
          accesoHash: accesos[i].accesoHash,
          nombre: `Persona privada ${i}`,
        })),
      );
    });
    const consultar = (folio, acceso) =>
      request(app)
        .post('/api/v1/publico/inscripciones/consultar')
        .set('Origin', origen)
        .send({ folio, acceso });
    const ajena = await consultar(folios[0], accesos[1].acceso).expect(404);
    const inexistente = await consultar('INS-2026-99999999', accesos[1].acceso).expect(404);
    expect(ajena.body).toEqual(inexistente.body);
    expect(ajena.text).not.toContain('Persona privada');
  });

  it('SEC-13: rechaza ejecutables con tipo de imagen sin registrar medios', async () => {
    const antes = await almacen.leer();
    for (const contenido of [
      'MZ ejecutable sintético',
      '<svg onload="alert(1)"></svg>',
      '<?php echo 1; ?>',
    ]) {
      await api('editor', 'post', '/cms/medios')
        .set('Content-Type', 'image/png')
        .set('X-Imagen-Alt', 'Prueba')
        .send(Buffer.from(contenido))
        .expect(422);
    }
    expect((await almacen.leer()).medios).toEqual(antes.medios);
  });

  it('SEC-14: limita del sexto al décimo intento y permite volver a entrar tras el plazo', async () => {
    const inicio = Date.now();
    for (let intento = 1; intento <= 10; intento++) {
      const r = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', origen)
        .send({ correo: 'admin@example.test', clave: 'incorrecta' })
        .expect(intento <= 5 ? 401 : 429);
      expect(r.body.error).toBe(intento <= 5 ? 'CREDENCIALES_INVALIDAS' : 'LIMITE_TASA');
    }
    vi.spyOn(Date, 'now').mockReturnValue(inicio + 16 * 60_000);
    await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', origen)
      .send({ correo: 'admin@example.test', clave })
      .expect(200);
  });

  it('SEC-18: excluye personas y accesos privados de todas las páginas de réplica', async () => {
    const marca = 'dato-personal-sintetico@example.test';
    await almacen.cambiar((s) => {
      s.inscripciones.push({ correo: marca, accesoHash: 'hash-privado-sintetico' });
      s.intereses.push({ correo: marca, mensaje: 'Mensaje privado sintético' });
      s.operacion = {
        registros: { lotes: [], movimientos: [], remisiones: [], documentos: [] },
        recibos: {},
        conflictos: {},
        series: {},
        eventos: Array.from({ length: 105 }, (_, i) => ({ cursor: i + 1, cambios: [] })),
      };
    });
    let cursor = 0;
    let paginas = 0;
    let mas;
    do {
      const r = await api('operador', 'get', `/sync/pull?cursor=${cursor}`).expect(200);
      expect(r.text).not.toMatch(
        /dato-personal-sintetico|hash-privado-sintetico|Mensaje privado sintético/,
      );
      expect(r.body).not.toHaveProperty('inscripciones');
      expect(r.body).not.toHaveProperty('intereses');
      expect(r.body.cursor).toBeGreaterThan(cursor);
      cursor = r.body.cursor;
      mas = r.body.mas;
      paginas++;
      expect(paginas).toBeLessThanOrEqual(2);
    } while (mas);
    expect(cursor).toBe(105);
    expect(paginas).toBe(2);
  });
});
