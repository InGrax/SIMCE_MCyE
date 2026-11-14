import { randomUUID } from 'node:crypto';
import { aplicarCambiosOperativos, aplicarComandoOperativo } from '../src/index.js';

export function escenario() {
  const producto = {
    uuid: randomUUID(),
    plu: '010101',
    nombre: 'Producto sintético',
    activo: true,
    version: 1,
    linea_uuid: randomUUID(),
  };
  const destino = { uuid: randomUUID(), nombre: 'Destino sintético', activo: true, version: 1 };
  const precio = { uuid: randomUUID(), producto_uuid: producto.uuid, precio_kg_centavos: 18500 };
  const contexto = {
    usuario: { id: randomUUID(), rol: 'responsable' },
    momento: '2026-11-14T18:00:00Z',
  };
  const estado = {
    catalogo: { productos: [producto], destinos: [destino], precios: [precio] },
    lotes: [],
    movimientos: [],
    remisiones: [],
    documentos: [],
  };
  const comando = (tipo, payload = {}, opciones = {}) => ({
    tipo,
    payload,
    operacionUuid: randomUUID(),
    agregadoId: randomUUID(),
    autorUuid: contexto.usuario.id,
    dispositivoUuid: randomUUID(),
    secuencia: 1,
    versionBase: 0,
    ocurridaEn: contexto.momento,
    ...opciones,
  });
  const ejecutar = (orden) => {
    const cambios = aplicarComandoOperativo(estado, orden, contexto);
    aplicarCambiosOperativos(estado, cambios);
    return cambios[0].registro;
  };
  const inventario = (extra = {}) => ({
    productoUuid: producto.uuid,
    fecha: '2026-11-14',
    gramos: 1000,
    motivo: 'Conciliación sintética',
    ...extra,
  });
  const lote = (extra = {}) =>
    inventario({
      caducidad: '2026-12-01',
      area: 'Taller',
      responsable: 'Persona sintética',
      piezas: 2,
      ...extra,
    });
  const encabezado = (extra = {}) => ({ fecha: '2026-11-14', destinoUuid: destino.uuid, ...extra });
  const renglon = (extra = {}) => ({
    origen: 'MANUAL',
    productoUuid: producto.uuid,
    precioUuid: precio.uuid,
    fuentePrecio: 'Etiqueta verificada',
    gramos: 470,
    renglonUuid: randomUUID(),
    partidaUuid: randomUUID(),
    ...extra,
  });
  const crearRemision = () => ejecutar(comando('CREAR_REMISION', encabezado()));
  const cambiarRemision = (tipo, payload = {}) => {
    const remision = estado.remisiones[0];
    return ejecutar(
      comando(tipo, payload, { agregadoId: remision.uuid, versionBase: remision.version }),
    );
  };
  return {
    estado,
    contexto,
    producto,
    destino,
    precio,
    comando,
    ejecutar,
    inventario,
    lote,
    encabezado,
    renglon,
    crearRemision,
    cambiarRemision,
  };
}
