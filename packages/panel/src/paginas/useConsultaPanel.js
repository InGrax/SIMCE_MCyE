import { useCallback, useEffect, useRef, useState } from 'react';

// Las lecturas son locales a la vista. Solo la última puede reemplazar los datos visibles.
export function useConsultaPanel(consultar, { alMontar = true } = {}) {
  const [datos, cambiarDatos] = useState(null);
  const [error, cambiarError] = useState('');
  const [cargando, cambiarCargando] = useState(alMontar);
  const ultima = useRef(0);

  function reiniciar(valor = null) {
    ultima.current++;
    cambiarDatos(valor);
    cambiarError('');
    cambiarCargando(false);
  }

  const cargar = useCallback(
    async (...parametros) => {
      const solicitud = ++ultima.current;
      cambiarCargando(true);
      cambiarError('');
      try {
        const resultado = await consultar(...parametros);
        if (solicitud === ultima.current) cambiarDatos(resultado);
      } catch (e) {
        if (solicitud === ultima.current) throw e;
      } finally {
        if (solicitud === ultima.current) cambiarCargando(false);
      }
    },
    [consultar],
  );

  // Después de guardar, cargar propaga los errores al gestor de la operación.
  const actualizar = useCallback(
    (...parametros) => cargar(...parametros).catch((e) => cambiarError(e.message)),
    [cargar],
  );
  useEffect(() => {
    if (alMontar) actualizar();
    return () => {
      ultima.current++;
    };
  }, [actualizar, alMontar]);

  return { datos, error, cargando, actualizar, cargar, reiniciar };
}
