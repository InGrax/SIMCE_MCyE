import { useEffect, useRef } from 'react';
import { useContenidoPortal } from './contextoContenido.jsx';

const formatoFecha = new Intl.DateTimeFormat('es-MX', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

export function ArticuloAviso({ aviso, className }) {
  const fecha = new Date(`${aviso.fecha}T00:00:00Z`);
  return (
    <article className={className}>
      <h3>{aviso.nombre ?? aviso.titulo}</h3>
      {aviso.fecha && (
        <time dateTime={aviso.fecha}>
          {Number.isFinite(fecha.getTime()) ? formatoFecha.format(fecha) : aviso.fecha}
        </time>
      )}
      <p>{aviso.descripcion}</p>
    </article>
  );
}

export function AvisosEmergentes({ destinoAlCerrar }) {
  const { avisos, avisoEnPrevia } = useContenidoPortal();
  const ventana = useRef(null);
  const esPrevia = Boolean(avisoEnPrevia);
  const visibles = esPrevia ? avisos.filter((aviso) => aviso.id === avisoEnPrevia) : avisos;
  const hayAvisos = visibles.length > 0;

  useEffect(() => {
    const dialogo = ventana.current;
    if (!esPrevia && hayAvisos && dialogo?.showModal && !dialogo.open) dialogo.showModal();
  }, [esPrevia, hayAvisos]);

  if (!hayAvisos) return null;
  return (
    <dialog
      ref={ventana}
      className={esPrevia ? 'avisos-emergentes avisos-emergentes-previa' : 'avisos-emergentes'}
      aria-labelledby="titulo-avisos-emergentes"
      open={esPrevia || undefined}
      onClose={() => {
        if (document.activeElement === document.body)
          destinoAlCerrar.current?.focus({ preventScroll: true });
      }}
    >
      <div className="avisos-emergentes-cabecera">
        <h2 id="titulo-avisos-emergentes">
          {visibles.length === 1 ? 'Aviso del módulo' : 'Avisos del módulo'}
        </h2>
        {!esPrevia && (
          <button type="button" aria-label="Cerrar avisos" onClick={() => ventana.current.close()}>
            Cerrar
          </button>
        )}
      </div>
      <div className="avisos-emergentes-lista">
        {visibles.map((aviso) => (
          <ArticuloAviso key={aviso.id} aviso={aviso} />
        ))}
      </div>
    </dialog>
  );
}
