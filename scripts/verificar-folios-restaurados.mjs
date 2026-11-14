import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { AlmacenCmsArchivo } from '../packages/api/src/cms/almacen.js';
import { crearAlmacenCatalogo } from '../packages/api/src/catalogo/almacen.js';
import { crearAlmacenOperacion } from '../packages/api/src/operacion/almacen.js';
import { crearServicioOperacion } from '../packages/api/src/operacion/servicio.js';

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
async function cerrar(operacion) {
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
    resultado = await operacion.procesar(
      {
        tipo,
        payload,
        agregadoId,
        versionBase,
        operacionUuid: randomUUID(),
        autorUuid: usuario.id,
        dispositivoUuid: randomUUID(),
        secuencia: versionBase + 1,
        ocurridaEn: momento,
      },
      usuario,
    );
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
  const emitida = await cerrar(servicio(origen));
  const restaurado = new AlmacenCmsArchivo(join(carpeta, 'restaurado.json'), copiaAnterior);
  const nueva = await cerrar(servicio(restaurado));
  const reporte = {
    caso: 'CP-32',
    fecha: new Date().toISOString(),
    almacenamiento: 'Instantánea de archivo aislada',
    folioEmitidoTrasElRespaldo: emitida.folioFinal,
    folioTrasRestaurar: nueva.folioFinal,
    remisionesDistintas: emitida.uuid !== nueva.uuid,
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
