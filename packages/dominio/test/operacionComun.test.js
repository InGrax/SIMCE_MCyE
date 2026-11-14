import { expect, it } from 'vitest';
import {
  aplicarCambiosOperativos,
  aplicarComandoOperativo,
  validarComandoOperativo,
  fechaOperativa,
  gramosDesdeDecimal,
  textoOperativo,
  uuidOperativo,
  buscarOperativo,
  hoyOperativo,
} from '../src/index.js';
import { escenario } from './operacion.fixture.js';

it.each([
  undefined,
  null,
  [],
  {},
  { tipo: 'DESCONOCIDO' },
  { ocurridaEn: 'invalido' },
  { payload: [] },
  { secuencia: 0 },
  { versionBase: -1 },
])('rechaza contratos inválidos %j', (cambio) => {
  const s = escenario();
  const orden =
    cambio && !Array.isArray(cambio)
      ? {
          ...s.comando('CREAR_LOTE', s.lote()),
          ...cambio,
          ...(Object.keys(cambio).length ? {} : { agregadoId: '' }),
        }
      : cambio;
  expect(() => validarComandoOperativo(orden)).toThrow();
});
it('deniega roles ajenos y suplantación de autor', () => {
  const s = escenario();
  const orden = s.comando('CREAR_LOTE', s.lote());
  for (const usuario of [
    { ...s.contexto.usuario, rol: 'editor' },
    { ...s.contexto.usuario, id: s.comando().operacionUuid },
  ])
    expect(() => aplicarComandoOperativo(s.estado, orden, { ...s.contexto, usuario })).toThrowError(
      expect.objectContaining({ codigo: 'SIN_PERMISO' }),
    );
});
it('convierte cantidades y valida fechas, texto y catálogo', () => {
  expect(gramosDesdeDecimal('1')).toBe(1000);
  expect(gramosDesdeDecimal(' 0.470 ')).toBe(470);
  for (const valor of [null, '-1', '1.0001', '1,5'])
    expect(() => gramosDesdeDecimal(valor)).toThrowError(
      expect.objectContaining({ codigo: 'PESO_FORMATO' }),
    );
  expect(fechaOperativa('2024-02-29')).toBe('2024-02-29');
  for (const valor of [null, '2026-02-29', '2026-13-01', 'xx'])
    expect(() => fechaOperativa(valor)).toThrowError(
      expect.objectContaining({ codigo: 'FECHA_INVALIDA' }),
    );
  expect(hoyOperativo(new Date('2026-11-14T02:00:00Z'))).toBe('2026-11-13');
  expect(hoyOperativo()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(textoOperativo(' área ', 'Área')).toBe('área');
  for (const valor of [null, '', 'a\nb', 'a'.repeat(121)])
    expect(() => textoOperativo(valor, 'Área')).toThrow();
  expect(() => uuidOperativo(123)).toThrow();
  const fila = { uuid: 'id', activo: false };
  expect(buscarOperativo([fila], 'id', 'Producto')).toBe(fila);
  expect(() => buscarOperativo([fila], 'id', 'Producto', { activo: true })).toThrowError(
    expect.objectContaining({ codigo: 'REGISTRO_INACTIVO' }),
  );
  expect(() => buscarOperativo([], 'id', 'Producto')).toThrowError(
    expect.objectContaining({ codigo: 'REGISTRO_NO_ENCONTRADO' }),
  );
});
it('aplica réplica ordenada, deduplica versiones e impide resucitar bajas', () => {
  const estado = { remisiones: [] };
  const cambio = (registro, extra = {}) =>
    aplicarCambiosOperativos(estado, [
      { tipo: 'remisiones', registro: { uuid: 'r', ...registro }, ...extra },
    ]);
  cambio({ version: 1, renglones: [] });
  cambio({ version: 2 }, { agregarRenglon: { uuid: 'fila' } });
  cambio({ version: 2 }, { agregarRenglon: { uuid: 'fila' } });
  expect(estado.remisiones[0].renglones).toEqual([{ uuid: 'fila' }]);
  expect(() => cambio({ version: 4 }, { quitarRenglon: 'fila' })).toThrowError(
    expect.objectContaining({ codigo: 'REPLICA_INCOMPLETA' }),
  );
  cambio({ version: 3 }, { quitarRenglon: 'fila' });
  expect(estado.remisiones[0].renglones).toEqual([]);
  cambio({ version: 2, eliminado: true });
  expect(estado.remisiones).toHaveLength(1);
  cambio({ version: 4, eliminado: true });
  cambio({ version: 3, renglones: [] });
  expect(estado.remisiones).toEqual([]);
  cambio({ version: 5, eliminado: true });
  expect(estado.bajas.remisiones.r).toBe(5);
  cambio({ version: 6, renglones: [] });
  cambio({ version: 5 });
  expect(estado.remisiones[0].version).toBe(6);
});
