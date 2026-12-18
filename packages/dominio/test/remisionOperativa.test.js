import { describe, expect, it } from 'vitest';
import {
  calcularRenglon,
  identificarEtiqueta,
  agruparPartidas,
  saldoPorProducto,
} from '../src/index.js';
import { escenario } from './operacion.fixture.js';

describe('captura y cierre operativo', () => {
  it('distingue el simulador de una confirmación física y mantiene la validación del precio', () => {
    const s = escenario();
    s.precio.simulado = true;
    s.precio.vigente_desde = '2026-11-01';
    s.crearRemision();
    const datos = s.renglon({
      automatico: true,
      origen: 'ESCANEO',
      codigo: '2010101086955',
      versionProducto: 1,
      versionPerfil: 'EAN13-6PLU-5IMP-v1',
    });
    expect(() => s.cambiarRemision('AGREGAR_RENGLON', datos)).toThrowError(
      expect.objectContaining({ codigo: 'PRECIO_SIN_PROGRAMAR' }),
    );
    s.producto.precio_bascula_uuid = s.precio.uuid;
    const { renglones } = s.cambiarRemision('AGREGAR_RENGLON', datos);
    expect(renglones[0].fuentePrecio).toBe('Simulador de báscula (prueba)');
  });

  it('requiere la programación vigente y resuelve una lectura pendiente en el mismo guardado', () => {
    const s = escenario();
    s.precio.vigente_desde = '2026-11-01';
    s.crearRemision();
    const datos = s.renglon({
      automatico: true,
      origen: 'ESCANEO',
      codigo: '2010101086955',
      versionProducto: 1,
      versionPerfil: 'EAN13-6PLU-5IMP-v1',
    });
    expect(() => s.cambiarRemision('AGREGAR_RENGLON', datos)).toThrowError(
      expect.objectContaining({ codigo: 'PRECIO_SIN_PROGRAMAR' }),
    );
    const etiquetaUuid = s.comando().operacionUuid;
    s.cambiarRemision('APARTAR_ETIQUETA', {
      etiquetaUuid,
      codigo: datos.codigo,
      motivo: 'Por verificar',
    });
    expect(() => s.cambiarRemision('CERRAR_REMISION')).toThrowError(
      expect.objectContaining({ codigo: 'ETIQUETAS_PENDIENTES' }),
    );
    s.producto.precio_bascula_uuid = s.precio.uuid;
    const remision = s.cambiarRemision('AGREGAR_RENGLON', { ...datos, etiquetaUuid });
    expect(remision.etiquetasPendientes).toEqual([]);
    expect(remision.renglones).toMatchObject([
      { gramos: 470, centavos: 8695, fuentePrecio: 'Programación confirmada de báscula' },
    ]);
    s.estado.catalogo.precios.push({
      ...s.precio,
      vigente_desde: '2026-11-14',
      precio_kg_centavos: 19500,
      uuid: s.comando().operacionUuid,
    });
    expect(() =>
      s.cambiarRemision('AGREGAR_RENGLON', { ...datos, confirmarRepeticion: true }),
    ).toThrowError(expect.objectContaining({ codigo: 'PRECIO_SIN_PROGRAMAR' }));
  });
  it('pide revisar una lectura diferida o con reloj atrasado al cambiar de tarifa', () => {
    const s = escenario();
    s.precio.vigente_desde = '2026-11-01';
    s.producto.precio_bascula_uuid = s.precio.uuid;
    const fechaLectura = '2026-11-13T18:00:00Z';
    const contexto = { ...s.contexto, fechaLectura };
    const lectura = s.renglon({
      automatico: true,
      origen: 'ESCANEO',
      codigo: '2010101086955',
      versionProducto: 1,
      versionPerfil: 'EAN13-6PLU-5IMP-v1',
    });
    expect(calcularRenglon(s.estado, lectura, contexto)).toMatchObject({
      gramos: 470,
      precioUuid: s.precio.uuid,
    });
    s.estado.catalogo.precios.push({
      ...s.precio,
      uuid: s.comando().operacionUuid,
      vigente_desde: '2026-11-14',
      precio_kg_centavos: 19500,
    });
    expect(() => calcularRenglon(s.estado, lectura, contexto)).toThrowError(
      expect.objectContaining({ codigo: 'PRECIO_BASCULA_CAMBIO' }),
    );
    expect(() => calcularRenglon(s.estado, lectura, s.contexto)).toThrowError(
      expect.objectContaining({ codigo: 'PRECIO_SIN_PROGRAMAR' }),
    );
    expect(calcularRenglon(s.estado, s.renglon(), contexto)).toMatchObject({
      fuentePrecio: 'Etiqueta verificada',
      precioUuid: s.precio.uuid,
    });
  });
  it('cierra, congela precios y cancela con una reversión por salida', () => {
    const s = escenario();
    s.ejecutar(s.comando('ABRIR_EXISTENCIA', s.inventario()));
    s.crearRemision();
    s.cambiarRemision('AGREGAR_RENGLON', s.renglon());
    s.cambiarRemision('AGREGAR_RENGLON', s.renglon({ gramos: 530 }));
    const cerrada = s.cambiarRemision('CERRAR_REMISION', {
      documentoUuid: s.comando().operacionUuid,
    });
    expect(cerrada).toMatchObject({ estado: 'CERRADA', faltantes: [] });
    expect(s.estado.documentos[0]).toMatchObject({
      tipo: 'PROVISIONAL',
      remisionUuid: cerrada.uuid,
      folio: cerrada.folioProvisional,
    });
    expect(saldoPorProducto(s.estado.movimientos).get(s.producto.uuid)).toBe(0);
    s.precio.precio_kg_centavos = 20000;
    expect(agruparPartidas(cerrada.renglones)).toMatchObject([
      { gramos: 1000, centavos: 18500, precioKgCentavos: 18500 },
    ]);
    expect(() => s.cambiarRemision('AGREGAR_RENGLON', s.renglon())).toThrowError(
      expect.objectContaining({ codigo: 'REMISION_CERRADA' }),
    );
    s.contexto.usuario.rol = 'operador';
    expect(() => s.cambiarRemision('CANCELAR_REMISION', { motivo: 'Error' })).toThrowError(
      expect.objectContaining({ codigo: 'SIN_PERMISO' }),
    );
    s.contexto.usuario.rol = 'admin';
    expect(() => s.cambiarRemision('CANCELAR_REMISION', { motivo: 'Error' })).toThrowError(
      expect.objectContaining({ codigo: 'REVERSA_INVALIDA' }),
    );
    const reversiones = cerrada.renglones.map(() => s.comando().operacionUuid);
    s.cambiarRemision('CANCELAR_REMISION', { motivo: 'Envío cancelado', reversiones });
    expect(
      s.estado.movimientos.filter((m) => m.tipo === 'REVERSA').map((m) => m.reversaDe),
    ).toEqual(cerrada.renglones.map((r) => r.uuid));
    expect(saldoPorProducto(s.estado.movimientos).get(s.producto.uuid)).toBe(1000);
    expect(() =>
      s.cambiarRemision('CANCELAR_REMISION', { motivo: 'Reintento', reversiones }),
    ).toThrowError(expect.objectContaining({ codigo: 'REMISION_CANCELADA' }));
  });

  it('edita fecha, quita renglones y exige revisión antes de cerrar con faltantes', () => {
    const s = escenario();
    s.crearRemision();
    expect(() => s.cambiarRemision('CERRAR_REMISION')).toThrowError(
      expect.objectContaining({ codigo: 'REMISION_VACIA' }),
    );
    const fila = s.renglon();
    s.cambiarRemision('AGREGAR_RENGLON', fila);
    s.cambiarRemision('QUITAR_RENGLON', { renglonUuid: fila.renglonUuid });
    expect(s.estado.remisiones[0].renglones).toEqual([]);
    s.cambiarRemision('EDITAR_REMISION', s.encabezado({ folioPapel: 'P-15', versionDestino: 1 }));
    s.cambiarRemision('AGREGAR_RENGLON', s.renglon());
    s.cambiarRemision('EDITAR_REMISION', s.encabezado({ fecha: '2026-11-15' }));
    expect(() => s.cambiarRemision('CERRAR_REMISION')).toThrowError(
      expect.objectContaining({ codigo: 'REVISION_REQUERIDA' }),
    );
    const cerrada = s.cambiarRemision('CERRAR_REMISION', {
      confirmarFecha: true,
      documentoUuid: s.comando().operacionUuid,
    });
    expect(cerrada.faltantes).toMatchObject([{ productoUuid: s.producto.uuid, gramos: 470 }]);
  });

  it('conserva la captura manual pendiente y bloquea su cierre', () => {
    const s = escenario();
    s.crearRemision();
    s.cambiarRemision('AGREGAR_RENGLON', s.renglon({ precioUuid: undefined, centavos: 8695 }));
    expect(s.estado.remisiones[0].renglones[0]).toMatchObject({
      gramos: 470,
      centavos: 8695,
      precioUuid: null,
      fuentePrecio: null,
    });
    expect(() => s.cambiarRemision('CERRAR_REMISION')).toThrowError(
      expect.objectContaining({ codigo: 'PARTIDA_SIN_PRECIO' }),
    );
  });

  it('permite al autor cancelar su borrador y deniega a otro operador', () => {
    const s = escenario();
    s.crearRemision();
    s.contexto.usuario.rol = 'operador';
    const autor = s.contexto.usuario.id;
    s.contexto.usuario.id = s.comando().operacionUuid;
    expect(() => s.cambiarRemision('CANCELAR_REMISION', { motivo: 'Prueba' })).toThrowError(
      expect.objectContaining({ codigo: 'SIN_PERMISO' }),
    );
    s.contexto.usuario.id = autor;
    expect(s.cambiarRemision('CANCELAR_REMISION', { motivo: 'Captura descartada' }).estado).toBe(
      'CANCELADA',
    );
    expect(s.estado.movimientos).toEqual([]);
  });

  it('reconstruye la etiqueta, confirma repetición y agrupa por versión de precio', () => {
    const s = escenario();
    const datos = s.renglon({
      origen: 'ESCANEO',
      codigo: '2010101086955',
      versionProducto: 1,
      versionPerfil: 'EAN13-6PLU-5IMP-v1',
    });
    const primera = calcularRenglon(s.estado, datos, s.contexto);
    expect(primera).toMatchObject({
      gramos: 470,
      centavos: 8695,
      perfilVersion: datos.versionPerfil,
      repetida: false,
    });
    expect(() => calcularRenglon(s.estado, datos, s.contexto, [primera])).toThrowError(
      expect.objectContaining({ codigo: 'ETIQUETA_DUPLICADA' }),
    );
    const repetida = calcularRenglon(
      s.estado,
      { ...datos, renglonUuid: s.comando().operacionUuid, confirmarRepeticion: true },
      s.contexto,
      [primera],
    );
    expect(repetida).toMatchObject({ repetida: true, partidaUuid: primera.partidaUuid });
    const otroPrecio = { ...s.precio, uuid: s.comando().operacionUuid, precio_kg_centavos: 20000 };
    s.estado.catalogo.precios.push(otroPrecio);
    const tercera = calcularRenglon(
      s.estado,
      s.renglon({ precioUuid: otroPrecio.uuid }),
      s.contexto,
      [primera, repetida],
    );
    expect(agruparPartidas([primera, repetida, tercera]).map((p) => p.centavos)).toEqual([
      17390, 9400,
    ]);
  });

  it.each([
    [{ origen: 'OTRO' }, 'ORIGEN_INVALIDO'],
    [{ origen: 'ESCANEO', codigo: '2010101086958' }, 'CODIGO_INVALIDO'],
    [{ origen: 'ESCANEO', codigo: '2000000086958' }, 'PLU_DESCONOCIDO'],
    [
      { origen: 'ESCANEO', codigo: '2010101086955', versionPerfil: 'anterior' },
      'PERFIL_DESACTUALIZADO',
    ],
    [{ precioUuid: 'ausente' }, 'PLU_SIN_PRECIO'],
    [{ fuentePrecio: '' }, 'PRECIO_ETIQUETA_NO_VERIFICADO'],
    [{ centavos: 100 }, 'TOLERANCIA_PRECIO'],
    [{ versionProducto: 0 }, 'CONFLICTO_SINCRONIZACION'],
  ])('rechaza una captura inválida %j', (datos, codigo) => {
    const s = escenario();
    const antes = structuredClone(s.estado);
    expect(() => calcularRenglon(s.estado, s.renglon(datos), s.contexto)).toThrowError(
      expect.objectContaining({ codigo }),
    );
    expect(s.estado).toEqual(antes);
  });

  it('acepta discrepancia justificada e importe manual con peso reconstruido', () => {
    const s = escenario();
    expect(
      calcularRenglon(
        s.estado,
        s.renglon({ centavos: 100, motivoRevision: 'Importe verificado en papel' }),
        s.contexto,
      ),
    ).toMatchObject({ centavos: 100, motivoRevision: 'Importe verificado en papel' });
    expect(
      calcularRenglon(s.estado, s.renglon({ gramos: undefined, centavos: 8695 }), s.contexto)
        .gramos,
    ).toBe(470);
    s.producto.activo = false;
    expect(() => identificarEtiqueta('2010101086955', s.estado.catalogo)).toThrowError(
      expect.objectContaining({ codigo: 'PLU_INACTIVO' }),
    );
  });

  it('rechaza renglones repetidos, capacidad excedida y colisiones con movimientos', () => {
    const s = escenario();
    s.crearRemision();
    const fila = s.renglon();
    s.cambiarRemision('AGREGAR_RENGLON', fila);
    expect(() => s.cambiarRemision('AGREGAR_RENGLON', fila)).toThrowError(
      expect.objectContaining({ codigo: 'UUID_INVALIDO' }),
    );
    s.estado.movimientos.push({ uuid: fila.renglonUuid });
    expect(() =>
      s.cambiarRemision('CERRAR_REMISION', { documentoUuid: s.comando().operacionUuid }),
    ).toThrowError(expect.objectContaining({ codigo: 'UUID_INVALIDO' }));
    s.estado.remisiones[0].renglones = Array(2000).fill(s.estado.remisiones[0].renglones[0]);
    expect(() => s.cambiarRemision('AGREGAR_RENGLON', s.renglon())).toThrowError(
      expect.objectContaining({ codigo: 'REMISION_LIMITE' }),
    );
  });
});
