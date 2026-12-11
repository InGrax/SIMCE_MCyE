import { useEffect, useRef, useState } from 'react';

export function Camara({ alLeer, cerrar, usarCodigo }) {
  const video = useRef(null);
  const botonCerrar = useRef(null);
  const alLeerActual = useRef(alLeer);
  const [error, cambiarError] = useState('');
  alLeerActual.current = alLeer;
  useEffect(() => {
    botonCerrar.current?.focus();
    let activa = true;
    let procesando = false;
    let ultimoCodigo = '';
    let cuadrosVacios = 0;
    let control;
    async function abrir() {
      try {
        if (!window.isSecureContext) {
          cambiarError('Abre el panel con HTTPS para usar la cámara del celular.');
          return;
        }
        const [{ BrowserMultiFormatOneDReader }, { BarcodeFormat, DecodeHintType }] =
          await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
        if (!activa) return;
        const lector = new BrowserMultiFormatOneDReader(
          new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13]]]),
          { delayBetweenScanAttempts: 200, delayBetweenScanSuccess: 250 },
        );
        control = await lector.decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: 'environment' } } },
          video.current,
          async (resultado) => {
            if (!activa || procesando) return;
            if (!resultado) {
              if (++cuadrosVacios >= 2) ultimoCodigo = '';
              return;
            }
            cuadrosVacios = 0;
            const codigo = resultado.getText();
            if (codigo === ultimoCodigo) return;
            procesando = true;
            try {
              if (await alLeerActual.current(codigo)) ultimoCodigo = codigo;
            } finally {
              procesando = false;
            }
          },
        );
        if (!activa) control.stop();
      } catch (e) {
        if (activa)
          cambiarError(
            e.name === 'NotAllowedError'
              ? 'Permite el acceso a la cámara en el navegador para escanear.'
              : 'No se pudo abrir la cámara. Comprueba que esté disponible.',
          );
      }
    }
    abrir();
    return () => {
      activa = false;
      control?.stop();
    };
  }, []);
  return (
    <div className="captura-camara">
      {error ? (
        <p className="cms-error" role="alert">
          {error}
        </p>
      ) : (
        <>
          <div className="captura-visor">
            <video
              ref={video}
              muted
              playsInline
              aria-label="Vista de cámara para leer una etiqueta"
            />
          </div>
          <p>Enfoca una etiqueta a la vez. Retira la pieza al ver la confirmación.</p>
        </>
      )}
      <div className="operacion-acciones">
        {error && (
          <button type="button" onClick={usarCodigo}>
            Ingresar código
          </button>
        )}
        <button className="secundario" type="button" ref={botonCerrar} onClick={cerrar}>
          Cerrar cámara
        </button>
      </div>
    </div>
  );
}
