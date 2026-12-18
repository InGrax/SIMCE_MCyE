import { expect, it } from 'vitest';
import { resumenDepartamento } from '../src/cms/resumen.js';

it('separa estados, excluye inscripciones canceladas y agrupa por mes de Ciudad de México', () => {
  const estado = {
    entradas: [
      { tipo: 'taller', publicado: {} },
      { tipo: 'taller' },
      { tipo: 'area', publicado: {} },
    ],
    inscripciones: ['confirmada', 'asistio', 'cancelada'].map((estado) => ({ estado })),
    consultasTalleres: [
      { estado: 'aceptada', creadoEn: '2026-01-01T05:59:00Z' },
      { estado: 'pendiente', creadoEn: '2026-01-01T06:00:00Z' },
      { estado: 'respondida', creadoEn: '2025-07-01T16:00:00Z' },
    ],
    intereses: [
      { estado: 'rechazada', creadoEn: '2025-08-01T06:00:00Z' },
      { estado: 'pendiente', creadoEn: '2026-01-02T07:00:00Z' },
      { estado: 'cancelada' },
    ],
  };
  const datos = resumenDepartamento(estado, null, new Date('2026-02-01T05:30:00Z'));
  expect(datos.talleresPublicados).toBe(1);
  expect(datos.inscripciones).toBe(2);
  expect(datos.solicitudes).toEqual({ consultas: 1, intereses: 1, atendidas: 3, canceladas: 1 });
  expect(datos.meses.map((m) => [m.mes, m.consultas, m.intereses])).toEqual([
    ['2025-08', 0, 1],
    ['2025-09', 0, 0],
    ['2025-10', 0, 0],
    ['2025-11', 0, 0],
    ['2025-12', 1, 0],
    ['2026-01', 1, 1],
  ]);
});

it('suma gramos y usa las fechas de operación y cancelación de los reportes', () => {
  const fecha = '2026-01-03';
  const envio = { fecha, cerradaEn: fecha, renglones: [{ gramos: 1800 }, { gramos: 200 }] };
  const operacion = {
    catalogo: { productos: [{ activo: true }, { activo: false }] },
    lotes: [
      { fecha, gramos: 5530 },
      { fecha: '2026-01-05', gramos: 8000 },
    ],
    remisiones: [
      envio,
      { ...envio, cancelacion: { fecha } },
      { fecha },
      { ...envio, fecha: '2025-12-20' },
    ],
    movimientos: [
      { fecha, productoUuid: 'p', gramos: 5530, direccion: 1 },
      { fecha, productoUuid: 'p', gramos: 2000, direccion: -1 },
      { fecha, productoUuid: 'p', gramos: 5, direccion: -1, tipo: 'MERMA' },
      { fecha: '2026-01-05', productoUuid: 'p', gramos: 8000, direccion: 1 },
    ],
  };
  const datos = resumenDepartamento({ entradas: [] }, operacion, new Date('2026-01-04T08:00:00Z'));
  expect(datos.operacion).toEqual({
    existencias: 3525,
    remisiones: 1,
    productosActivos: 1,
    merma: 5,
  });
  expect(datos.meses.at(-1)).toMatchObject({ produccion: 5530, salidas: 2000 });
  expect(datos.meses.at(-2)).toMatchObject({ produccion: 0, salidas: 2000 });
});
