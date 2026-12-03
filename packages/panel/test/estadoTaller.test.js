import { describe, expect, it } from 'vitest';
import { hayCambiosTallerPublico } from '../src/paginas/estadoTaller.js';

const publicado = { nombre: 'Taller de prueba', descripcion: 'Higiene', estadoTaller: 'abierto' };
const inscripcion = {
  cupo: 7,
  sede: 'Sala A',
  temario: 'Higiene aplicada',
  apertura: '2026-11-07T15:00:00.000Z',
  cierre: '2026-11-12T23:00:00.000Z',
  estado: 'programado',
};
const taller = { publicado, borrador: { ...publicado }, inscripcion };

describe('cambios pendientes del taller', () => {
  it('reconoce una publicación anterior con sede y temario en la inscripción', () => {
    expect(hayCambiosTallerPublico(taller)).toBe(false);
    expect(
      hayCambiosTallerPublico(
        taller,
        { ...publicado, sede: 'Sala A', temario: 'Higiene aplicada' },
        { ...inscripcion },
      ),
    ).toBe(false);
  });

  it('distingue cambios de ficha y de cupo aunque el taller ya esté publicado', () => {
    expect(hayCambiosTallerPublico(taller, { ...publicado, descripcion: 'Nuevo programa' })).toBe(
      true,
    );
    expect(hayCambiosTallerPublico(taller, publicado, { ...inscripcion, cupo: 8 })).toBe(true);
  });

  it('distingue cerrar el registro de guardar un taller que ya estaba desactivado', () => {
    expect(hayCambiosTallerPublico(taller, publicado, null)).toBe(true);
    expect(
      hayCambiosTallerPublico(
        { ...taller, inscripcion: { ...inscripcion, activa: false } },
        publicado,
        null,
      ),
    ).toBe(false);
  });
});
