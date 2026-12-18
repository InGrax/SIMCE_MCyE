import { useEffect, useRef } from 'react';

export function CodigoCorreo({ verificacion, reiniciar, ocupado }) {
  const campo = useRef(null);
  useEffect(() => {
    if (verificacion) campo.current?.focus();
  }, [verificacion]);
  if (!verificacion) return <p>Antes de registrar tus datos te enviaremos un código por correo.</p>;
  return (
    <div>
      <p role="status">
        Revisa tu correo. El código vence en 10 minutos. Tu solicitud aún no se ha registrado.
      </p>
      <input type="hidden" name="verificacion" value={verificacion} />
      <label>
        Código de verificación
        <input
          ref={campo}
          name="codigoCorreo"
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={8}
          pattern="[0-9]{8}"
          required
        />
      </label>
      <button type="button" disabled={ocupado} onClick={() => reiniciar('')}>
        Volver para solicitar otro código
      </button>
    </div>
  );
}
