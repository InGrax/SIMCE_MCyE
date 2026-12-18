import { useConsultaPanel } from './useConsultaPanel.js';

const iniciar = (descargar) => descargar();

export function BotonDescarga({ descargar, disabled, children }) {
  const { actualizar, cargando, error } = useConsultaPanel(iniciar, { alMontar: false });
  return (
    <>
      <button
        type="button"
        className="secundario"
        disabled={disabled}
        aria-busy={cargando}
        aria-disabled={cargando || disabled}
        onClick={() => !cargando && actualizar(descargar)}
      >
        {children}
      </button>
      {error && (
        <p role="alert" className="cms-error">
          {error}
        </p>
      )}
    </>
  );
}
