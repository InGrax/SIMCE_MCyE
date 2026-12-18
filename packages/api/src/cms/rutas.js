import express from 'express';
import { crearVerificacionCorreo } from './verificacionCorreo.js';
import { crearRutasUsuarios } from './usuarios.js';
import { consultarAuditoria } from './auditoria.js';
import { resumenDepartamento } from './resumen.js';
import { crearRutasCatalogo } from '../catalogo/rutas.js';
import { crearRutasOperacion } from '../operacion/rutas.js';
import { crearRutasTalleres } from '../talleres/rutas.js';
import { validarPublicacionTaller } from '../talleres/reglas.js';
import { prepararInscripcionBorrador, publicarInscripcionBorrador } from '../talleres/servicio.js';
import { sinAccesoPrivado } from '../talleres/accesoPrivado.js';
import {
  registrarSolicitudSocial,
  prepararSeguimientoSocial,
} from '../servicioSocial/solicitudes.js';
import {
  consultarRespuesta,
  agregarSeguimiento,
  responderYNotificar,
  cambiarEstadoSolicitud,
  proyectarSolicitud,
} from '../talleres/consultas.js';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { ErrorApi } from '../errores.js';
import {
  auditar,
  proyectarPortal,
  tipos,
  validarContenido,
  validarPublicacion,
  validarAsociacionGaleria,
} from './contenido.js';

const editores = ['editor', 'responsable', 'admin'];
const responsables = ['responsable', 'admin'];
const buscar = (estado, id) => {
  const entrada = estado.entradas.find((e) => e.id === id);
  if (!entrada) throw new ErrorApi(404, 'NO_ENCONTRADO', 'No se encontró la entrada.');
  return entrada;
};
const version = (entrada, numero) => {
  if (!Number.isInteger(numero) || entrada.version !== numero)
    throw new ErrorApi(
      409,
      'VERSION_DESACTUALIZADA',
      'La entrada cambió. Recarga antes de guardar.',
    );
};

function exigirAdministradorDelAviso(entrada, usuario) {
  if (entrada.tipo === 'aviso' && usuario.rol !== 'admin')
    throw new ErrorApi(
      403,
      'ACCESO_DENEGADO',
      'Esta acción sobre un aviso requiere un administrador.',
    );
}

function incorporarInscripcion(estado, entrada, inscripcion, usuario) {
  if (inscripcion === undefined) return;
  if (entrada.tipo !== 'taller')
    throw new ErrorApi(422, 'DATOS_INVALIDOS', 'La inscripción corresponde a un taller.');
  if (!responsables.includes(usuario.rol))
    throw new ErrorApi(
      403,
      'ACCESO_DENEGADO',
      'Solo responsables y administradores configuran inscripciones.',
    );
  entrada.borrador.inscripcion = prepararInscripcionBorrador(estado, entrada, inscripcion);
}

function protegerInscripcion(entrada, datos, usuario) {
  if (entrada.tipo !== 'taller' || responsables.includes(usuario.rol)) return;
  const actual = entrada.borrador;
  if (actual.inscripcion === undefined) delete datos.inscripcion;
  else datos.inscripcion = structuredClone(actual.inscripcion);
  const registro = actual.inscripcion === undefined ? entrada.inscripcion : actual.inscripcion;
  if (registro) {
    for (const campo of ['sede', 'temario']) datos[campo] = actual[campo] ?? registro[campo];
  }
}

function archivarBorrador(entrada) {
  const { version, borrador: datos, orden } = entrada;
  const anterior = { version, datos, archivadaEn: new Date().toISOString() };
  if (entrada.tipo === 'taller')
    anterior.registro =
      (datos.inscripcion === undefined ? entrada.inscripcion : datos.inscripcion) ?? null;
  else if (orden !== undefined) anterior.orden = orden;
  entrada.historial = [anterior, ...entrada.historial].slice(0, 3);
}

function validarOrden(orden) {
  if (!Number.isInteger(orden) || orden < 0 || orden > 10000)
    throw new ErrorApi(422, 'ORDEN_INVALIDO', 'El orden debe ser un entero de 0 a 10000.');
  return orden;
}

