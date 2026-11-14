import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import { crearServicioOperacion } from '../../packages/api/src/operacion/servicio.js';
import { crearAlmacenOperacion } from '../../packages/api/src/operacion/almacen.js';
import { crearAlmacenCatalogo } from '../../packages/api/src/catalogo/almacen.js';

export async function prepararEmision(almacen, db) {
  const usuario = { id: randomUUID(), rol: 'responsable', activo: true, debeCambiar: false };
  await almacen.cambiar((s) => s.usuarios.push(usuario));
  const catalogo = crearAlmacenCatalogo(almacen, db);
  const guardar = (tipo, fila) =>
    catalogo.guardar(usuario, () => ({ tipo, fila, accion: 'DATOS_PRUEBA' }));
  const fila = (nombre) => ({ uuid: randomUUID(), nombre, activo: true, version: 1 });
  const linea = await guardar('lineas', fila('Línea CP-32'));
  const especie = await guardar('especies', fila('Especie CP-32'));
  const producto = await guardar('productos', {
    ...fila('Producto CP-32'),
    linea_uuid: linea.uuid,
    especie_uuid: especie.uuid,
    plu: String(randomInt(1, 999999)).padStart(6, '0'),
    presentacion: 'Prueba',
  });
  const destino = await guardar('destinos', fila('Destino CP-32'));
  const precio = await guardar('precios', {
    uuid: randomUUID(),
    producto_uuid: producto.uuid,
    precio_kg_centavos: 18500,
    vigente_desde: '2026-01-01',
    revision_documentos: false,
  });
  const momento = '2026-11-14T18:00:00.000Z';
  const servicio = (cms, conexion) =>
    crearServicioOperacion(
      crearAlmacenOperacion(cms, crearAlmacenCatalogo(cms, conexion), conexion),
      () => momento,
    );
  const comando = (tipo, payload, agregadoId, versionBase) => ({
    tipo,
    payload,
    agregadoId,
    versionBase,
    operacionUuid: randomUUID(),
    autorUuid: usuario.id,
    dispositivoUuid: randomUUID(),
    secuencia: versionBase + 1,
    ocurridaEn: momento,
  });
  const comandos = () => {
    const agregadoId = randomUUID();
    return [
      comando('CREAR_REMISION', { fecha: '2026-11-14', destinoUuid: destino.uuid }, agregadoId, 0),
      comando(
        'AGREGAR_RENGLON',
        {
          origen: 'MANUAL',
          productoUuid: producto.uuid,
          precioUuid: precio.uuid,
          fuentePrecio: 'Prueba CP-32',
          gramos: 1000,
          renglonUuid: randomUUID(),
          partidaUuid: randomUUID(),
        },
        agregadoId,
        1,
      ),
      comando('CERRAR_REMISION', { documentoUuid: randomUUID() }, agregadoId, 2),
    ];
  };
  async function cerrar(cms, conexion, lista = comandos()) {
    let resultado;
    for (const c of lista) {
      resultado = await servicio(cms, conexion).procesar(c, usuario);
      assert.equal(resultado.estado, 'APLICADA', resultado.mensaje);
    }
    return {
      comandos: lista,
      remision: resultado.cambios.find((c) => c.tipo === 'remisiones').registro,
    };
  }
  return { usuario, catalogo, servicio, comandos, cerrar };
}
