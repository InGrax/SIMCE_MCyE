import { createHash } from 'node:crypto';
import {
  aplicarComandoOperativo,
  ErrorDominio,
  motivoOperativo,
  rolesOperativos,
  rolesResponsables,
  perfilOperativoInicial,
  validarComandoOperativo,
  uuidOperativo,
} from '@simce/dominio';
import { ErrorApi } from '../errores.js';
import { auditar } from '../cms/contenido.js';
import { serializarEstable } from '../servicios/sincronizarOperacion.js';
import { emitirDocumentos } from './documentos.js';
import { exigirOperacionDisponible } from './recuperacion.js';

const huella = (valor) => createHash('sha256').update(serializarEstable(valor)).digest('hex');
const permisos = () =>
  new ErrorApi(403, 'SIN_PERMISO', 'Tu cuenta no tiene permiso para realizar esta acción.');
const errorPublico = (e) => ({ codigo: e.codigo, mensaje: e.message, detalles: e.detalles });
const borrador = ['CREAR_REMISION', 'EDITAR_REMISION', 'AGREGAR_RENGLON', 'QUITAR_RENGLON'];

function cambiosReplica(comando, cambios) {
  if (!['AGREGAR_RENGLON', 'QUITAR_RENGLON'].includes(comando.tipo)) return cambios;
  const {
    tipo,
    registro: { renglones, ...registro },
  } = cambios[0];
  return [
    {
      tipo,
      registro,
      ...(comando.tipo === 'AGREGAR_RENGLON'
        ? { agregarRenglon: renglones.at(-1) }
        : { quitarRenglon: comando.payload.renglonUuid }),
    },
  ];
}

