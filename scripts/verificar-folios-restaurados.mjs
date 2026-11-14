import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { AlmacenCmsArchivo } from '../packages/api/src/cms/almacen.js';
import { crearAlmacenCatalogo } from '../packages/api/src/catalogo/almacen.js';
import { crearAlmacenOperacion } from '../packages/api/src/operacion/almacen.js';
import { crearServicioOperacion } from '../packages/api/src/operacion/servicio.js';
import {
  exportarCorteOperativo,
  conciliarCorteOperativo,
} from '../packages/api/src/operacion/recuperacion.js';
import { cifrarCorte, abrirCorte } from './lib/corte-cifrado.mjs';

// CP-32: una instantánea anterior no conoce los folios emitidos después del corte.
// Debe existir conciliación o bloqueo de nuevos cierres antes de reabrir la operación.
const carpeta = await mkdtemp(join(tmpdir(), 'simce-folios-restaurados-'));
const usuario = { id: randomUUID(), rol: 'responsable', activo: true, debeCambiar: false };
const producto = randomUUID();
const destino = randomUUID();
const precio = randomUUID();
const momento = '2026-11-14T18:00:00Z';
const servicio = (almacen) =>
  crearServicioOperacion(
    crearAlmacenOperacion(almacen, crearAlmacenCatalogo(almacen)),
    () => momento,
  );
async function cerrar(operacion, comandos = []) {
  const agregadoId = randomUUID();
  const datos = [
    ['CREAR_REMISION', { fecha: '2026-11-14', destinoUuid: destino }],
    [
      'AGREGAR_RENGLON',
      {
        origen: 'MANUAL',
        productoUuid: producto,
        precioUuid: precio,
        fuentePrecio: 'Prueba sintética',
        gramos: 1000,
        renglonUuid: randomUUID(),
        partidaUuid: randomUUID(),
      },
    ],
    ['CERRAR_REMISION', { documentoUuid: randomUUID() }],
  ];
  let resultado;
  for (const [versionBase, [tipo, payload]] of datos.entries()) {
    const comando = {
      tipo,
      payload,
      agregadoId,
      versionBase,
      operacionUuid: randomUUID(),
      autorUuid: usuario.id,
      dispositivoUuid: randomUUID(),
      secuencia: versionBase + 1,
      ocurridaEn: momento,
    };
    comandos.push(comando);
    resultado = await operacion.procesar(comando, usuario);
    assert.equal(resultado.estado, 'APLICADA');
  }
  return resultado.cambios.find((c) => c.tipo === 'remisiones').registro;
}
try {
  const origen = new AlmacenCmsArchivo(join(carpeta, 'origen.json'));
  await origen.cambiar((s) => {
    s.usuarios = [usuario];
    s.catalogoOperativo = {
      lineas: [],
      especies: [],
      productos: [{ uuid: producto, nombre: 'Producto sintético', activo: true }],
      destinos: [{ uuid: destino, nombre: 'Destino sintético', activo: true }],
      precios: [{ uuid: precio, producto_uuid: producto, precio_kg_centavos: 18500 }],
    };
  });
  const copiaAnterior = await origen.leer();
  const comandos = [];
  const emitida = await cerrar(servicio(origen), comandos);
  const corte = await exportarCorteOperativo(origen, crearAlmacenCatalogo(origen));
  const clave = randomBytes(32);
  const cifrado = cifrarCorte(corte, clave);
  assert.throws(() => abrirCorte(cifrado, randomBytes(32)));
  const alterado = Buffer.from(cifrado);
  alterado[alterado.length - 1] ^= 1;
  assert.throws(() => abrirCorte(alterado, clave));
  const restaurado = new AlmacenCmsArchivo(join(carpeta, 'restaurado.json'), copiaAnterior);
  await restaurado.cambiar(() => {});
  const antes = await restaurado.leer();
  await assert.rejects(cerrar(servicio(restaurado)), { codigo: 'RECONCILIACION_REQUERIDA' });
  assert.deepEqual(await restaurado.leer(), antes);
  const opciones = {
    confirmarCorteCompleto: true,
    motivo: 'Conciliación sintética contra todas las emisiones de origen',
  };
  await assert.rejects(conciliarCorteOperativo(restaurado, corte), {
    codigo: 'RECUPERACION_INVALIDA',
  });
  await assert.rejects(
    conciliarCorteOperativo(restaurado, { ...corte, origen: randomUUID() }, opciones),
    { codigo: 'RECUPERACION_INVALIDA' },
  );
  const roto = structuredClone(corte);
  roto.operacion.pdf[emitida.definitivoUuid] = Buffer.from('%PDF-corrupto').toString('base64');
  await assert.rejects(conciliarCorteOperativo(restaurado, roto, opciones), {
    codigo: 'RECUPERACION_INVALIDA',
  });
  assert.deepEqual(await restaurado.leer(), antes);
  await conciliarCorteOperativo(restaurado, abrirCorte(cifrado, clave), opciones);
  assert.deepEqual((await restaurado.leer()).operacion, corte.operacion);
  assert.equal((await conciliarCorteOperativo(restaurado, corte, opciones)).repetida, true);
  const repetida = await servicio(restaurado).procesar(comandos.at(-1), usuario);
  assert.equal(repetida.repetida, true);
  assert.equal(
    repetida.cambios.find((c) => c.tipo === 'remisiones').registro.folioFinal,
    emitida.folioFinal,
  );
  assert.deepEqual(
    await servicio(restaurado).pdf(emitida.definitivoUuid),
    await servicio(origen).pdf(emitida.definitivoUuid),
  );
  const nueva = await cerrar(servicio(restaurado));
  assert.equal(nueva.folioFinal, 'REM-2026-000002');
  const reporte = {
    caso: 'CP-32',
    fecha: new Date().toISOString(),
    almacenamiento: 'Instantánea de archivo aislada',
    folioEmitidoTrasElRespaldo: emitida.folioFinal,
    folioTrasRestaurar: nueva.folioFinal,
    remisionesDistintas: emitida.uuid !== nueva.uuid,
    cierreBloqueadoAntesDeConciliar: true,
    documentosYRecibosOriginalesConservados: true,
    corteCifradoYAlteracionesRechazadas: true,
    aprobado: emitida.folioFinal !== nueva.folioFinal,
  };
  const evidencias = resolve('artifacts/fase-4');
  await mkdir(evidencias, { recursive: true });
  await writeFile(join(evidencias, 'folios-restaurados.json'), JSON.stringify(reporte, null, 2));
  console.log(JSON.stringify(reporte));
  if (!reporte.aprobado) {
    console.error(
      'CP-32 pendiente: una copia antigua permite reutilizar un folio emitido después del respaldo.',
    );
    process.exitCode = 1;
  }
} finally {
  if (
    dirname(carpeta) === resolve(tmpdir()) &&
    carpeta.startsWith(join(resolve(tmpdir()), 'simce-folios-restaurados-'))
  )
    await rm(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
