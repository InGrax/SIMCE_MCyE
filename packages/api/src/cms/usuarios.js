import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { ErrorApi } from '../errores.js';
import { hashClave, roles } from './autenticacion.js';
import { auditar } from './contenido.js';

export const usuarioPublico = (u) => ({
  id: u.id,
  correo: u.correo,
  rol: u.rol,
  activo: u.activo,
  debeCambiar: u.debeCambiar,
  version: u.version ?? 1,
});
const error = (estado, codigo, mensaje) => {
  throw new ErrorApi(estado, codigo, mensaje);
};
function datosUsuario(datos) {
  const correo = typeof datos?.correo === 'string' ? datos.correo.trim().toLowerCase() : '';
  if (correo.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(correo))
    error(422, 'CORREO_INVALIDO', 'Escribe un correo válido.');
  if (!roles.includes(datos.rol)) error(422, 'ROL_INVALIDO', 'Selecciona un rol permitido.');
  return { correo, rol: datos.rol };
}
function exigirAdmin(estado, req) {
  const u = estado.usuarios.find((u) => u.id === req.usuario.id);
  if (
    !u?.activo ||
    u.debeCambiar ||
    u.rol !== 'admin' ||
    !estado.sesiones.some(
      (s) =>
        s.usuarioId === u.id &&
        s.familia === req.familiaSesion &&
        !s.revocado &&
        s.vence > Date.now(),
    )
  )
    error(403, 'SIN_PERMISO', 'La sesión ya no tiene permiso para administrar usuarios.');
}
function buscar(estado, id) {
  const usuario = estado.usuarios.find((u) => u.id === id);
  if (!usuario) error(404, 'NO_ENCONTRADO', 'No se encontró la cuenta.');
  return usuario;
}
function exigirVersion(usuario, version) {
  if (!Number.isInteger(version) || version !== (usuario.version ?? 1))
    error(409, 'VERSION_DESACTUALIZADA', 'La cuenta cambió. Actualiza antes de guardar.');
}
function revocar(estado, usuario) {
  for (const s of estado.sesiones) if (s.usuarioId === usuario.id) s.revocado = true;
  for (const r of estado.recuperaciones ?? []) if (r.usuarioId === usuario.id) r.usado = true;
}

export function crearRutasUsuarios({ almacen, auth }) {
  const router = Router();
  router.use('/usuarios', auth.identificar, auth.permitir(['admin']), (req, res, next) =>
    ['GET', 'HEAD'].includes(req.method) ? next() : auth.origen(req, res, next),
  );
  router.get('/usuarios', async (_req, res) =>
    res.json(
      (await almacen.leer()).usuarios
        .map(usuarioPublico)
        .sort((a, b) => a.correo.localeCompare(b.correo)),
    ),
  );
  router.post('/usuarios', async (req, res) => {
    const datos = datosUsuario(req.body);
    const hash = await hashClave(req.body?.clave);
    const usuario = await almacen.cambiar((estado) => {
      exigirAdmin(estado, req);
      if (estado.usuarios.some((u) => u.correo.toLowerCase() === datos.correo))
        error(409, 'CORREO_DUPLICADO', 'Ya existe una cuenta con ese correo.');
      const nuevo = {
        id: randomUUID(),
        ...datos,
        hash,
        activo: true,
        debeCambiar: true,
        version: 1,
      };
      estado.usuarios.push(nuevo);
      const salida = usuarioPublico(nuevo);
      auditar(estado, req.usuario, 'CREAR_USUARIO', nuevo.id, {
        entidad: 'usuarios',
        anterior: null,
        posterior: salida,
      });
      return salida;
    });
    res.status(201).json(usuario);
  });
  router.patch('/usuarios/:id', async (req, res) => {
    const datos = datosUsuario(req.body);
    if (typeof req.body.activo !== 'boolean')
      error(422, 'ESTADO_INVALIDO', 'Indica si la cuenta está activa.');
    res.json(
      await almacen.cambiar((estado) => {
        exigirAdmin(estado, req);
        const usuario = buscar(estado, req.params.id);
        exigirVersion(usuario, req.body.version);
        if (
          estado.usuarios.some(
            (u) => u.id !== usuario.id && u.correo.toLowerCase() === datos.correo,
          )
        )
          error(409, 'CORREO_DUPLICADO', 'Ya existe una cuenta con ese correo.');
        if (
          usuario.activo &&
          usuario.rol === 'admin' &&
          (!req.body.activo || datos.rol !== 'admin') &&
          !estado.usuarios.some((u) => u.id !== usuario.id && u.activo && u.rol === 'admin')
        )
          error(409, 'ULTIMO_ADMIN', 'Debe permanecer al menos una cuenta administradora activa.');
        const anterior = usuarioPublico(usuario);
        Object.assign(usuario, datos, { activo: req.body.activo, version: anterior.version + 1 });
        // Cualquier edición invalida las sesiones y enlaces emitidos con los datos anteriores.
        revocar(estado, usuario);
        const posterior = usuarioPublico(usuario);
        auditar(estado, req.usuario, 'EDITAR_USUARIO', usuario.id, {
          entidad: 'usuarios',
          anterior,
          posterior,
        });
        return posterior;
      }),
    );
  });
  router.get('/usuarios/:id/sesiones', async (req, res) => {
    const estado = await almacen.leer();
    buscar(estado, req.params.id);
    const sesiones = new Map();
    for (const s of estado.sesiones.filter(
      (s) =>
        s.usuarioId === req.params.id &&
        !s.revocado &&
        s.vence > Date.now() &&
        Date.now() - (s.ultimaActividad ?? 0) < 8 * 3600_000,
    ))
      sesiones.set(s.familia, {
        ultimaActividad: new Date(s.ultimaActividad).toISOString(),
        vence: new Date(s.vence).toISOString(),
      });
    res.json([...sesiones.values()]);
  });
  router.post('/usuarios/:id/revocar-sesiones', async (req, res) => {
    const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim() : '';
    if (motivo.length < 5 || motivo.length > 500)
      error(422, 'MOTIVO_INVALIDO', 'Escribe un motivo de 5 a 500 caracteres.');
    res.json(
      await almacen.cambiar((estado) => {
        exigirAdmin(estado, req);
        const usuario = buscar(estado, req.params.id);
        exigirVersion(usuario, req.body.version);
        const activas = new Set(
          estado.sesiones
            .filter((s) => s.usuarioId === usuario.id && !s.revocado && s.vence > Date.now())
            .map((s) => s.familia),
        ).size;
        revocar(estado, usuario);
        usuario.version = (usuario.version ?? 1) + 1;
        auditar(estado, req.usuario, 'REVOCAR_SESIONES', usuario.id, {
          entidad: 'sesiones',
          anterior: { activas },
          posterior: { activas: 0 },
          motivo,
        });
        return usuarioPublico(usuario);
      }),
    );
  });
  return router;
}
