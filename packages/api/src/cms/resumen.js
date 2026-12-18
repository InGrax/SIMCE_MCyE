import { hoyOperativo, saldoPorProducto } from '@simce/dominio';

// Los meses corresponden a la fecha operativa de México, incluido el mes en curso.
function mesesRecientes(hoy) {
  const [anio, mes] = hoy.split('-').map(Number);
  return Array.from({ length: 6 }, (_, i) => ({
    mes: new Date(Date.UTC(anio, mes - 6 + i, 1)).toISOString().slice(0, 7),
    consultas: 0,
    intereses: 0,
    produccion: 0,
    salidas: 0,
  }));
}

function resumirOperacion(datos, hoy, meses) {
  const saldos = saldoPorProducto(datos.movimientos, hoy);
  const actual = hoy.slice(0, 7);
  let remisiones = 0;
  let merma = 0;
  for (const lote of datos.lotes) {
    const mes = meses.get(lote.fecha.slice(0, 7));
    if (mes && lote.fecha <= hoy) mes.produccion += lote.gramos;
  }
  for (const envio of datos.remisiones) {
    if (!envio.cerradaEn || envio.fecha > hoy || envio.cancelacion?.fecha <= hoy) continue;
    const mes = meses.get(envio.fecha.slice(0, 7));
    if (!mes) continue;
    if (mes.mes === actual) remisiones++;
    for (const renglon of envio.renglones) mes.salidas += renglon.gramos;
  }
  for (const m of datos.movimientos) {
    if (m.tipo === 'MERMA' && m.fecha.startsWith(actual) && m.fecha <= hoy) merma += m.gramos;
  }
  return {
    existencias: [...saldos.values()].reduce((total, gramos) => total + gramos, 0),
    productosActivos: datos.catalogo.productos.filter((p) => p.activo).length,
    remisiones,
    merma,
  };
}

export function resumenDepartamento(estado, operacion, ahora = new Date()) {
  const hoy = hoyOperativo(ahora);
  const meses = mesesRecientes(hoy);
  const porMes = new Map(meses.map((m) => [m.mes, m]));
  const solicitudes = { consultas: 0, intereses: 0, atendidas: 0, canceladas: 0 };
  for (const [tipo, registros] of [
    ['consultas', estado.consultasTalleres],
    ['intereses', estado.intereses],
  ]) {
    for (const solicitud of registros ?? []) {
      if (solicitud.estado === 'cancelada') solicitudes.canceladas++;
      else if (['aceptada', 'rechazada', 'respondida'].includes(solicitud.estado))
        solicitudes.atendidas++;
      else solicitudes[tipo]++;
      const fecha = new Date(solicitud.creadoEn);
      if (!Number.isFinite(fecha.getTime()) || fecha > ahora) continue;
      const mes = porMes.get(hoyOperativo(fecha).slice(0, 7));
      if (mes) mes[tipo]++;
    }
  }
  return {
    actualizadoEn: ahora.toISOString(),
    solicitudes,
    talleresPublicados: estado.entradas.filter((e) => e.tipo === 'taller' && e.publicado).length,
    inscripciones: (estado.inscripciones ?? []).filter((i) =>
      ['confirmada', 'asistio'].includes(i.estado),
    ).length,
    meses,
    operacion: operacion ? resumirOperacion(operacion, hoy, porMes) : null,
  };
}
