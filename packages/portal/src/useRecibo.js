import { useEffect, useState } from 'react';
import { eventoConsultas, leerConsultasGuardadas } from './consultasGuardadas.js';

// Un recibo abierto también contiene la clave privada, incluso si se oculta la lista.
export function useRecibo() {
  const [recibo, cambiarRecibo] = useState(null);
  useEffect(() => {
    if (!recibo?.guardado) return;
    const tipo = recibo.folio.split('-')[0];
    const revisar = () => {
      if (!leerConsultasGuardadas(tipo).some((c) => c.folio === recibo.folio)) cambiarRecibo(null);
    };
    window.addEventListener(eventoConsultas, revisar);
    window.addEventListener('storage', revisar);
    revisar();
    return () => {
      window.removeEventListener(eventoConsultas, revisar);
      window.removeEventListener('storage', revisar);
    };
  }, [recibo]);
  return [recibo, cambiarRecibo];
}
