import { useEffect, useRef, useState } from 'react';
import { Imagen } from './componentes.jsx';
import { esFotoRecortadaProducto } from './contenido.js';

const fotoInicial = 'PorterhouseSteakCorteResChoiceJc1.png';
const intervalo = 5000;

export function ProductosPortada({ productos }) {
  const marco = useRef(null);
  const proximaImagen = useRef(null);
  const [rotacion, cambiarFoto] = useState({ actual: fotoInicial, anterior: null });
  const [fallidas, descartar] = useState(() => new Set());
  const [enVista, actualizarVista] = useState(false);

  const fotos = [...new Set([fotoInicial, ...productos.map((producto) => producto.foto)])].filter(
    (foto) => foto && !fallidas.has(foto),
  );
  const actual = fotos.includes(rotacion.actual) ? rotacion.actual : (fotos[0] ?? fotoInicial);
  const preparar =
    enVista && fotos.length > 1 ? fotos[(fotos.indexOf(actual) + 1) % fotos.length] : null;

  useEffect(() => {
    const preferencia = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    const actualizar = () => actualizarVista(visible && !document.hidden && !preferencia.matches);
    const observador = new IntersectionObserver(
      ([entrada]) => {
        visible = entrada.intersectionRatio >= 0.25;
        actualizar();
      },
      { threshold: 0.25 },
    );
    observador.observe(marco.current);
    preferencia.addEventListener('change', actualizar);
    document.addEventListener('visibilitychange', actualizar);
    return () => {
      observador.disconnect();
      preferencia.removeEventListener('change', actualizar);
      document.removeEventListener('visibilitychange', actualizar);
    };
  }, []);

  useEffect(() => {
    if (!preparar) return;
    const imagen = proximaImagen.current;
    let cancelado = false;
    const temporizador = window.setTimeout(async () => {
      try {
        await imagen.decode();
      } catch {
        if (!cancelado) descartar((fotosFallidas) => new Set([...fotosFallidas, preparar]));
        return;
      }
      if (!cancelado) cambiarFoto({ actual: preparar, anterior: actual });
    }, intervalo);
    return () => {
      cancelado = true;
      window.clearTimeout(temporizador);
    };
  }, [actual, preparar]);

  return (
    <div className="hero-carne" ref={marco}>
      {[...new Set([rotacion.anterior, actual, preparar].filter(Boolean))].map((archivo) => {
        const inicial = archivo === fotoInicial;
        return (
          <Imagen
            key={archivo}
            archivo={archivo}
            className={inicial ? 'hero-foto hero-foto-inicial' : 'hero-foto'}
            nodo={inicial ? '47:578' : undefined}
            ref={archivo === preparar ? proximaImagen : undefined}
            data-visible={archivo === actual}
            data-recorte={esFotoRecortadaProducto(archivo) || undefined}
            fetchPriority={inicial ? 'high' : 'low'}
            decoding={inicial ? 'sync' : 'async'}
          />
        );
      })}
    </div>
  );
}
