import { createHash, randomUUID } from 'node:crypto';
import { aplicarCambiosOperativos, tablasOperativas } from '@simce/dominio';
import { ErrorApi } from '../errores.js';
import { auditar } from '../cms/contenido.js';
import { serializarEstable } from '../servicios/sincronizarOperacion.js';

const tablasCatalogo = {
  lineas: 'lineas_producto',
  especies: 'especies',
  destinos: 'destinos',
  productos: 'productos_operativos',
  precios: 'precios_producto',
};
const json = (valor) => (typeof valor === 'string' ? JSON.parse(valor) : valor);
const huella = (valor) => createHash('sha256').update(valor).digest('hex');
const igual = (a, b) => serializarEstable(a) === serializarEstable(b);
const origen = (estado) => estado.entradas.find((e) => e.tipo === 'institucion')?.id;
const exigir = (condicion, mensaje) => {
  if (!condicion) throw new ErrorApi(422, 'RECUPERACION_INVALIDA', mensaje);
};
const vacio = () => ({
  registros: Object.fromEntries(tablasOperativas.map((t) => [t, []])),
  eventos: [],
  recibos: {},
  conflictos: {},
  series: {},
  pdf: {},
});

export function marcarRestauracionOperativa(estado) {
  estado.restauracionOperativa = {
    id: randomUUID(),
    estado: 'PENDIENTE',
    iniciadaEn: new Date().toISOString(),
  };
  for (const sesion of estado.sesiones ?? []) sesion.revocado = true;
  for (const enlace of estado.recuperaciones ?? []) enlace.usado = true;
  return estado;
}

export function exigirOperacionDisponible(estado) {
  if (estado.restauracionOperativa?.estado === 'PENDIENTE')
    throw new ErrorApi(
      503,
      'RECONCILIACION_REQUERIDA',
      'La base fue restaurada. Administración debe conciliar las operaciones y folios antes de continuar.',
    );
}

async function leerOperacion(estado, trx) {
  if (!trx) return structuredClone({ ...vacio(), ...estado.operacion });
  const datos = vacio();
  for (const fila of await trx('operacion_registros').select('*'))
    datos.registros[fila.tipo].push(json(fila.documento));
  datos.eventos = (await trx('operacion_eventos').orderBy('cursor')).map((f) => ({
    cursor: Number(f.cursor),
    cambios: json(f.cambios),
  }));
  for (const f of await trx('operacion_recibos'))
    datos.recibos[f.uuid] = {
      autor_uuid: f.autor_uuid,
      huella: f.huella,
      resultado: json(f.resultado),
    };
  for (const f of await trx('operacion_conflictos')) datos.conflictos[f.uuid] = json(f.documento);
  for (const f of await trx('consecutivos_folio')) datos.series[f.serie] = Number(f.valor);
  for (const f of await trx('operacion_pdf'))
    datos.pdf[f.uuid] = Buffer.from(f.archivo).toString('base64');
  return datos;
}

