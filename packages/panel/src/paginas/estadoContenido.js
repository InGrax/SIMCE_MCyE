export const nuevaFichaContenido = { nombre: '', descripcion: '' };

function fichaComparable(datos) {
  return JSON.stringify(
    Object.keys(datos)
      .sort()
      .flatMap((campo) => {
        const valor = datos[campo];
        const normalizado = Array.isArray(valor)
          ? valor.map((item) => (typeof item === 'string' ? item.trim() : item)).filter(Boolean)
          : typeof valor === 'string'
            ? valor.trim()
            : valor;
        if (
          normalizado == null ||
          normalizado === '' ||
          (campo === 'mostrarPrecio' && normalizado === false) ||
          (Array.isArray(normalizado) && normalizado.length === 0)
        )
          return [];
        return [[campo, normalizado]];
      }),
  );
}

export function hayCambiosFicha(datos, guardados) {
  return fichaComparable(datos) !== fichaComparable(guardados);
}

export function hayCambiosContenidoPublico(entrada) {
  return Boolean(
    entrada?.publicado &&
    (hayCambiosFicha(entrada.borrador, entrada.publicado) ||
      (entrada.orden ?? 0) !== (entrada.ordenPublicado ?? entrada.orden ?? 0)),
  );
}
