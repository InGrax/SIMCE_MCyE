import { AsyncLocalStorage } from 'node:async_hooks';
import { ErrorApi } from '../errores.js';

// La familia es privada y nunca se serializa en los eventos de auditoría.
export const sesionEscritura = new AsyncLocalStorage();

export function sesionVigente(estado, usuarioId, familia, ahora = Date.now()) {
  return estado.sesiones.find(
    (s) =>
      s.usuarioId === usuarioId &&
      s.familia === familia &&
      !s.revocado &&
      s.vence > ahora &&
      ahora - (s.ultimaActividad ?? 0) < 8 * 3600_000,
  );
}

// Se ejecuta con el estado bloqueado, una vez por transacción del lote.
export function validarSesionEscritura(estado) {
  const sesion = sesionEscritura.getStore();
  if (!sesion) return; // Trámites públicos y tareas locales sin sesión de panel.
  const usuario = estado.usuarios.find((u) => u.id === sesion.id && u.activo);
  if (
    !usuario ||
    usuario.rol !== sesion.rol ||
    usuario.debeCambiar !== sesion.debeCambiar ||
    !sesionVigente(estado, sesion.id, sesion.familia)
  ) {
    throw new ErrorApi(
      403,
      'SIN_PERMISO',
      'La sesión o los permisos cambiaron. Vuelve a iniciar sesión.',
    );
  }
}
