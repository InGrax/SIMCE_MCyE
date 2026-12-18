import { aplicarCambiosOperativos, motivoPrecioPrueba, tablasOperativas } from '@simce/dominio';

const json = (dato) => (typeof dato === 'string' ? JSON.parse(dato) : dato);
const registrosVacios = () => Object.fromEntries(tablasOperativas.map((tipo) => [tipo, []]));
const inicial = () => ({
  registros: registrosVacios(),
  eventos: [],
  recibos: {},
  conflictos: {},
  series: {},
});

function sesionDatos(estado, trx, catalogo, cache) {
  const local = trx ? null : (estado.operacion ??= inicial());
  let completos;
  let pendiente;
  let escrituraIniciada = false;
  const cursorActual = async () =>
    Number((await trx('operacion_eventos').max({ cursor: 'cursor' }).first())?.cursor ?? 0);
  async function leerCompletos() {
    if (completos) return completos;
    const cursor = await cursorActual();
    if (cache.valor?.cursor === cursor) completos = cache.valor.registros;
    else {
      completos = registrosVacios();
      for (const fila of await trx('operacion_registros').select('tipo', 'documento'))
        completos[fila.tipo].push(json(fila.documento));
      if (escrituraIniciada) pendiente = { cursor, registros: completos };
      else if (!cache.valor || cursor >= cache.valor.cursor)
        cache.valor = { cursor, registros: completos };
    }
    return completos;
  }
  return {
    estado,
    confirmarCache() {
      // Se publica únicamente después del commit. Cada transacción valida el cursor
      // de MySQL para detectar escrituras efectuadas por otra instancia de la API.
      if (pendiente && (!cache.valor || pendiente.cursor >= cache.valor.cursor))
        cache.valor = pendiente;
    },
    async catalogo() {
      const datos = await catalogo.leerEn(estado, trx);
      return {
        ...datos,
        precios: datos.precios.map(
          ({ uuid, producto_uuid, precio_kg_centavos, vigente_desde, motivo }) => ({
            uuid,
            producto_uuid,
            precio_kg_centavos,
            vigente_desde,
            ...(motivo === motivoPrecioPrueba && { simulado: true }),
          }),
        ),
      };
    },
    async registros(filtro) {
      if (!trx && !filtro) return local.registros;
      const salida = registrosVacios();
      if (!trx) {
        salida[filtro.tipo] = local.registros[filtro.tipo].filter((r) => r.uuid === filtro.uuid);
        return salida;
      }
      const registros = await leerCompletos();
      if (!filtro) return registros;
      salida[filtro.tipo] = registros[filtro.tipo].filter((r) => r.uuid === filtro.uuid);
      return salida;
    },
    async recibo(uuid) {
      if (!trx) return local.recibos[uuid];
      const fila = await trx('operacion_recibos').where({ uuid }).first();
      return fila && { ...fila, resultado: json(fila.resultado) };
    },
    async guardarRecibo(uuid, recibo, conflicto) {
      if (!trx) {
        local.recibos[uuid] = recibo;
        if (conflicto) local.conflictos[uuid] = conflicto;
        return;
      }
      await trx('operacion_recibos').insert({
        uuid,
        ...recibo,
        resultado: JSON.stringify(recibo.resultado),
      });
      if (conflicto)
        await trx('operacion_conflictos').insert({
          uuid,
          autor_uuid: recibo.autor_uuid,
          documento: JSON.stringify(conflicto),
        });
    },
    async guardarCambios(cambios, eventos) {
      if (!trx) {
        aplicarCambiosOperativos(local.registros, cambios);
        local.eventos.push({ cursor: local.eventos.length + 1, cambios: eventos });
        return;
      }
      escrituraIniciada = true;
      for (const { tipo, registro } of cambios) {
        const llave = { tipo, uuid: registro.uuid };
        const datos = {
          documento: JSON.stringify(registro),
          folio: tipo === 'remisiones' ? (registro.folioFinal ?? null) : null,
        };
        const actualizado = await trx('operacion_registros').where(llave).update(datos);
        if (!actualizado) await trx('operacion_registros').insert({ ...llave, ...datos });
      }
      const [cursor] = await trx('operacion_eventos').insert({ cambios: JSON.stringify(eventos) });
      if (completos) {
        const siguientes = Object.fromEntries(
          Object.entries(completos).map(([tipo, filas]) => [tipo, [...filas]]),
        );
        aplicarCambiosOperativos(siguientes, cambios);
        completos = siguientes;
        pendiente = { cursor: Number(cursor), registros: siguientes };
      }
    },
    async pagina(cursor, limite) {
      if (!trx) return local.eventos.slice(cursor, cursor + limite);
      const filas = await trx('operacion_eventos')
        .where('cursor', '>', cursor)
        .orderBy('cursor')
        .limit(limite);
      return filas.map((fila) => ({ cursor: Number(fila.cursor), cambios: json(fila.cambios) }));
    },
    async cursorActual() {
      if (!trx) return local.eventos.length;
      return Number(
        (await trx('operacion_eventos').max({ cursor: 'cursor' }).first())?.cursor ?? 0,
      );
    },
    async conflictos(autorUuid) {
      if (!trx)
        return Object.values(local.conflictos).filter(
          (c) => !autorUuid || c.comando.autorUuid === autorUuid,
        );
      const consulta = trx('operacion_conflictos');
      if (autorUuid) consulta.where({ autor_uuid: autorUuid });
      return (await consulta.select('documento')).map(({ documento }) => json(documento));
    },
    async guardarResolucion(conflicto) {
      if (!trx) local.conflictos[conflicto.uuid] = conflicto;
      else
        await trx('operacion_conflictos')
          .where({ uuid: conflicto.uuid })
          .update({ documento: JSON.stringify(conflicto) });
    },
    async guardarPdf(uuid, archivo) {
      if (!trx) {
        local.pdf ??= {};
        if (Object.hasOwn(local.pdf, uuid)) throw new Error('El PDF ya existe.');
        local.pdf[uuid] = Buffer.from(archivo).toString('base64');
      } else await trx('operacion_pdf').insert({ uuid, archivo: Buffer.from(archivo) });
    },
    async obtenerPdf(uuid) {
      if (!trx) return local.pdf?.[uuid] ? Buffer.from(local.pdf[uuid], 'base64') : null;
      return (await trx('operacion_pdf').where({ uuid }).first())?.archivo ?? null;
    },
    async siguienteFolio(serie, momento) {
      if (!trx) {
        const numero = (local.series[serie] ?? 0) + 1;
        local.series[serie] = numero;
        return numero;
      }
      const contadores = () => trx('consecutivos_folio');
      await contadores().insert({ serie, valor: 0 }).onConflict('serie').ignore();
      const actual = await contadores().where({ serie }).forUpdate().first();
      const numero = Number(actual.valor) + 1;
      await contadores()
        .where({ serie })
        .update({ valor: numero, actualizado_en: new Date(momento) });
      return numero;
    },
  };
}

export function crearAlmacenOperacion(almacen, catalogo, db) {
  const cache = { valor: null };
  return {
    async leer(funcion) {
      if (db) return db.transaction((trx) => funcion(sesionDatos(null, trx, catalogo, cache)));
      return funcion(sesionDatos(await almacen.leer(), null, catalogo));
    },
    async cambiar(funcion) {
      let sesion;
      const resultado = await almacen.cambiar((estado, trx) => {
        sesion = sesionDatos(estado, trx, catalogo, cache);
        return funcion(sesion);
      });
      sesion.confirmarCache();
      return resultado;
    },
  };
}
