import { describe, expect, it } from 'vitest';
import { jsPDF } from 'jspdf';
import { generarDocumentoRemision, paginarRemision } from '../src/documentoRemision.js';
import { escenario } from './operacion.fixture.js';

describe('paginación de la Lista de Envío', () => {
  it.each(['PROVISIONAL', 'DEFINITIVO'])(
    'emite un PDF %s reproducible con cantidades y vínculos correctos',
    (tipo) => {
      const s = escenario();
      const renglones = [60, 40, 20].flatMap((cantidad, grupo) =>
        Array.from({ length: cantidad }, (_, fila) => ({
          uuid: `${grupo}-${fila}`,
          partidaUuid: `partida-${grupo}`,
          productoUuid: `producto-${grupo}`,
          productoNombre: `Producto ${grupo}`,
          precioUuid: 'precio',
          precioKgCentavos: 18500,
          gramos: 470,
          centavos: 8695,
        })),
      );
      const remision = {
        fecha: '2026-11-14',
        destinoNombre: 'Destino sintético',
        renglones,
        ...(tipo === 'DEFINITIVO' ? { folioPapel: 'PAPEL-15', folioProvisional: 'PROV-15' } : {}),
      };
      const documento = {
        uuid: s.comando().operacionUuid,
        emitidoEn: '2026-11-14T18:00:00Z',
        tipo,
        folio: tipo === 'PROVISIONAL' ? 'PROV-15' : 'REM-2026-000015',
      };
      const textos = [];
      let paginas;
      function PdfInspeccionado(opciones) {
        const pdf = new jsPDF(opciones);
        const escribir = pdf.text.bind(pdf);
        pdf.text = (texto, ...args) => {
          textos.push(texto);
          return escribir(texto, ...args);
        };
        const exportar = pdf.output.bind(pdf);
        pdf.output = (...args) => {
          paginas = pdf.getNumberOfPages();
          return exportar(...args);
        };
        return pdf;
      }
      const archivo = generarDocumentoRemision(PdfInspeccionado, remision, documento);
      expect(new TextDecoder().decode(archivo.slice(0, 5))).toBe('%PDF-');
      expect(paginas).toBe(3);
      expect(textos.filter((texto) => texto === '0.470')).toHaveLength(120);
      expect(textos.filter((texto) => texto === '$86.95')).toHaveLength(120);
      expect(textos).toContain('Total de remisión   56.400 kg   $10434.00 MXN');
      expect(textos).toContain(`Folio ${documento.folio}`);
      expect(textos).toContain(
        tipo === 'PROVISIONAL'
          ? 'PROVISIONAL - SIN FOLIO OFICIAL'
          : 'VERSIÓN DEFINITIVA DEL SISTEMA',
      );
      if (tipo === 'DEFINITIVO') expect(textos).toContain('Relacionado con PROV-15');
      expect(generarDocumentoRemision(jsPDF, remision, documento)).toEqual(archivo);
    },
  );
  it('continúa tres partidas con 60, 40 y 20 renglones sin repetir cantidades', () => {
    const renglones = [60, 40, 20].flatMap((cantidad, grupo) =>
      Array.from({ length: cantidad }, (_, i) => ({
        uuid: `${grupo}-${i}`,
        partidaUuid: `partida-${grupo}`,
        productoUuid: `p-${grupo}`,
        precioUuid: 'precio',
        gramos: 470,
        centavos: 8695,
      })),
    );
    const paginas = paginarRemision(renglones);
    expect(paginas.map((cols) => cols.map((p) => p.filas.length))).toEqual([
      [25, 25, 20],
      [25, 15, 0],
      [10, 0, 0],
    ]);
    expect(paginas[2][0].acumulado).toEqual({ gramos: 28_200, centavos: 521_700 });
    expect(
      paginas
        .flatMap((cols) => cols.flatMap((p) => p.filas))
        .map((r) => r.uuid)
        .sort(),
    ).toEqual(renglones.map((r) => r.uuid).sort());
  });
});
