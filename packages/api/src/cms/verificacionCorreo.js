import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { ErrorApi } from '../errores.js';
import { aceptarAviso, textoInscripcion } from '../talleres/reglas.js';
import { aceptarAvisoSocial } from '../servicioSocial/solicitudes.js';

const noDisponible = () =>
  new ErrorApi(
    503,
    'CORREO_NO_DISPONIBLE',
    'No se pudo enviar el código. Inténtalo más tarde o contacta al módulo.',
  );
const invalido = () =>
  new ErrorApi(422, 'CODIGO_INVALIDO', 'Revisa el código o solicita uno nuevo.');

export function crearVerificacionCorreo({ almacen, enviarCorreo, reloj = Date.now }) {
  const secreto = randomBytes(32);
  const pendientes = new Map();
  const cuotas = new Map();
  const huella = (valor) => createHmac('sha256', secreto).update(valor).digest();
  function limitar(clave, maximo, ahora) {
    const cuota = cuotas.get(clave) ?? { n: 0, vence: ahora + 3600000 };
    if (cuota.n >= maximo || cuotas.size >= 10000)
      throw new ErrorApi(429, 'LIMITE_TASA', 'Espera antes de pedir otro código.');
    cuota.n++;
    cuotas.set(clave, cuota);
  }
  return async function verificarCorreo(req, res, next) {
    const datos = req.body ?? {};
    const correo = textoInscripcion(datos.correo, 'correo', 160).toLowerCase();
    if (!/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(correo))
      throw new ErrorApi(422, 'DATOS_INVALIDOS', 'Revisa el correo de contacto.');
    const ahora = reloj();
    const destino = huella(correo).toString('hex');
    const ruta = req.route.path;
    const recurso = req.params.id ?? datos.programa;
    const { verificacion, codigoCorreo } = datos;
    if (verificacion !== undefined || codigoCorreo !== undefined) {
      const reto = pendientes.get(verificacion);
      if (
        !reto ||
        reto.vence <= ahora ||
        reto.destino !== destino ||
        reto.ruta !== ruta ||
        reto.recurso !== recurso
      )
        throw invalido();
      if (++reto.intentos >= 5) pendientes.delete(verificacion);
      if (
        typeof codigoCorreo !== 'string' ||
        !/^\d{8}$/.test(codigoCorreo) ||
        !timingSafeEqual(reto.hash, huella(verificacion + codigoCorreo))
      )
        throw invalido();
      pendientes.delete(verificacion);
      return next();
    }
    if (!enviarCorreo) throw noDisponible();
    for (const mapa of [cuotas, pendientes])
      for (const [id, item] of mapa) if (item.vence <= ahora) mapa.delete(id);
    limitar('ip:' + req.ip, 15, ahora);
    const talleres = ruta.startsWith('/publico/talleres/');
    const estado = await almacen.leer({ sinAuditoria: true });
    if (talleres) aceptarAviso(estado, datos);
    else aceptarAvisoSocial(estado, datos);
    if (
      typeof recurso !== 'string' ||
      !estado.entradas.some(
        (e) => e.id === recurso && e.publicado && e.tipo === (talleres ? 'taller' : 'programa'),
      )
    )
      throw new ErrorApi(404, 'NO_ENCONTRADO', 'Esta actividad no está publicada.');
    limitar(destino, 5, ahora);
    if (pendientes.size >= 10000) throw noDisponible();
    const id = randomUUID();
    const codigo = String(randomInt(100000000)).padStart(8, '0');
    pendientes.set(id, {
      destino,
      ruta,
      recurso,
      hash: huella(id + codigo),
      vence: ahora + 600000,
      intentos: 0,
    });
    try {
      await enviarCorreo({
        para: correo,
        asunto: 'Confirma tu correo en el Módulo',
        texto:
          'Tu código es ' +
          codigo +
          '. Vence en 10 minutos. No lo compartas. Si no hiciste esta solicitud, ignora este mensaje.',
      });
    } catch {
      pendientes.delete(id);
      throw noDisponible();
    }
    res.status(202).json({ verificacion: id });
  };
}
