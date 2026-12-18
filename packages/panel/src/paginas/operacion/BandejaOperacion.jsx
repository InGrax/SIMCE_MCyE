import { useEffect, useRef } from 'react';

export function BandejaOperacion({
  tituloLista,
  barra,
  listado,
  detalle,
  claveDetalle,
  mostrarDetalle,
  volver,
  ocupado,
  textoVolver = 'Volver a la lista',
}) {
  const lista = useRef(null);
  const filtros = useRef(null);
  const panel = useRef(null);

  useEffect(() => {
    if (mostrarDetalle && matchMedia('(max-width: 760px)').matches) panel.current?.focus();
  }, [mostrarDetalle, claveDetalle]);

  return (
    <>
      {barra && (
        <div
          ref={filtros}
          tabIndex={listado ? undefined : -1}
          className="cms-filtros-superiores"
          data-detalle={mostrarDetalle}
        >
          {barra}
        </div>
      )}
      <div
        className={
          detalle
            ? `cms-bandeja-columnas${listado ? '' : ' cms-bandeja-sin-listado'}`
            : 'cms-bandeja-vacia'
        }
        data-detalle={mostrarDetalle}
      >
        {listado && (
          <section
            ref={lista}
            className="cms-bandeja-listado"
            aria-label={tituloLista}
            tabIndex={-1}
          >
            {listado}
          </section>
        )}
        <section
          ref={panel}
          hidden={!detalle}
          className="cms-bandeja-detalle"
          aria-label="Detalle y acciones"
          tabIndex={-1}
        >
          {mostrarDetalle && (
            <button
              type="button"
              className="secundario cms-volver-lista"
              disabled={ocupado}
              onClick={() => {
                volver();
                requestAnimationFrame(() => {
                  const seleccionado = lista.current?.querySelector('[aria-pressed="true"]');
                  (seleccionado ?? lista.current ?? filtros.current)?.focus();
                });
              }}
            >
              {textoVolver}
            </button>
          )}
          {detalle}
        </section>
      </div>
    </>
  );
}
