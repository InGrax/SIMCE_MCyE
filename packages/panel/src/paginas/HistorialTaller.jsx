import { fechaPanel } from './DetalleAtencion.jsx';
import { nombreTaller } from './estadoTaller.js';

const fechaEvento = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeZone: 'UTC' });

export function HistorialTaller({ historial, ocupado, restaurar }) {
  return (
    <section aria-labelledby="titulo-historial-taller">
      <h3 id="titulo-historial-taller">Versiones anteriores</h3>
      {historial.length ? (
        <>
          <p>Abre una versión para comparar sus datos. Restaurarla la carga como borrador.</p>
          <ul className="cms-taller-versiones">
            {historial.map(({ version, datos, archivadaEn, registro }) => {
              const inscripcion = Object.hasOwn(datos, 'inscripcion')
                ? datos.inscripcion
                : registro;
              const activa = inscripcion && inscripcion.activa !== false;
              return (
                <li key={version}>
                  <details className="cms-taller-version">
                    <summary>
                      <strong>Versión {version}</strong>
                      <small>
                        {archivadaEn ? (
                          <>
                            Archivada el{' '}
                            <time dateTime={archivadaEn}>{fechaPanel(archivadaEn)}</time>
                          </>
                        ) : (
                          'Fecha no registrada'
                        )}
                      </small>
                      <small>{nombreTaller(datos) || 'Taller sin título'}</small>
                    </summary>
                    <dl>
                      {(datos.inicio || datos.fin) && (
                        <>
                          <dt>Fechas del evento</dt>
                          <dd>
                            {[datos.inicio, datos.fin]
                              .filter(Boolean)
                              .map((fecha) => fechaEvento.format(new Date(fecha)))
                              .join(' al ')}
                          </dd>
                        </>
                      )}
                      {[
                        ['Sede', datos.sede ?? inscripcion?.sede],
                        ['Descripción', datos.descripcion],
                        ['Temario', datos.temario ?? inscripcion?.temario],
                      ]
                        .filter(([, texto]) => texto)
                        .map(([etiqueta, texto]) => (
                          <div key={etiqueta}>
                            <dt>{etiqueta}</dt>
                            <dd>{texto}</dd>
                          </div>
                        ))}
                      <dt>Inscripción en línea</dt>
                      <dd>
                        {activa ? (
                          <>
                            Cupo de {inscripcion.cupo} · {fechaPanel(inscripcion.apertura)} al{' '}
                            {fechaPanel(inscripcion.cierre)}
                          </>
                        ) : inscripcion === undefined ? (
                          'Configuración sin registro histórico'
                        ) : (
                          'Desactivada'
                        )}
                      </dd>
                    </dl>
                    <button
                      type="button"
                      className="secundario"
                      aria-label={`Restaurar versión ${version} como borrador`}
                      disabled={ocupado}
                      onClick={() => restaurar(version)}
                    >
                      Usar como borrador
                    </button>
                  </details>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p>Esta entrada todavía no tiene versiones anteriores.</p>
      )}
    </section>
  );
}
