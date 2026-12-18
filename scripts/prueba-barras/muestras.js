import { calcularDigitoControlEan13, perfilOperativoInicial } from '@simce/dominio';

// Una pieza por PLU. Los importes se redondean al centavo como en la remisión.
export const muestras = [
  ['010101', 'Nuggets de conejo', 'Conejo', 'Bolsa', 18500, 470],
  ['010102', 'Chorizo', 'Cerdo', 'Sarta', 15000, 350],
  ['010103', 'Salchicha', 'Pavo', 'Paquete', 12000, 500],
  ['010104', 'Hamburguesa', 'Res', 'Charola', 16500, 600],
  ['010105', 'Butifarra', 'Cerdo', 'Sarta', 16000, 425],
  ['010106', 'Paté', 'Conejo', 'Envase', 21000, 250],
  ['010107', 'Chistorra', 'Cabra', 'Espiral', 22000, 300],
  ['010108', 'Jamón', 'Pavo', 'Rebanado', 17500, 275],
  ['010109', 'Pastor', 'Cerdo', 'Adobado', 14000, 750],
].map(([plu, nombre, especie, presentacion, precioKg, gramos]) => ({
  plu,
  nombre,
  especie,
  presentacion,
  precioKg,
  gramos,
}));

export function generarCodigo(plu, centavos) {
  if (!/^\d{6}$/.test(plu)) throw new Error('Usa seis dígitos para el PLU.');
  if (!Number.isSafeInteger(centavos) || centavos < 1 || centavos > 99999)
    throw new Error('El importe debe estar entre $0.01 y $999.99 MXN.');
  const cuerpo = perfilOperativoInicial.prefijo + plu + String(centavos).padStart(5, '0');
  return cuerpo + calcularDigitoControlEan13(cuerpo);
}

export function etiqueta(producto, gramos = producto.gramos) {
  if (
    !Number.isSafeInteger(gramos) ||
    gramos < 1 ||
    gramos % perfilOperativoInicial.resolucionGramos
  )
    throw new Error('Elige un peso positivo en pasos de 5 g.');
  const centavos = Math.round((producto.precioKg * gramos) / 1000);
  return { ...producto, gramos, centavos, codigo: generarCodigo(producto.plu, centavos) };
}
