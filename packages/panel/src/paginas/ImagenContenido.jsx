import { useEffect, useState } from 'react';
import { consultarApi } from '../servicios/sesion.js';

export function rutaImagenContenido(archivo) {
  if (/^\/medios\/[a-f0-9-]{36}\.webp$/.test(archivo)) return archivo;
  if (/^[A-Za-z0-9][A-Za-z0-9_.-]*\.(?:png|jpg|jpeg|webp)$/i.test(archivo))
    return `/figma/${archivo}`;
}

function VistaImagen({ archivo, alt, publicada }) {
  const [urlPrivada, cambiarUrlPrivada] = useState('');
  const [fallo, cambiarFallo] = useState(false);
  const ruta = rutaImagenContenido(archivo);
  const necesitaSesion = ruta?.startsWith('/medios/') && !publicada;

  useEffect(() => {
    if (!necesitaSesion) return;
    let activa = true;
    let url;
    consultarApi(`/cms${archivo}`)
      .then((blob) => {
        if (!activa) return;
        url = URL.createObjectURL(blob);
        cambiarUrlPrivada(url);
      })
      .catch(() => {
        if (activa) cambiarFallo(true);
      });
    return () => {
      activa = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [archivo, necesitaSesion]);

  if (fallo || !ruta) return <p role="status">No se pudo cargar la fotografía.</p>;
  if (necesitaSesion && !urlPrivada) return <p role="status">Cargando fotografía…</p>;
  return (
    <img
      src={necesitaSesion ? urlPrivada : ruta}
      alt={alt || 'Fotografía de la entrada'}
      decoding="async"
      onError={() => cambiarFallo(true)}
    />
  );
}

function ImagenContenido({ archivo, alt, publicada }) {
  return (
    <VistaImagen
      key={`${archivo}:${publicada}`}
      archivo={archivo}
      alt={alt}
      publicada={publicada}
    />
  );
}

export function FotografiasEntrada({ guardada, seleccion, publicada }) {
  const fotoGuardada = guardada?.foto || '';
  const fotoSeleccionada = seleccion.foto || '';
  const cambio = fotoGuardada !== fotoSeleccionada;
  if (!fotoGuardada && !fotoSeleccionada)
    return <p className="cms-contenido-sin-foto">Esta entrada no tiene fotografía.</p>;

  return (
    <div className="cms-contenido-fotografias">
      {fotoGuardada && (
        <figure>
          <figcaption>Fotografía actual</figcaption>
          <div className="cms-contenido-foto">
            <ImagenContenido
              archivo={fotoGuardada}
              alt={cambio ? guardada.alt : seleccion.alt}
              publicada={fotoGuardada === publicada}
            />
          </div>
        </figure>
      )}
      {cambio && (
        <figure>
          <figcaption>Selección sin guardar</figcaption>
          <div className="cms-contenido-foto">
            {fotoSeleccionada ? (
              <ImagenContenido
                archivo={fotoSeleccionada}
                alt={seleccion.alt}
                publicada={fotoSeleccionada === publicada}
              />
            ) : (
              <p>Sin fotografía seleccionada.</p>
            )}
          </div>
        </figure>
      )}
    </div>
  );
}
