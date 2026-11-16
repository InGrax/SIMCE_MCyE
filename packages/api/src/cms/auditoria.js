import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { ErrorApi } from '../errores.js';

export const contextoAuditoria = new AsyncLocalStorage();

// No se conservan credenciales ni claves privadas en los valores de la bitácora.
export function sinSecretos(valor) {
  if (Array.isArray(valor)) return valor.map(sinSecretos);
  if (valor && typeof valor === 'object')
    return Object.fromEntries(
      Object.entries(valor)
        .filter(([k]) => !/hash|clave|password|token|secreto|familia|^acceso$|^refresco$/i.test(k))
        .map(([k, v]) => [k, sinSecretos(v)]),
    );
  return valor;
}
function registrosAuditables(estado) {
  const mapa = new Map();
  for (const entidad of [
    'usuarios',
    'entradas',
    'medios',
    'intereses',
    'inscripciones',
    'consultasTalleres',
  ])
    for (const fila of estado[entidad] ?? [])
      if (fila.id)
        mapa.set(`${entidad}:${fila.id}`, {
          entidad,
          recurso: fila.id,
          valor: ['intereses', 'inscripciones', 'consultasTalleres'].includes(entidad)
            ? sinDatosPersonales(sinSecretos(fila))
            : sinSecretos(fila),
        });
  for (const campo of ['avisoInteres', 'avisoTalleres', 'revisionHtml', 'restauracionOperativa'])
    mapa.set(`configuracion:${campo}`, {
      entidad: 'configuracion',
      recurso: campo,
      valor: sinSecretos(estado[campo] ?? null),
    });
  for (const entidad of ['sesiones', 'recuperaciones']) {
    const grupos = new Map();
    for (const fila of estado[entidad] ?? []) {
      const filas = grupos.get(fila.usuarioId) ?? [];
      filas.push(sinSecretos(fila));
      grupos.set(fila.usuarioId, filas);
    }
    for (const [usuarioId, filas] of grupos)
      mapa.set(`${entidad}:${usuarioId}`, { entidad, recurso: usuarioId, valor: filas });
  }
  return mapa;
}
function sinDatosPersonales(valor) {
  if (Array.isArray(valor)) return valor.map(sinDatosPersonales);
  if (valor && typeof valor === 'object')
    return Object.fromEntries(
      Object.entries(valor)
        .filter(
          ([k]) =>
            ![
              'nombre',
              'correo',
              'telefono',
              'licenciatura',
              'numeroCuenta',
              'mensaje',
              'texto',
              'motivo',
            ].includes(k),
        )
        .map(([k, v]) => [k, sinDatosPersonales(v)]),
    );
  return valor;
}
export function iniciarAuditoria(estado) {
  return {
    registros: registrosAuditables(estado),
    eventos: estado.auditoria.map((e) => JSON.stringify(e)),
  };
}
export function completarAuditoria(estado, anterior) {
  if (
    estado.auditoria.length < anterior.eventos.length ||
    anterior.eventos.some((e, i) => e !== JSON.stringify(estado.auditoria[i]))
  )
    throw new ErrorApi(
      409,
      'BITACORA_INMUTABLE',
      'Los eventos registrados no se pueden modificar ni eliminar.',
    );
  const posteriores = registrosAuditables(estado);
  const nuevos = estado.auditoria.slice(anterior.eventos.length);
  const origen = contextoAuditoria.getStore() ?? { canal: 'sistema' };
  for (const clave of new Set([...anterior.registros.keys(), ...posteriores.keys()])) {
    const antes = anterior.registros.get(clave),
      despues = posteriores.get(clave);
    const previo = antes?.valor ?? null,
      siguiente = despues?.valor ?? null;
    if (JSON.stringify(previo) === JSON.stringify(siguiente)) continue;
    const { entidad, recurso } = despues ?? antes;
    const existente = nuevos.find(
      (e) => e.recurso === recurso && (!e.entidad || e.entidad === entidad),
    );
    if (existente) {
      existente.entidad ??= entidad;
      existente.anterior ??= previo;
      existente.posterior ??= siguiente;
    } else
      estado.auditoria.push({
        id: randomUUID(),
        usuarioId: origen.usuarioId ?? nuevos[0]?.usuarioId ?? 'sistema',
        accion: 'ACTUALIZAR_REGISTRO',
        entidad,
        recurso,
        anterior: previo,
        posterior: siguiente,
        momento: new Date().toISOString(),
        origen: { ...origen },
      });
  }
  for (const evento of nuevos) {
    evento.entidad ??= posteriores.get(`usuarios:${evento.recurso}`) ? 'usuarios' : 'sistema';
    evento.anterior ??= null;
    evento.posterior ??= null;
  }
}
export function validarFiltrosAuditoria(filtros) {
  const permitidos = ['usuario', 'entidad', 'recurso', 'desde', 'hasta', 'limite', 'pagina'];
  for (const [clave, valor] of Object.entries(filtros))
    if (!permitidos.includes(clave) || typeof valor !== 'string' || valor.length > 128)
      throw new ErrorApi(422, 'FILTRO_INVALIDO', 'Revisa los filtros de la bitácora.');
  const fecha = (valor, fin = false) => {
    if (valor === undefined || valor === '') return fin ? Infinity : -Infinity;
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(valor) ||
      !Number.isFinite(Date.parse(valor)) ||
      new Date(valor).toISOString().slice(0, 10) !== valor
    )
      throw new ErrorApi(422, 'FECHA_INVALIDA', 'Usa fechas válidas con formato AAAA-MM-DD.');
    return Date.parse(valor) + (fin ? 86400_000 - 1 : 0);
  };
  const desde = fecha(filtros.desde),
    hasta = fecha(filtros.hasta, true);
  const limite = Number(filtros.limite ?? 200),
    pagina = Number(filtros.pagina ?? 1);
  if (
    desde > hasta ||
    !Number.isInteger(limite) ||
    limite < 1 ||
    limite > 200 ||
    !Number.isSafeInteger(pagina) ||
    pagina < 1 ||
    pagina > 100000
  )
    throw new ErrorApi(422, 'FILTRO_INVALIDO', 'Revisa el rango de fechas y la página solicitada.');
  return { desde, hasta, limite, pagina };
}
export function consultarAuditoria(estado, filtros) {
  const { desde, hasta, limite, pagina } = validarFiltrosAuditoria(filtros);
  return estado.auditoria
    .filter(
      (e) =>
        (!filtros.usuario || e.usuarioId === filtros.usuario) &&
        (!filtros.entidad || e.entidad === filtros.entidad) &&
        (!filtros.recurso || e.recurso === filtros.recurso) &&
        Date.parse(e.momento) >= desde &&
        Date.parse(e.momento) <= hasta,
    )
    .sort((a, b) => b.momento.localeCompare(a.momento) || b.id.localeCompare(a.id))
    .slice((pagina - 1) * limite, pagina * limite);
}