function conservarOrdenPublicado(entrada) {
  if (entrada.tipo !== 'taller' && entrada.publicado) entrada.ordenPublicado ??= entrada.orden;
}

export function crearRutasCms({
  almacen,
  enviarCorreo,
  verificarCorreo = crearVerificacionCorreo({ almacen, enviarCorreo }),
  auth,
  publicador,
  carpetaMedios,
  recuperacion,
  enviarReciboConsulta,
  catalogo,
  operacion,
  perfil,
}) {
  const router = express.Router();
  const tasas = new Map();
  const tasasInteres = new Map();
  const tasasSeguimiento = new Map();
  function limitarSeguimiento(req, tipo, maximo) {
    const ahora = Date.now();
    for (const [id, cuota] of tasasSeguimiento)
      if (cuota.hasta <= ahora) tasasSeguimiento.delete(id);
    const clave = `${tipo}:${req.ip}`;
    const cuota = tasasSeguimiento.get(clave) ?? { total: 0, hasta: ahora + 3600_000 };
    if (cuota.total >= maximo || tasasSeguimiento.size >= 10000)
      throw new ErrorApi(429, 'LIMITE_TASA', 'Espera unos minutos antes de volver a intentarlo.');
    cuota.total++;
    tasasSeguimiento.set(clave, cuota);
  }
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(
    crearRutasTalleres({ almacen, auth, publicador, enviarReciboConsulta, verificarCorreo }),
  );
  router.use(crearRutasUsuarios({ almacen, auth }));
  if (catalogo) router.use(crearRutasCatalogo({ auth, catalogo, perfil }));
  if (operacion) router.use(crearRutasOperacion({ auth, operacion }));
  router.get('/publico/contenido', async (_req, res) =>
    res.json(proyectarPortal(await almacen.leer())),
  );
  const registrarInteres = async (req, res) => {
    req.body ??= {};
    const ahora = Date.now();
    for (const [ip, cuota] of tasasInteres) if (cuota.hasta < ahora) tasasInteres.delete(ip);
    const cuota = tasasInteres.get(req.ip) ?? { total: 0, hasta: ahora + 3600_000 };
    if (cuota.total >= 5 || tasasInteres.size > 10000)
      throw new ErrorApi(429, 'LIMITE_TASA', 'Inténtalo más tarde o escribe al módulo.');
    cuota.total++;
    tasasInteres.set(req.ip, cuota);
    const resultado = await almacen.cambiar((s) =>
      registrarSolicitudSocial(s, req.params.id ?? req.body.programa, req.body),
    );
    const correo = enviarReciboConsulta ? await enviarReciboConsulta(resultado) : 'no_disponible';
    res.status(201).json({ ...resultado, correo });
  };
  router.post('/publico/programas/:id/intereses', auth.origen, verificarCorreo, registrarInteres);
  router.post('/publico/servicio-social/consultar', auth.origen, async (req, res) => {
    limitarSeguimiento(req, 'leer', 60);
    res.json(consultarRespuesta(await almacen.leer(), req.body ?? {}, 'SS'));
  });
  router.post('/publico/servicio-social/mensajes', auth.origen, async (req, res) => {
    limitarSeguimiento(req, 'escribir', 15);
    res.json(await almacen.cambiar((s) => agregarSeguimiento(s, req.body ?? {}, new Date(), 'SS')));
  });
  router.post(
    '/publico/intereses',
    express.urlencoded({ extended: false, limit: '8kb' }),
    auth.origen,
    verificarCorreo,
    registrarInteres,
  );
  const publicada = (estado, ruta) => estado.entradas.some((e) => e.publicado?.foto === ruta);
  const enviarMedio = async (req, res, enPanel) => {
    if (!/^[a-f0-9-]{36}\.webp$/.test(req.params.archivo))
      throw new ErrorApi(404, 'NO_ENCONTRADO', 'Imagen no encontrada.');
    const ruta = `/medios/${req.params.archivo}`;
    const estado = await almacen.leer();
    const disponible = enPanel
      ? estado.medios.some((medio) => medio.ruta === ruta)
      : publicada(estado, ruta);
    if (!disponible)
      throw new ErrorApi(
        404,
        'NO_ENCONTRADO',
        enPanel ? 'Imagen no encontrada.' : 'Imagen no publicada.',
      );
    const archivo = await readFile(join(carpetaMedios, req.params.archivo)).catch((error) => {
      if (error.code === 'ENOENT')
        throw new ErrorApi(404, 'NO_ENCONTRADO', 'Imagen no encontrada.');
      throw error;
    });
    res
      .type('webp')
      .set('Cache-Control', 'no-store')
      .set('X-Content-Type-Options', 'nosniff')
      .send(archivo);
  };
  const servirMedio = (req, res) => enviarMedio(req, res, false);
  router.get('/medios/:archivo', servirMedio);
  router.servirMedio = servirMedio;
  router.post('/auth/login', auth.origen, auth.login);
  if (recuperacion) {
    router.post('/auth/recuperar', auth.origen, recuperacion.solicitar);
    router.post('/auth/restablecer', auth.origen, recuperacion.restablecer);
  }
  router.post('/auth/refrescar', auth.origen, auth.refrescar);
  router.post('/auth/salir', auth.origen, auth.salir);
  router.post('/auth/clave', auth.origen, auth.identificar, auth.cambiarClave);
  router.get('/auth/yo', auth.identificar, (req, res) => res.json(req.usuario));
  router.use('/cms', auth.identificar, auth.permitir(editores), (req, _res, next) => {
    req.body ??= {};
    if (!['GET', 'HEAD'].includes(req.method)) return auth.origen(req, _res, next);
    next();
  });
  router.get('/cms/resumen', auth.permitir(responsables), async (_req, res) => {
    const [estado, registros] = await Promise.all([
      almacen.leer({ sinAuditoria: true }),
      operacion?.datos(),
    ]);
    res.set('Cache-Control', 'no-store').json(resumenDepartamento(estado, registros));
  });
  router.get('/cms/entradas', async (_req, res) => {
    const estado = await almacen.leer();
    res.json({
      entradas: estado.entradas,
      medios: estado.medios,
      tipos,
      edicionUnificadaTalleres: true,
      revisionPortal: estado.revisionPortal,
      revisionHtml: estado.revisionHtml,
    });
  });
  router.get('/cms/auditoria', auth.permitir(responsables), async (req, res) =>
    res.json(
      almacen.consultarAuditoria
        ? await almacen.consultarAuditoria(req.query)
        : consultarAuditoria(await almacen.leer(), req.query),
    ),
  );
  router.get('/cms/intereses', auth.permitir(responsables), async (req, res) => {
    const salida = await almacen.cambiar((estado) => {
      auditar(estado, req.usuario, 'CONSULTAR_INTERESES', 'intereses');
      return (estado.intereses ?? []).map(proyectarSolicitud);
    });
    res.json(salida);
  });
  router.get('/cms/solicitudes', auth.permitir(responsables), async (req, res) => {
    res.json(
      await almacen.cambiar((s) => {
        auditar(s, req.usuario, 'CONSULTAR_SOLICITUDES', 'solicitudes');
        return {
          consultas: (s.consultasTalleres ?? []).map(proyectarSolicitud).reverse(),
          inscripciones: (s.inscripciones ?? []).map(sinAccesoPrivado).reverse(),
          intereses: (s.intereses ?? []).map(proyectarSolicitud).reverse(),
          aviso: s.avisoTalleres,
          talleres: s.entradas
            .filter((e) => e.tipo === 'taller')
            .map((e) => ({
              id: e.id,
              nombre: e.publicado?.nombre ?? e.borrador.nombre ?? e.borrador.titulo,
              inscripcion: e.inscripcion,
            })),
          programas: s.entradas
            .filter((e) => e.tipo === 'programa')
            .map((e) => ({
              id: e.id,
              nombre: e.publicado?.nombre ?? e.borrador.nombre ?? e.borrador.titulo,
            })),
        };
      }),
    );
  });
  router.post('/cms/intereses/:id/respuestas', auth.permitir(responsables), async (req, res) => {
    res.json(
      await responderYNotificar(
        almacen,
        enviarReciboConsulta,
        req.params.id,
        req.body ?? {},
        req.usuario,
        'SS',
      ),
    );
  });
  router.post('/cms/intereses/:id/acciones', auth.permitir(responsables), async (req, res) => {
    res.json(
      await almacen.cambiar((s) =>
        cambiarEstadoSolicitud(s, req.params.id, req.body, req.usuario, new Date(), 'SS'),
      ),
    );
  });
  router.post('/cms/intereses/:id/seguimiento', auth.permitir(responsables), async (req, res) => {
    const recibo = await almacen.cambiar((s) =>
      prepararSeguimientoSocial(s, req.params.id, req.body, req.usuario),
    );
    const correo = enviarReciboConsulta ? await enviarReciboConsulta(recibo) : 'no_disponible';
    if (!['enviado', 'archivo'].includes(correo))
      await almacen.cambiar((s) => {
        const registro = s.intereses.find((r) => r.id === req.params.id);
        if (registro?.accesoHash === recibo.accesoHash) delete registro.accesoHash;
      });
    res.json({ correo });
  });
  async function regenerar(res) {
    try {
      await publicador.publicar();
    } catch {
      return res.status(503).json({
        error: 'PUBLICACION_PENDIENTE',
        mensaje:
          'El cambio quedó guardado, pero el portal no se actualizó. Usa Regenerar portal para reintentarlo.',
      });
    }
    return res.json({ publicado: true });
  }
  router.post('/cms/regenerar', auth.permitir(responsables), async (_req, res) => regenerar(res));
  router.post('/cms/entradas', async (req, res) => {
    const datos = validarContenido(req.body.tipo, req.body.datos);
    const entrada = await almacen.cambiar((estado) => {
      validarAsociacionGaleria(estado, req.body.tipo, datos);
      if (req.body.tipo === 'institucion' && estado.entradas.some((e) => e.tipo === 'institucion'))
        throw new ErrorApi(409, 'FICHA_EXISTENTE', 'Edita la ficha institucional existente.');
      if (estado.entradas.length >= 2000)
        throw new ErrorApi(422, 'LIMITE_ENTRADAS', 'Se alcanzó el límite de 2000 entradas.');
      if (datos.foto?.startsWith('/medios/') && !estado.medios.some((m) => m.ruta === datos.foto))
        throw new ErrorApi(422, 'IMAGEN_INVALIDA', 'Selecciona una imagen del gestor.');
      const nueva = {
        id: randomUUID(),
        tipo: req.body.tipo,
        borrador: datos,
        publicado: null,
        orden: validarOrden(req.body.orden ?? estado.entradas.length),
        version: 1,
        validacion: 'pendiente',
        actualizadoEn: new Date().toISOString(),
        historial: [],
      };
      incorporarInscripcion(estado, nueva, req.body.inscripcion, req.usuario);
      estado.entradas.push(nueva);
      auditar(estado, req.usuario, 'CREAR_BORRADOR', nueva.id);
      return nueva;
    });
    res.status(201).json(entrada);
  });
  router.put('/cms/entradas/:id', async (req, res) => {
    const salida = await almacen.cambiar((estado) => {
      const entrada = buscar(estado, req.params.id);
      version(entrada, req.body.version);
      const datos = validarContenido(entrada.tipo, req.body.datos);
      validarAsociacionGaleria(estado, entrada.tipo, datos);
      if (datos.foto?.startsWith('/medios/') && !estado.medios.some((m) => m.ruta === datos.foto))
        throw new ErrorApi(422, 'IMAGEN_INVALIDA', 'Selecciona una imagen del gestor.');
      archivarBorrador(entrada);
      conservarOrdenPublicado(entrada);
      const inscripcionAnterior = entrada.borrador.inscripcion;
      protegerInscripcion(entrada, datos, req.usuario);
      entrada.borrador = datos;
      if (inscripcionAnterior !== undefined) entrada.borrador.inscripcion = inscripcionAnterior;
      incorporarInscripcion(estado, entrada, req.body.inscripcion, req.usuario);
      entrada.version++;
      entrada.actualizadoEn = new Date().toISOString();
      if (req.body.orden !== undefined) entrada.orden = validarOrden(req.body.orden);
      auditar(estado, req.usuario, 'EDITAR_BORRADOR', entrada.id);
      return entrada;
    });
    res.json(salida);
  });
  router.post('/cms/entradas/:id/restaurar/:version', async (req, res) => {
    const salida = await almacen.cambiar((estado) => {
      const entrada = buscar(estado, req.params.id);
      version(entrada, req.body.version);
      const anterior = entrada.historial.find((v) => v.version === Number(req.params.version));
      if (!anterior) throw new ErrorApi(404, 'NO_ENCONTRADO', 'La versión ya no está disponible.');
      archivarBorrador(entrada);
      conservarOrdenPublicado(entrada);
      const restaurado = structuredClone(anterior.datos);
      protegerInscripcion(entrada, restaurado, req.usuario);
      entrada.borrador = restaurado;
      if (entrada.tipo !== 'taller' && anterior.orden !== undefined) entrada.orden = anterior.orden;
      if (
        entrada.tipo === 'taller' &&
        entrada.inscripcion &&
        entrada.inscripcion.estado !== 'programado'
      )
        delete entrada.borrador.inscripcion;
      entrada.version++;
      auditar(estado, req.usuario, 'RESTAURAR_BORRADOR', entrada.id);
      return entrada;
    });
    res.json(salida);
  });
  router.post('/cms/entradas/:id/publicar', auth.permitir(responsables), async (req, res) => {
    if (req.body.confirmarRevision !== true)
      throw new ErrorApi(
        422,
        'REVISION_REQUERIDA',
        'Confirma que revisaste el contenido antes de publicarlo.',
      );
    await almacen.cambiar((estado) => {
      const entrada = buscar(estado, req.params.id);
      if (entrada.archivadoEn) exigirAdministradorDelAviso(entrada, req.usuario);
      version(entrada, req.body.version);
      validarPublicacion(entrada);
      if (entrada.tipo === 'taller') publicarInscripcionBorrador(estado, entrada, req.usuario);
      validarPublicacionTaller(entrada, entrada.borrador, req.body.motivo);
      const fechasAnteriores = entrada.fechasPublicadas ?? entrada.publicado;
      if (
        entrada.tipo === 'taller' &&
        entrada.inscripcion &&
        fechasAnteriores &&
        ['inicio', 'fin'].some((c) => entrada.borrador[c] !== fechasAnteriores[c])
      )
        (entrada.historialOperativo ??= []).push({
          accion: 'CAMBIAR_FECHAS',
          motivo: req.body.motivo.trim(),
          anterior: { inicio: fechasAnteriores.inicio, fin: fechasAnteriores.fin },
          usuarioId: req.usuario.id,
          momento: new Date().toISOString(),
        });
      validarAsociacionGaleria(estado, entrada.tipo, entrada.borrador, true);
      entrada.publicado = structuredClone(entrada.borrador);
      if (entrada.tipo === 'aviso') delete entrada.archivadoEn;
      if (entrada.tipo === 'taller')
        entrada.fechasPublicadas = { inicio: entrada.publicado.inicio, fin: entrada.publicado.fin };
      else entrada.ordenPublicado = entrada.orden;
      entrada.version++;
      entrada.validacion = 'revisado-por-publicador';
      estado.revisionPortal++;
      auditar(estado, req.usuario, 'PUBLICAR', entrada.id);
    });
    await regenerar(res);
  });
  router.post('/cms/entradas/:id/despublicar', auth.permitir(responsables), async (req, res) => {
    await almacen.cambiar((estado) => {
      const entrada = buscar(estado, req.params.id);
      exigirAdministradorDelAviso(entrada, req.usuario);
      version(entrada, req.body.version);
      if (entrada.tipo === 'institucion')
        throw new ErrorApi(
          422,
          'FICHA_ESENCIAL',
          'La ficha institucional se actualiza publicando sus cambios.',
        );
      if (entrada.tipo === 'taller' && entrada.publicado)
        entrada.fechasPublicadas = { inicio: entrada.publicado.inicio, fin: entrada.publicado.fin };
      if (entrada.tipo === 'aviso') {
        if (!entrada.publicado)
          throw new ErrorApi(
            409,
            'AVISO_NO_PUBLICADO',
            'Solo se pueden archivar avisos publicados.',
          );
        entrada.archivadoEn = new Date().toISOString();
      }
      entrada.publicado = null;
      delete entrada.ordenPublicado;
      if (
        entrada.tipo === 'area' &&
        estado.entradas.some((e) => e.publicado?.areaId === entrada.id)
      )
        throw new ErrorApi(
          409,
          'AREA_EN_USO',
          'Despublica o reasigna primero las imágenes de la galería de esta área.',
        );
      entrada.version++;
      estado.revisionPortal++;
      auditar(
        estado,
        req.usuario,
        entrada.tipo === 'aviso' ? 'ARCHIVAR_AVISO' : 'DESPUBLICAR',
        entrada.id,
      );
    });
    await regenerar(res);
  });
  router.delete('/cms/entradas/:id', auth.permitir(responsables), async (req, res) => {
    await almacen.cambiar((estado) => {
      const entrada = buscar(estado, req.params.id);
      exigirAdministradorDelAviso(entrada, req.usuario);
      version(entrada, req.body.version);
      if (entrada.tipo === 'taller' && estado.inscripciones.some((i) => i.tallerId === entrada.id))
        throw new ErrorApi(
          409,
          'TALLER_CON_INSCRIPCIONES',
          'El taller tiene inscripciones. Conserva su historial y cancélalo desde el panel.',
        );
      if (
        entrada.tipo === 'taller' &&
        estado.consultasTalleres.some((c) => c.tallerId === entrada.id)
      )
        throw new ErrorApi(
          409,
          'TALLER_CON_CONSULTAS',
          'El taller tiene consultas. Despublícalo para conservar su historial.',
        );
      if (entrada.tipo === 'institucion')
        throw new ErrorApi(
          422,
          'FICHA_ESENCIAL',
          'La ficha institucional se actualiza publicando sus cambios.',
        );
      if (
        entrada.tipo === 'area' &&
        estado.entradas.some(
          (e) =>
            e.borrador.areas?.includes(entrada.id) ||
            e.publicado?.areas?.includes(entrada.id) ||
            e.borrador.areaId === entrada.id ||
            e.publicado?.areaId === entrada.id,
        )
      )
        throw new ErrorApi(
          409,
          'AREA_EN_USO',
          'Quita primero la asociación del área en sus actividades y galerías.',
        );
      estado.entradas = estado.entradas.filter((e) => e.id !== entrada.id);
      estado.revisionPortal++;
      auditar(estado, req.usuario, 'ELIMINAR', entrada.id);
    });
    await regenerar(res);
  });
  router.post('/cms/vista-previa', async (req, res) => {
    const estado = await almacen.leer({ sinAuditoria: true });
    const datos = validarContenido(req.body.tipo, req.body.datos);
    validarAsociacionGaleria(estado, req.body.tipo, datos);
    const entrada = req.body.id
      ? buscar(estado, req.body.id)
      : { id: randomUUID(), tipo: req.body.tipo, orden: estado.entradas.length };
    if (req.body.id && entrada.tipo !== req.body.tipo)
      throw new ErrorApi(422, 'CONTENIDO_INVALIDO', 'El tipo no corresponde a la entrada.');
    // Las fotos publicadas se cargan por su URL habitual. Solo esta ficha puede tener una foto privada.
    if (datos.foto?.startsWith('/medios/') && !publicada(estado, datos.foto)) {
      if (!estado.medios.some((m) => m.ruta === datos.foto))
        throw new ErrorApi(404, 'NO_ENCONTRADO', 'Imagen no encontrada.');
      const ruta = join(carpetaMedios, datos.foto.slice(8));
      if ((await stat(ruta)).size > 5 * 1024 * 1024)
        throw new ErrorApi(413, 'LIMITE_MEDIOS', 'La foto supera el límite de vista previa.');
      datos.foto = 'data:image/webp;base64,' + (await readFile(ruta)).toString('base64');
    }
    if (req.body.inscripcion !== undefined) {
      entrada.borrador = datos;
      incorporarInscripcion(estado, entrada, req.body.inscripcion, req.usuario);
      publicarInscripcionBorrador(estado, entrada, req.usuario);
    }
    entrada.publicado = datos;
    delete entrada.archivadoEn;
    if (entrada.tipo !== 'taller')
      entrada.ordenPublicado =
        req.body.orden === undefined ? entrada.orden : validarOrden(req.body.orden);
    if (!req.body.id) estado.entradas.push(entrada);
    const portal = proyectarPortal(estado);
    if (entrada.tipo === 'aviso') portal.avisoEnPrevia = entrada.id;
    res.type('html').send(await publicador.previsualizar(portal));
  });
  router.get('/cms/medios/:archivo', (req, res) => enviarMedio(req, res, true));
  router.post(
    '/cms/medios',
    express.raw({ type: () => true, limit: 5 * 1024 * 1024 }),
    async (req, res) => {
      const ahora = Date.now();
      const limite = tasas.get(req.usuario.id) ?? { total: 0, hasta: ahora + 3600_000 };
      if (limite.hasta < ahora) {
        limite.total = 0;
        limite.hasta = ahora + 3600_000;
      }
      if (limite.total >= 30)
        throw new ErrorApi(429, 'LIMITE_TASA', 'El límite de carga es de 30 imágenes por hora.');
      limite.total++;
      tasas.set(req.usuario.id, limite);
      let alt;
      try {
        alt = decodeURIComponent(req.get('x-imagen-alt') ?? '').trim();
      } catch {
        alt = '';
      }
      if (!alt || alt.length > 300 || /[<>]/.test(alt))
        throw new ErrorApi(
          422,
          'ALT_REQUERIDO',
          'Describe la imagen sin HTML (máximo 300 caracteres).',
        );
      let archivo;
      try {
        const imagen = sharp(req.body, { limitInputPixels: 25_000_000, failOn: 'warning' });
        const meta = await imagen.metadata();
        if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) > 1)
          throw new Error('Formato no admitido');
        let proceso = imagen.rotate();
        if (req.get('x-recorte')) {
          const recorte = JSON.parse(req.get('x-recorte'));
          const { left, top, width, height } = recorte;
          if (
            ![left, top, width, height].every(Number.isInteger) ||
            left < 0 ||
            top < 0 ||
            width < 1 ||
            height < 1
          )
            throw new Error('Recorte inválido');
          proceso = proceso.extract({ left, top, width, height });
        }
        archivo = await proceso
          .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer({ resolveWithObject: true });
      } catch {
        throw new ErrorApi(
          422,
          'IMAGEN_INVALIDA',
          'Usa JPEG, PNG o WebP estático, hasta 5 MB y 25 megapíxeles; revisa el recorte.',
        );
      }
      const id = randomUUID();
      const nombre = `${id}.webp`;
      const medio = {
        id,
        ruta: `/medios/${nombre}`,
        alt,
        ancho: archivo.info.width,
        alto: archivo.info.height,
        bytes: archivo.data.length,
      };
      await mkdir(carpetaMedios, { recursive: true });
      await writeFile(join(carpetaMedios, nombre), archivo.data, { flag: 'wx' });
      try {
        await almacen.cambiar((estado) => {
          if (estado.medios.length >= 10000 || medio.bytes > 5 * 1024 * 1024)
            throw new ErrorApi(
              413,
              'LIMITE_MEDIOS',
              'La biblioteca o la imagen supera el límite de respaldo. Contacta al administrador.',
            );
          estado.medios.push(medio);
          auditar(estado, req.usuario, 'SUBIR_IMAGEN', id);
        });
      } catch (error) {
        await unlink(join(carpetaMedios, nombre));
        throw error;
      }
      res.status(201).json(medio);
    },
  );
  return router;
}
