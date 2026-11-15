import { describe, expect, it } from 'vitest';
import { aplicarComandoOperativo, saldoPorProducto } from '../src/index.js';
import { escenario } from './operacion.fixture.js';

describe('kardex operativo', () => {
  it('permite corrección al operador solo en la fecha de producción según el calendario de México', () => {
    const s = escenario();
    s.contexto.usuario.rol = 'operador';
    const alta = s.ejecutar(s.comando('CREAR_LOTE', s.lote()));
    // Aún es 14 de noviembre en México aunque UTC ya sea 15.
    s.contexto.momento = '2026-11-15T05:59:59.000Z';
    s.ejecutar(
      s.comando('CORREGIR_LOTE', s.lote({ area: 'Corrección del día' }), {
        agregadoId: alta.uuid,
        versionBase: 1,
      }),
    );
    s.contexto.momento = '2026-11-15T06:00:00.000Z';
    const antes = structuredClone(s.estado);
    const orden = s.comando(
      'CORREGIR_LOTE',
      s.lote({ fecha: '2026-11-15', area: 'Fuera de plazo' }),
      { agregadoId: alta.uuid, versionBase: 2, ocurridaEn: '2026-11-14T18:00:00Z' },
    );
    expect(() => s.ejecutar(orden)).toThrowError(
      expect.objectContaining({ codigo: 'SIN_PERMISO' }),
    );
    expect(s.estado).toEqual(antes);
    s.contexto.usuario.rol = 'responsable';
    expect(s.ejecutar(orden)).toMatchObject({ fecha: '2026-11-14', area: 'Fuera de plazo' });
  });
  it('corrige un lote con compensaciones y conserva el saldo al corregir solo sus datos', () => {
    const s = escenario();
    const alta = s.ejecutar(s.comando('CREAR_LOTE', s.lote()));
    const corregido = s.ejecutar(
      s.comando(
        'CORREGIR_LOTE',
        s.lote({ gramos: 1500, reversionUuid: s.comando().operacionUuid }),
        { agregadoId: alta.uuid, versionBase: 1 },
      ),
    );
    expect(s.estado.movimientos.map((m) => [m.tipo, m.direccion, m.gramos])).toEqual([
      ['PRODUCCION', 1, 1000],
      ['REVERSA', -1, 1000],
      ['PRODUCCION', 1, 1500],
    ]);
    expect(s.estado.movimientos[1].reversaDe).toBe(alta.entradaUuid);
    s.ejecutar(
      s.comando('CORREGIR_LOTE', s.lote({ gramos: 1500, area: 'Otra área' }), {
        agregadoId: alta.uuid,
        versionBase: 2,
      }),
    );
    expect(s.estado.lotes[0]).toMatchObject({
      version: 3,
      entradaUuid: corregido.entradaUuid,
      area: 'Otra área',
    });
    expect(s.estado.movimientos).toHaveLength(3);
    expect(saldoPorProducto(s.estado.movimientos).get(s.producto.uuid)).toBe(1500);
  });

  it('combina apertura, ajustes, merma y devolución y respeta la fecha de corte', () => {
    const s = escenario();
    for (const [tipo, datos] of [
      ['ABRIR_EXISTENCIA', { gramos: 5000 }],
      ['AJUSTAR_EXISTENCIA', { direccion: 1, gramos: 1000 }],
      ['AJUSTAR_EXISTENCIA', { direccion: -1, gramos: 500 }],
      ['REGISTRAR_MERMA', { gramos: 200 }],
      ['REGISTRAR_DEVOLUCION', { gramos: 100, destinoUuid: s.destino.uuid, fecha: '2026-11-15' }],
    ])
      s.ejecutar(s.comando(tipo, s.inventario(datos)));
    expect(saldoPorProducto(s.estado.movimientos).get(s.producto.uuid)).toBe(5400);
    expect(saldoPorProducto(s.estado.movimientos, '2026-11-14').get(s.producto.uuid)).toBe(5300);
    expect(s.estado.movimientos.at(-1).remisionUuid).toBeNull();
    expect(() => s.ejecutar(s.comando('ABRIR_EXISTENCIA', s.inventario()))).toThrowError(
      expect.objectContaining({ codigo: 'APERTURA_EXISTENTE' }),
    );
  });

  it.each(['ABRIR_EXISTENCIA', 'AJUSTAR_EXISTENCIA'])(
    'deniega %s al operador sin cambiar existencias',
    (tipo) => {
      const s = escenario();
      s.contexto.usuario.rol = 'operador';
      expect(() => s.ejecutar(s.comando(tipo, s.inventario({ direccion: 1 })))).toThrowError(
        expect.objectContaining({ codigo: 'SIN_PERMISO' }),
      );
      expect(s.estado.movimientos).toEqual([]);
    },
  );

  it.each([
    ['REGISTRAR_MERMA', { motivo: '' }, 'MOTIVO_REQUERIDO'],
    ['AJUSTAR_EXISTENCIA', { direccion: 0 }, 'DIRECCION_INVALIDA'],
    ['REGISTRAR_MERMA', { gramos: 0 }, 'CANTIDAD_INVALIDA'],
    ['CREAR_LOTE', { caducidad: '2026-11-13' }, 'FECHA_INVALIDA'],
    ['CORREGIR_LOTE', {}, 'REGISTRO_NO_ENCONTRADO'],
  ])('rechaza %s con datos inválidos %j', (tipo, datos, codigo) => {
    const s = escenario();
    const antes = structuredClone(s.estado);
    expect(() => s.ejecutar(s.comando(tipo, s.lote(datos)))).toThrowError(
      expect.objectContaining({ codigo }),
    );
    expect(s.estado).toEqual(antes);
  });

  it('valida la remisión de devolución y conserva el vínculo', () => {
    const s = escenario();
    s.crearRemision();
    s.cambiarRemision('AGREGAR_RENGLON', s.renglon());
    const datos = s.inventario({
      destinoUuid: s.destino.uuid,
      remisionUuid: s.estado.remisiones[0].uuid,
    });
    expect(() => s.ejecutar(s.comando('REGISTRAR_DEVOLUCION', datos))).toThrowError(
      expect.objectContaining({ codigo: 'DEVOLUCION_INVALIDA' }),
    );
    s.cambiarRemision('CERRAR_REMISION', { documentoUuid: s.comando().operacionUuid });
    expect(s.ejecutar(s.comando('REGISTRAR_DEVOLUCION', datos))).toMatchObject({
      direccion: 1,
      remisionUuid: datos.remisionUuid,
    });
  });

  it('rechaza correcciones obsoletas y una reversión ya aplicada', () => {
    const s = escenario();
    const alta = s.ejecutar(s.comando('CREAR_LOTE', s.lote()));
    const orden = s.comando(
      'CORREGIR_LOTE',
      s.lote({ gramos: 1200, reversionUuid: s.comando().operacionUuid }),
      { agregadoId: alta.uuid, versionBase: 0 },
    );
    expect(() => aplicarComandoOperativo(s.estado, orden, s.contexto)).toThrowError(
      expect.objectContaining({ codigo: 'CONFLICTO_SINCRONIZACION' }),
    );
    orden.versionBase = 1;
    s.estado.movimientos.push({ uuid: s.comando().operacionUuid, reversaDe: alta.entradaUuid });
    expect(() => aplicarComandoOperativo(s.estado, orden, s.contexto)).toThrowError(
      expect.objectContaining({ codigo: 'REVERSA_DUPLICADA' }),
    );
  });
});