export function crearServicioOperacion(
  almacen,
  reloj = () => new Date().toISOString(),
  perfil = perfilOperativoInicial,
) {
  async function procesar(comando, usuario) {
    try {
      validarComandoOperativo(comando);
    } catch (error) {
      if (!(error instanceof ErrorDominio)) throw error;
      return { operacionUuid: comando?.operacionUuid, estado: 'RECHAZADA', ...errorPublico(error) };
    }
    const { operacionUuid, autorUuid, agregadoId } = comando;
    if (usuario.id !== autorUuid)
      return { operacionUuid, estado: 'RECHAZADA', ...errorPublico(permisos()) };
    const hash = huella(comando);
    return almacen.cambiar(async (tx) => {
      const actual = tx.estado.usuarios.find(
        (u) => u.id === usuario.id && u.activo && !u.debeCambiar,
      );
      if (!actual || !rolesOperativos.includes(actual.rol)) throw permisos();
      exigirOperacionDisponible(tx.estado);
      const anterior = await tx.recibo(operacionUuid);
      if (anterior) {
        if (anterior.autor_uuid !== autorUuid || anterior.huella !== hash)
          return {
            operacionUuid,
            estado: 'RECHAZADA',
            codigo: 'OPERACION_INCONSISTENTE',
            mensaje: 'El identificador ya fue utilizado para otra operación.',
          };
        return { ...anterior.resultado, repetida: true };
      }
      const momento = reloj();
      const registros = await tx.registros(
        borrador.includes(comando.tipo) ? { tipo: 'remisiones', uuid: agregadoId } : undefined,
      );
      const base = { operacionUuid, agregadoId, momento };
      let cambios;
      let resultado;
      let conflicto;
      try {
        if (comando.dependeDe) {
          const previo = await tx.recibo(uuidOperativo(comando.dependeDe));
          if (!previo)
            return {
              ...base,
              estado: 'ESPERA',
              codigo: 'DEPENDENCIA_PENDIENTE',
              mensaje: 'La operación anterior aún no se ha recibido.',
            };
          if (
            previo.autor_uuid !== autorUuid ||
            previo.resultado.agregadoId !== agregadoId ||
            previo.resultado.estado !== 'APLICADA'
          )
            throw new ErrorDominio(
              'DEPENDENCIA_RECHAZADA',
              'La operación anterior requiere revisión.',
            );
        }
        cambios = aplicarComandoOperativo(
          { ...registros, catalogo: await tx.catalogo() },
          comando,
          { usuario: actual, momento, perfil },
        );
        resultado = { ...base, estado: 'APLICADA', cambios: cambiosReplica(comando, cambios) };
      } catch (error) {
        if (!(error instanceof ErrorDominio)) throw error;
        resultado = {
          ...base,
          estado: error.codigo === 'CONFLICTO_SINCRONIZACION' ? 'CONFLICTO' : 'RECHAZADA',
          ...errorPublico(error),
        };
        const servidor =
          [...registros.lotes, ...registros.movimientos, ...registros.remisiones].find(
            ({ uuid }) => uuid === agregadoId,
          ) ?? null;
        conflicto = { uuid: operacionUuid, comando, servidor, resultado, resolucion: null };
      }
      const valores = (posterior) =>
        (cambios ?? []).map(({ tipo, registro }) => {
          const valor = posterior
            ? registro
            : (registros[tipo].find((r) => r.uuid === registro.uuid) ?? null);
          if (
            tipo === 'remisiones' &&
            ['AGREGAR_RENGLON', 'QUITAR_RENGLON'].includes(comando.tipo) &&
            valor
          ) {
            const { renglones, ...cabecera } = valor;
            return {
              tipo,
              registro: {
                ...cabecera,
                renglon: renglones.find((r) => r.uuid === comando.payload.renglonUuid) ?? null,
              },
            };
          }
          return { tipo, registro: valor };
        });
      const valoresAnteriores = structuredClone(valores(false));
      if (cambios) {
        if (comando.tipo === 'CERRAR_REMISION') await emitirDocumentos(tx, cambios, momento);
        await tx.guardarCambios(cambios, resultado.cambios);
      }
      await tx.guardarRecibo(
        operacionUuid,
        { autor_uuid: autorUuid, huella: hash, resultado },
        conflicto,
      );
      auditar(tx.estado, actual, conflicto ? 'RECHAZAR_OPERACION' : comando.tipo, agregadoId, {
        entidad: cambios?.[0]?.tipo ?? 'conflictos',
        anterior: valoresAnteriores,
        posterior: cambios ? valores(true) : { codigo: resultado.codigo },
        dispositivoUuid: comando.dispositivoUuid,
        operacionUuid,
      });
      return resultado;
    });
  }

  return {
    procesar,
    async enviar(operaciones, usuario) {
      if (!Array.isArray(operaciones) || !operaciones.length || operaciones.length > 500)
        throw new ErrorApi(422, 'LOTE_INVALIDO', 'Envía entre 1 y 500 operaciones ordenadas.');
      const resultados = [];
      for (const comando of operaciones) resultados.push(await procesar(comando, usuario));
      return { resultados };
    },
    descargar(cursor, revisionCatalogo) {
      return almacen.leer(async (tx) => {
        const eventos = await tx.pagina(cursor, 101);
        if (cursor && !eventos.length && cursor > (await tx.cursorActual()))
          throw new ErrorApi(
            409,
            'CURSOR_REQUIERE_REINICIO',
            'La copia del servidor cambió. Reconstruye la réplica local conservando la cola.',
          );
        const mas = eventos.length > 100;
        const pagina = eventos.slice(0, 100);
        const catalogo = await tx.catalogo();
        for (const lista of Object.values(catalogo))
          lista.sort((a, b) => a.uuid.localeCompare(b.uuid));
        const revision = huella({ catalogo, perfil });
        return {
          cursor: pagina.at(-1)?.cursor ?? cursor,
          mas,
          eventos: pagina,
          revisionCatalogo: revision,
          ...(revisionCatalogo === revision ? {} : { catalogo, perfil }),
        };
      });
    },
    async datos() {
      return almacen.leer(async (tx) => ({
        ...(await tx.registros()),
        catalogo: await tx.catalogo(),
        perfil,
      }));
    },
    pdf(uuid) {
      return almacen.leer(async (tx) => {
        const archivo = await tx.obtenerPdf(uuid);
        if (!archivo)
          throw new ErrorApi(404, 'NO_ENCONTRADO', 'El PDF no se encuentra disponible.');
        return archivo;
      });
    },
    conflictos(usuario) {
      return almacen.leer((tx) =>
        tx.conflictos(rolesResponsables.includes(usuario.rol) ? null : usuario.id),
      );
    },
    resolver(uuid, motivo, usuario) {
      return almacen.cambiar(async (tx) => {
        exigirOperacionDisponible(tx.estado);
        const actual = tx.estado.usuarios.find(
          (u) => u.id === usuario.id && u.activo && !u.debeCambiar,
        );
        if (!actual || !rolesResponsables.includes(actual.rol)) throw permisos();
        const conflicto = (await tx.conflictos()).find((c) => c.uuid === uuid);
        if (!conflicto)
          throw new ErrorApi(404, 'NO_ENCONTRADO', 'No se encontró la operación rechazada.');
        if (conflicto.resolucion) return conflicto;
        const anterior = structuredClone(conflicto);
        conflicto.resolucion = {
          motivo: motivoOperativo(motivo),
          autorUuid: actual.id,
          momento: reloj(),
        };
        await tx.guardarResolucion(conflicto);
        auditar(tx.estado, actual, 'RESOLVER_OPERACION', uuid, {
          entidad: 'conflictos',
          anterior,
          posterior: conflicto,
        });
        return conflicto;
      });
    },
  };
}