function validarCorte(corte) {
  exigir(
    corte?.formato === 'SIMCE:RECUPERACION:1' && typeof corte.origen === 'string',
    'El archivo no es un corte operativo compatible.',
  );
  const datos = corte.operacion;
  exigir(
    datos &&
      Array.isArray(datos.eventos) &&
      datos.recibos &&
      datos.series &&
      datos.pdf &&
      datos.conflictos,
    'Faltan datos operativos.',
  );
  exigir(
    Array.isArray(corte.auditoria) && corte.auditoria.every((e) => typeof e?.id === 'string'),
    'Falta la bitácora del corte.',
  );
  for (const mapa of [datos.recibos, datos.series, datos.pdf, datos.conflictos])
    exigir(
      typeof mapa === 'object' && !Array.isArray(mapa),
      'El corte contiene colecciones inválidas.',
    );
  for (const [serie, valor] of Object.entries(datos.series))
    exigir(
      /^REM-\d{4}$/.test(serie) && Number.isSafeInteger(valor) && valor >= 0,
      'El consecutivo no es válido.',
    );
  const reconstruido = vacio().registros;
  let cursor = 0;
  for (const evento of datos.eventos) {
    exigir(
      Number.isSafeInteger(evento.cursor) &&
        evento.cursor > cursor &&
        Array.isArray(evento.cambios),
      'La secuencia de réplica está incompleta o desordenada.',
    );
    exigir(
      evento.cambios.every(
        (c) => tablasOperativas.includes(c.tipo) && typeof c.registro?.uuid === 'string',
      ),
      'La réplica contiene un registro inválido.',
    );
    aplicarCambiosOperativos(reconstruido, evento.cambios);
    cursor = evento.cursor;
  }
  for (const tipo of tablasOperativas) {
    exigir(Array.isArray(datos.registros?.[tipo]), 'Falta una colección operativa.');
    exigir(
      datos.registros[tipo].every((r) => typeof r?.uuid === 'string'),
      'Hay registros sin identificador.',
    );
    const ordenar = (filas) => [...filas].sort((a, b) => a.uuid.localeCompare(b.uuid));
    exigir(
      igual(ordenar(reconstruido[tipo]), ordenar(datos.registros[tipo])),
      'Los registros no coinciden con la réplica conservada.',
    );
  }
  for (const tipo of Object.keys(tablasCatalogo)) {
    exigir(Array.isArray(corte.catalogo?.[tipo]), 'Falta una colección del catálogo.');
    exigir(
      new Set(corte.catalogo[tipo].map((f) => f.uuid)).size === corte.catalogo[tipo].length,
      'El catálogo contiene identificadores repetidos.',
    );
  }
  const folios = new Set();
  for (const remision of datos.registros.remisiones) {
    if (!remision.folioFinal) continue;
    const partes = /^(REM-\d{4})-(\d{6,})$/.exec(remision.folioFinal);
    exigir(partes && !folios.has(remision.folioFinal), 'Hay folios inválidos o repetidos.');
    folios.add(remision.folioFinal);
    exigir(
      Number.isSafeInteger(datos.series[partes[1]]) && datos.series[partes[1]] >= Number(partes[2]),
      'El consecutivo es menor que un folio emitido.',
    );
    for (const uuid of [remision.provisionalUuid, remision.definitivoUuid])
      exigir(
        datos.registros.documentos.some((d) => d.uuid === uuid && d.remisionUuid === remision.uuid),
        'Falta un documento de una remisión emitida.',
      );
  }
  for (const documento of datos.registros.documentos) {
    const contenido = datos.pdf[documento.uuid];
    exigir(typeof contenido === 'string', 'Falta el archivo PDF emitido.');
    const bytes = Buffer.from(contenido, 'base64');
    exigir(
      bytes.toString('base64') === contenido &&
        bytes.subarray(0, 5).toString() === '%PDF-' &&
        huella(bytes) === documento.sha256,
      'El PDF no coincide con la huella del documento emitido.',
    );
  }
  exigir(
    Object.keys(datos.pdf).length === datos.registros.documentos.length,
    'Hay PDF sin un documento asociado.',
  );
  return corte;
}

export async function exportarCorteOperativo(almacen, catalogo) {
  // El mismo bloqueo que serializa escrituras proporciona un corte consistente.
  return almacen.cambiar(
    async (estado, trx) => {
      exigirOperacionDisponible(estado);
      return validarCorte({
        formato: 'SIMCE:RECUPERACION:1',
        origen: origen(estado),
        creadoEn: new Date().toISOString(),
        catalogo: await catalogo.leerEn(estado, trx),
        operacion: await leerOperacion(estado, trx),
        auditoria: structuredClone(estado.auditoria),
      });
    },
    { auditoriaCompleta: true },
  );
}

async function insertarLotes(trx, tabla, filas) {
  for (let inicio = 0; inicio < filas.length; inicio += 100)
    await trx(tabla).insert(filas.slice(inicio, inicio + 100));
}

