import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearAplicacion } from '../src/app.js';
import { AlmacenCmsArchivo } from '../src/cms/almacen.js';
import { crearAutenticacion, hashClave } from '../src/cms/autenticacion.js';
import { crearRutasCms } from '../src/cms/rutas.js';
import { crearAlmacenOperacion } from '../src/operacion/almacen.js';
import { crearServicioOperacion } from '../src/operacion/servicio.js';
import { prepararEmision } from '../../../scripts/lib/prueba-recuperacion.mjs';
import { csvTabular } from '../src/formatos/csv.js';
import { validarContenido } from '../src/cms/contenido.js';

const todos = [null, 'editor', 'operador', 'responsable', 'admin'];
const editores = ['editor', 'responsable', 'admin'];
const operativos = ['operador', 'responsable', 'admin'];
const responsables = ['responsable', 'admin'];
const origen = 'https://panel.example.test';
// §3.2: cada variante de una acción usa la misma lista normativa, no una jerarquía de roles.
const matriz = [
  [
    'borradores de contenido y talleres',
    editores,
    [
      ['post', '/cms/entradas'],
      ['put', '/cms/entradas/:id'],
      ['post', '/cms/entradas/:id/restaurar/1'],
    ],
  ],
  [
    'publicar y despublicar contenido/talleres',
    responsables,
    [
      ['post', '/cms/entradas/:id/publicar'],
      ['post', '/cms/entradas/:id/despublicar'],
    ],
  ],
  ['eliminar contenido', responsables, [['delete', '/cms/entradas/:id']]],
  ['subir imágenes', editores, [['post', '/cms/medios']]],
  [
    'configurar y cerrar/cancelar talleres',
    responsables,
    [
      ['put', '/talleres/:id'],
      ['post', '/talleres/:id/acciones'],
    ],
  ],
  [
    'listar y exportar inscripciones',
    responsables,
    [
      ['get', '/talleres/:id/inscripciones'],
      ['get', '/talleres/:id/inscripciones?formato=csv'],
      ['get', '/talleres/:id/inscripciones?formato=pdf'],
    ],
  ],
  [
    'cancelar inscripción y marcar asistencia',
    responsables,
    [['post', '/inscripciones/:id/acciones']],
  ],
  [
    'crear, editar y desactivar productos',
    responsables,
    [
      ['post', '/productos'],
      ['patch', '/productos/:id'],
    ],
  ],
  ['registrar precios', responsables, [['post', '/productos/:id/precios']]],
  [
    'consultar histórico de precios',
    operativos,
    [
      ['get', '/productos/:id/precios'],
      ['get', '/productos/:id/precios/:id'],
    ],
  ],
  [
    'crear y editar destinos, especies y líneas',
    responsables,
    ['destinos', 'especies', 'lineas'].flatMap((tipo) => [
      ['post', `/catalogos-operativos/${tipo}`],
      ['patch', `/catalogos-operativos/${tipo}/:id`],
    ]),
  ],
  ['consultar remisiones', operativos, [['get', '/remisiones']]],
  ['generar y reimprimir PDF', operativos, [['get', '/operacion/documentos/:id/pdf']]],
  ['consultar existencias', operativos, [['get', '/operacion/inventario']]],
  [
    'consultar y exportar reportes/datos operativos',
    responsables,
    ['salidas', 'existencias', 'produccion', 'mermas', 'canceladas'].flatMap((tipo) =>
      ['json', 'csv', 'pdf'].map((formato) => ['get', `/reportes/${tipo}?formato=${formato}`]),
    ),
  ],
  ['exportar programación de báscula', responsables, [['get', '/productos/exportar-bascula']]],
  [
    'administrar usuarios y sesiones',
    ['admin'],
    [
      ['get', '/usuarios'],
      ['post', '/usuarios'],
      ['patch', '/usuarios/:id'],
      ['get', '/usuarios/:id/sesiones'],
      ['post', '/usuarios/:id/revocar-sesiones'],
    ],
  ],
  ['consultar auditoría', responsables, [['get', '/cms/auditoria']]],
  [
    'consultar atención privada',
    responsables,
    [
      ['get', '/cms/intereses'],
      ['get', '/cms/solicitudes'],
      ['get', '/talleres/:id/consultas'],
    ],
  ],
  [
    'sincronizar y escanear',
    operativos,
    [
      ['get', '/sync/pull'],
      ['post', '/sync/push'],
      ['post', '/escaneos/decodificar'],
    ],
  ],
];
describe('matriz completa de rutas locales de §3.2', () => {
  let carpeta, almacen, app, operacion, prueba, remision, lote;
  const sesiones = {};
  const fecha = '2026-11-14',
    momento = `${fecha}T18:00:00.000Z`;
  beforeAll(async () => {
    carpeta = await mkdtemp(join(tmpdir(), 'simce-matriz-'));
    almacen = new AlmacenCmsArchivo(join(carpeta, 'estado.json'));
    const clave = randomBytes(20).toString('hex'),
      hash = await hashClave(clave);
    await almacen.cambiar((s) => {
      s.usuarios = todos.filter(Boolean).map((rol) => ({
        id: randomUUID(),
        correo: `${rol}@example.test`,
        hash,
        rol,
        activo: true,
        debeCambiar: false,
      }));
    });
    prueba = await prepararEmision(almacen);
    operacion = crearServicioOperacion(
      crearAlmacenOperacion(almacen, prueba.catalogo),
      () => momento,
    );
    const auth = await crearAutenticacion({
      almacen,
      secreto: randomBytes(32).toString('hex'),
      origenes: [origen],
    });
    app = crearAplicacion({
      cms: {
        auth,
        rutas: crearRutasCms({
          almacen,
          auth,
          catalogo: prueba.catalogo,
          operacion,
          publicador: { publicar: async () => {} },
        }),
        carpetaPortal: carpeta,
        carpetaPanel: carpeta,
      },
    });
    for (const rol of todos.filter(Boolean))
      sesiones[rol] = (
        await request(app)
          .post('/api/v1/auth/login')
          .set('Origin', origen)
          .send({ correo: `${rol}@example.test`, clave })
          .expect(200)
      ).body;
    remision = (await prueba.cerrar(almacen)).remision;
    lote = comando('admin', 'CREAR_LOTE', {
      productoUuid: (await prueba.catalogo.leer()).productos[0].uuid,
      fecha: '2026-11-13',
      caducidad: '2026-11-20',
      gramos: 1000,
      piezas: 1,
      area: 'Prueba',
      responsable: 'Prueba',
    });
    expect((await operacion.procesar(lote, sesiones.admin.usuario)).estado).toBe('APLICADA');
  });
  afterAll(async () => {
    if (carpeta && resolve(carpeta).startsWith(join(resolve(tmpdir()), 'simce-matriz-')))
      await rm(carpeta, { recursive: true, force: true });
  });
  function api(rol, metodo, ruta) {
    const req = request(app)[metodo](`/api/v1${ruta}`).set('Origin', origen);
    return rol ? req.auth(sesiones[rol].token, { type: 'bearer' }) : req;
  }
  function comando(rol, tipo, payload = {}, extras = {}) {
    return {
      tipo,
      payload,
      autorUuid: sesiones[rol].usuario.id,
      operacionUuid: randomUUID(),
      agregadoId: randomUUID(),
      dispositivoUuid: randomUUID(),
      secuencia: 1,
      versionBase: 0,
      ocurridaEn: momento,
      ...extras,
    };
  }
  it.each(['catalogo', 'publicacion', 'lote', 'resolucion'])(
    'respeta la revocación antes de escribir en %s',
    async (caso) => {
      const original = almacen.cambiar.bind(almacen);
      const rechazo = comando('responsable', 'CREAR_REMISION');
      if (caso === 'resolucion')
        expect((await operacion.procesar(rechazo, sesiones.responsable.usuario)).estado).toBe(
          'RECHAZADA',
        );
      const antes = await almacen.leer();
      const entrada = antes.entradas.find((e) => e.publicado && e.tipo === 'area');
      const cabecera = { fecha, destinoUuid: antes.catalogoOperativo.destinos[0].uuid };
      const operaciones = [
        comando('responsable', 'CREAR_REMISION', cabecera),
        comando('responsable', 'CREAR_REMISION', cabecera),
      ];
      let turno = 0;
      almacen.cambiar = async (...args) => {
        if (++turno === (caso === 'lote' ? 2 : 1))
          await original((s) => {
            for (const sesion of s.sesiones)
              if (sesion.usuarioId === sesiones.responsable.usuario.id) sesion.revocado = true;
          });
        return original(...args);
      };
      try {
        const respuesta = await (caso === 'resolucion'
          ? api(
              'responsable',
              'post',
              '/operacion/conflictos/' + rechazo.operacionUuid + '/resolver',
            ).send({ motivo: 'Revisión del rechazo' })
          : caso === 'lote'
            ? api('responsable', 'post', '/sync/push').send({ operaciones })
            : caso === 'catalogo'
              ? api('responsable', 'post', '/catalogos-operativos/lineas').send({
                  nombre: 'Línea revocada',
                })
              : api('responsable', 'post', '/cms/entradas/' + entrada.id + '/publicar').send({
                  version: entrada.version,
                  confirmarRevision: true,
                }));
        const despues = await almacen.leer();
        expect(respuesta.status).toBe(403);
        expect(despues.entradas).toEqual(antes.entradas);
        expect(despues.catalogoOperativo).toEqual(antes.catalogoOperativo);
        expect(despues.operacion.conflictos).toEqual(antes.operacion.conflictos);
        await api('responsable', 'get', '/auth/yo').expect(401);
        if (caso === 'lote') {
          expect(despues.operacion.recibos[operaciones[0].operacionUuid].resultado.estado).toBe(
            'APLICADA',
          );
          expect(despues.operacion.recibos[operaciones[1].operacionUuid]).toBeUndefined();
          const ids = despues.operacion.registros.remisiones.map((r) => r.uuid);
          expect(ids).toContain(operaciones[0].agregadoId);
          expect(ids).not.toContain(operaciones[1].agregadoId);
        }
      } finally {
        almacen.cambiar = original;
        await original((s) => {
          s.sesiones = antes.sesiones;
        });
      }
    },
  );
  it.each(matriz)(
    '%s: rechaza cada rol prohibido antes de cualquier efecto',
    async (_nombre, permitidos, rutas) => {
      const antes = await almacen.leer();
      for (const rol of todos.filter((r) => !permitidos.includes(r)))
        for (const [metodo, ruta] of rutas) {
          const respuesta = await api(rol, metodo, ruta.replaceAll(':id', remision.uuid))
            .send({ operaciones: [comando('operador', 'CREAR_REMISION')] })
            .expect(rol ? 403 : 401);
          expect(respuesta.body.error).toBe(rol ? 'SIN_PERMISO' : 'NO_AUTENTICADO');
        }
      expect(await almacen.leer()).toEqual(antes);
    },
  );
  it.each([
    'CREAR_LOTE',
    'CORREGIR_LOTE',
    'CREAR_REMISION',
    'EDITAR_REMISION',
    'AGREGAR_RENGLON',
    'QUITAR_RENGLON',
    'CERRAR_REMISION',
    'CANCELAR_REMISION',
    'REGISTRAR_MERMA',
    'REGISTRAR_DEVOLUCION',
    'AJUSTAR_EXISTENCIA',
    'ABRIR_EXISTENCIA',
  ])('editor y visitante no pueden enviar %s por sincronización', async (tipo) => {
    const antes = await almacen.leer();
    for (const rol of ['editor', null])
      await api(rol, 'post', '/sync/push')
        .send({ operaciones: [comando('editor', tipo)] })
        .expect(rol ? 403 : 401);
    expect(await almacen.leer()).toEqual(antes);
  });
  it.each(['AJUSTAR_EXISTENCIA', 'ABRIR_EXISTENCIA', 'CANCELAR_REMISION', 'CORREGIR_LOTE'])(
    'operador no puede %s fuera de su permiso y conserva registros/folios/PDF',
    async (tipo) => {
      const antes = await almacen.leer();
      const payload =
        tipo === 'CORREGIR_LOTE'
          ? { ...lote.payload, motivo: 'Corrección de otro día' }
          : { motivo: 'Prueba de restricción', reversiones: [randomUUID()], direccion: 1 };
      const extras =
        tipo === 'CORREGIR_LOTE'
          ? { agregadoId: lote.agregadoId, versionBase: 1 }
          : tipo === 'CANCELAR_REMISION'
            ? { agregadoId: remision.uuid, versionBase: remision.version }
            : {};
      const respuesta = (
        await api('operador', 'post', '/sync/push')
          .send({ operaciones: [comando('operador', tipo, payload, extras)] })
          .expect(207)
      ).body.resultados[0];
      expect(respuesta).toMatchObject({ estado: 'RECHAZADA', codigo: 'SIN_PERMISO' });
      const despues = await almacen.leer();
      for (const campo of ['registros', 'series', 'eventos', 'pdf'])
        expect(despues.operacion[campo]).toEqual(antes.operacion[campo]);
      expect(despues.operacion.recibos[respuesta.operacionUuid].resultado.codigo).toBe(
        'SIN_PERMISO',
      );
    },
  );
  it('SEC-12: cada escritura de la matriz rechaza otro origen sin efectos ni cabeceras CORS permisivas', async () => {
    const antes = await almacen.leer();
    for (const [, , rutas] of matriz)
      for (const [metodo, ruta] of rutas.filter(([m]) => m !== 'get')) {
        const r = await api('admin', metodo, ruta.replaceAll(':id', remision.uuid))
          .set('Origin', 'https://ajeno.example.test')
          .send({ operaciones: [comando('admin', 'CREAR_REMISION')] })
          .expect(403);
        expect(r.body.error).toBe('ORIGEN_NO_PERMITIDO');
        expect(r.headers['access-control-allow-origin']).toBeUndefined();
      }
    expect(await almacen.leer()).toEqual(antes);
  });
  it('SEC-01: también reserva los precios por fecha en el listado general', async () => {
    const producto = (await prueba.catalogo.leer()).productos[0];
    const precios = ['2000-01-01', '2001-01-01'].map((vigente_desde, i) => ({
      uuid: randomUUID(),
      producto_uuid: producto.uuid,
      vigente_desde,
      precio_kg_centavos: 1000 + i,
      motivo: 'Revisión interna',
    }));
    await almacen.cambiar((s) => s.catalogoOperativo.precios.push(...precios));
    const ruta = '/productos?fecha=2000-06-01';
    await api('editor', 'get', ruta).expect(403);
    const lista = await api('operador', 'get', ruta).expect(200);
    expect(lista.body.productos.find((p) => p.uuid === producto.uuid).precio).toMatchObject(
      precios[0],
    );
    const actual = await api('editor', 'get', '/productos').expect(200);
    for (const p of actual.body.productos) {
      expect(p).not.toHaveProperty('precio_bascula_uuid');
      if (p.precio) expect(Object.keys(p.precio)).toEqual(['precio_kg_centavos']);
    }
  });
  it('mantiene acceso público y catálogo interno permitido, sin histórico para editor', async () => {
    for (const rol of todos) await api(rol, 'get', '/publico/contenido').expect(200);
    for (const rol of todos.filter(Boolean)) await api(rol, 'get', '/productos').expect(200);
    const producto = (await prueba.catalogo.leer()).productos[0];
    for (const rol of operativos)
      await api(rol, 'get', `/productos/${producto.uuid}/precios`).expect(200);
    await api('editor', 'get', `/productos/${producto.uuid}/precios`).expect(403);
  });
  it('SEC-17: rechaza HTML ejecutable y protocolos activos y neutraliza fórmulas CSV', () => {
    for (const valor of [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '<svg onload=alert(1)>',
      '<a href="javascript:alert(1)">enlace</a>',
    ])
      expect(() => validarContenido('aviso', { nombre: valor })).toThrow();
    for (const foto of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '//ajeno.example.test/imagen.svg',
    ])
      expect(() => validarContenido('galeria', { foto })).toThrow();
    for (const formula of ['=1+1', '+SUM(A1)', '-1+1', '@SUM(A1)', ' \t=1+1', '\r=1+1'])
      expect(csvTabular([[formula]])).toBe(`\ufeff"'${formula}"\r\n`);
    expect(csvTabular([['texto,"seguro"']])).toBe('\ufeff"texto,""seguro"""\r\n');
  });
});
