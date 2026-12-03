const camposPublicos = ['descripcion', 'inicio', 'fin', 'requisitos', 'costo'];

export const nombreTaller = (ficha) => ficha?.nombre ?? ficha?.titulo ?? '';

export function valoresFichaTaller(ficha, registro) {
  return [
    nombreTaller(ficha),
    ...camposPublicos.map((campo) => ficha?.[campo] ?? ''),
    ficha?.sede ?? registro?.sede ?? '',
    ficha?.temario ?? registro?.temario ?? '',
    ficha?.estadoTaller ?? 'informativo',
  ].map((valor) => String(valor).trim());
}

const valoresRegistro = (registro) =>
  registro && registro.activa !== false
    ? [Number(registro.cupo), registro.apertura, registro.cierre]
    : null;

export function hayCambiosTallerPublico(
  entrada,
  ficha = entrada?.borrador,
  inscripcion = ficha?.inscripcion,
) {
  if (!entrada?.publicado) return false;
  const vigente = entrada.inscripcion;
  const registro = inscripcion === undefined ? vigente : inscripcion;
  return (
    JSON.stringify(valoresFichaTaller(ficha, registro ?? vigente)) !==
      JSON.stringify(valoresFichaTaller(entrada.publicado, vigente)) ||
    JSON.stringify(valoresRegistro(registro)) !== JSON.stringify(valoresRegistro(vigente))
  );
}