async function instalarCorte(estado, trx, corte) {
  const datos = corte.operacion;
  if (!trx) {
    estado.catalogoOperativo = structuredClone(corte.catalogo);
    estado.operacion = structuredClone(datos);
    return;
  }
  for (const tabla of [
    'operacion_conflictos',
    'operacion_recibos',
    'operacion_eventos',
    'operacion_pdf',
    'operacion_registros',
  ])
    await trx(tabla).del();
  for (const tabla of Object.values(tablasCatalogo).reverse()) await trx(tabla).del();
  for (const [tipo, tabla] of Object.entries(tablasCatalogo))
    await insertarLotes(trx, tabla, corte.catalogo[tipo]);
  await insertarLotes(
    trx,
    'operacion_registros',
    tablasOperativas.flatMap((tipo) =>
      datos.registros[tipo].map((registro) => ({
        tipo,
        uuid: registro.uuid,
        folio: tipo === 'remisiones' ? (registro.folioFinal ?? null) : null,
        documento: JSON.stringify(registro),
      })),
    ),
  );
  await insertarLotes(
    trx,
    'operacion_eventos',
    datos.eventos.map((e) => ({ cursor: e.cursor, cambios: JSON.stringify(e.cambios) })),
  );
  await insertarLotes(
    trx,
    'operacion_recibos',
    Object.entries(datos.recibos).map(([uuid, r]) => ({
      uuid,
      autor_uuid: r.autor_uuid,
      huella: r.huella,
      resultado: JSON.stringify(r.resultado),
    })),
  );
  await insertarLotes(
    trx,
    'operacion_conflictos',
    Object.entries(datos.conflictos).map(([uuid, c]) => ({
      uuid,
      autor_uuid: c.comando.autorUuid,
      documento: JSON.stringify(c),
    })),
  );
  await insertarLotes(
    trx,
    'operacion_pdf',
    Object.entries(datos.pdf).map(([uuid, archivo]) => ({
      uuid,
      archivo: Buffer.from(archivo, 'base64'),
    })),
  );
  for (const [serie, valor] of Object.entries(datos.series))
    await trx('consecutivos_folio').insert({ serie, valor }).onConflict('serie').merge({ valor });
}

export async function conciliarCorteOperativo(
  almacen,
  corte,
  { confirmarCorteCompleto, motivo } = {},
) {
  validarCorte(corte);
  exigir(
    confirmarCorteCompleto === true &&
      typeof motivo === 'string' &&
      motivo.trim().length >= 5 &&
      motivo.length <= 500,
    'Confirma que el corte contiene todas las emisiones hasta la interrupción y registra la evidencia de conciliación.',
  );
  const hash = huella(serializarEstable(corte));
  return almacen.cambiar(
    async (estado, trx) => {
      exigir(origen(estado) === corte.origen, 'El corte pertenece a otra instalación.');
      if (estado.restauracionOperativa?.corteSha256 === hash)
        return { repetida: true, corteSha256: hash };
      exigir(
        estado.restauracionOperativa?.estado === 'PENDIENTE',
        'La conciliación requiere una restauración pendiente.',
      );
      const actual = await leerOperacion(estado, trx);
      for (const [uuid, recibo] of Object.entries(actual.recibos))
        exigir(
          igual(corte.operacion.recibos[uuid], recibo),
          'El corte es anterior o incompatible con operaciones ya conservadas.',
        );
      const eventosCorte = new Map(corte.operacion.eventos.map((e) => [e.cursor, e]));
      for (const evento of actual.eventos)
        exigir(
          igual(eventosCorte.get(evento.cursor), evento),
          'La réplica restaurada no es un prefijo del corte.',
        );
      for (const [serie, valor] of Object.entries(actual.series))
        exigir(
          (corte.operacion.series[serie] ?? -1) >= valor,
          'La conciliación reduciría un consecutivo.',
        );
      const eventos = new Map(estado.auditoria.map((e) => [e.id, e]));
      for (const evento of corte.auditoria) {
        exigir(
          !eventos.has(evento.id) || igual(eventos.get(evento.id), evento),
          'La bitácora contiene versiones incompatibles.',
        );
        eventos.set(evento.id, evento);
      }
      await instalarCorte(estado, trx, corte);
      estado.auditoria = [...eventos.values()];
      estado.restauracionOperativa = {
        ...estado.restauracionOperativa,
        estado: 'CONCILIADA',
        corteSha256: hash,
        conciliadaEn: new Date().toISOString(),
        motivo: motivo.trim(),
      };
      auditar(estado, { id: 'sistema' }, 'CONCILIAR_OPERACION', hash);
      return {
        repetida: false,
        corteSha256: hash,
        remisiones: corte.operacion.registros.remisiones.length,
      };
    },
    { auditoriaCompleta: true },
  );
}
