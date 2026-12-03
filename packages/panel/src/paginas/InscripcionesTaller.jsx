import { useState } from 'react';
import { consultarApi } from '../servicios/sesion.js';

const estados = {
  programado: 'Programado',
  cancelado: 'Cancelado',
  concluido: 'Concluido',
};

export function OperacionTaller({
  entrada,
  ejecutar,
  ocupado,
  cambiosSinGuardar,
  actualizar,
  avisar,
  verParticipantes,
}) {
  const [motivo, cambiarMotivo] = useState('');
  const configuracion = entrada.inscripcion;
  const bloqueado = ocupado || cambiosSinGuardar;
  async function descargar(formato) {
    const archivo = await consultarApi(`/talleres/${entrada.id}/inscripciones?formato=${formato}`);
    const url = URL.createObjectURL(archivo);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `inscripciones-${entrada.id}.${formato}`;
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="cms-operacion-taller" aria-labelledby="titulo-operacion-taller">
      <h3 id="titulo-operacion-taller">Estado del taller</h3>
      {configuracion ? (
        <p>
          <strong>{estados[configuracion.estado] ?? 'Sin estado'}</strong>
          {configuracion.activa === false && ' · Registro desactivado'}
        </p>
      ) : (
        <p>El registro se habilitará al publicar el taller.</p>
      )}
      <div className="cms-taller-grupo-gestion">
        <h3>Participantes</h3>
        <p>Revisa inscripciones y registra asistencia.</p>
        <button type="button" className="secundario" disabled={ocupado} onClick={verParticipantes}>
          Ver participantes
        </button>
      </div>
      <div className="cms-taller-grupo-gestion">
        <h3>Descargar lista de inscritos</h3>
        {cambiosSinGuardar && <p>Guarda el borrador para habilitar las descargas y el cierre.</p>}
        <div className="cms-acciones">
          {[
            ['csv', 'CSV · hoja de cálculo'],
            ['pdf', 'PDF · para imprimir'],
          ].map(([formato, etiqueta]) => (
            <button
              type="button"
              className="secundario"
              key={formato}
              disabled={bloqueado}
              onClick={() => ejecutar(() => descargar(formato))}
            >
              {etiqueta}
            </button>
          ))}
        </div>
      </div>
      {configuracion?.estado === 'programado' && (
        <div className="cms-taller-grupo-gestion">
          <h3>Cierre del taller</h3>
          <p>
            <strong>Concluir</strong> cierra el registro y conserva las inscripciones.
          </p>
          <p>
            <strong>Cancelar</strong> anula las inscripciones confirmadas.
          </p>
          <label>
            Motivo del cierre (obligatorio)
            <input value={motivo} onChange={(e) => cambiarMotivo(e.target.value)} maxLength={500} />
          </label>
          <div className="cms-acciones">
            {['concluir', 'cancelar'].map((accion) => (
              <button
                type="button"
                className={accion === 'cancelar' ? 'peligro' : 'secundario'}
                key={accion}
                disabled={bloqueado || !motivo.trim()}
                onClick={() =>
                  ejecutar(async () => {
                    if (
                      !window.confirm(
                        `¿${accion === 'cancelar' ? 'Cancelar' : 'Concluir'} el taller?${accion === 'cancelar' ? ' Se cancelarán las inscripciones confirmadas.' : ''}`,
                      )
                    )
                      return;
                    try {
                      await consultarApi(`/talleres/${entrada.id}/acciones`, {
                        metodo: 'POST',
                        datos: { accion, motivo, version: entrada.version },
                      });
                    } catch (error) {
                      if (error.codigo === 'PUBLICACION_PENDIENTE') await actualizar(entrada.id);
                      throw error;
                    }
                    await actualizar(entrada.id);
                    avisar(accion === 'cancelar' ? 'Taller cancelado.' : 'Taller concluido.');
                  })
                }
              >
                {accion === 'cancelar' ? 'Cancelar taller' : 'Concluir taller'}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
