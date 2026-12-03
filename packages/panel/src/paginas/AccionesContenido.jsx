import { useEffect, useRef, useState } from 'react';
import { fechaPanel } from './DetalleAtencion.jsx';
import { rutaImagenContenido } from './ImagenContenido.jsx';

function HistorialContenido({ historial, campos, areas, bloqueado, restaurar }) {
  return (
    <section aria-labelledby="cms-historial-contenido">
      <h3 id="cms-historial-contenido">Versiones anteriores</h3>
      {historial.length ? (
        <>
          <p>Abre una versión para revisar sus datos. Puedes recuperarla como borrador.</p>
          <ul className="cms-editor-versiones">
            {historial.map(({ version, datos, archivadaEn, orden }) => {
              const imagen = rutaImagenContenido(datos.foto);
              const pares = campos
                .map(([clave, etiqueta]) => {
                  const valor = datos[clave];
                  if (clave === 'areaId') return [etiqueta, areas.get(valor) ?? valor];
                  if (clave === 'areas')
                    return [etiqueta, valor?.map((id) => areas.get(id) ?? id).join(', ')];
                  return [
                    etiqueta,
                    Array.isArray(valor)
                      ? valor.join(', ')
                      : typeof valor === 'boolean'
                        ? valor
                          ? 'Sí'
                          : 'No'
                        : valor,
                  ];
                })
                .filter(([, valor]) => valor);
              if (orden !== undefined) pares.push(['Orden en la lista', orden]);
              return (
                <li key={version}>
                  <details className="cms-editor-version">
                    <summary>
                      <strong>Versión {version}</strong>
                      <small>{datos.nombre || datos.titulo || 'Entrada sin título'}</small>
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
                    </summary>
                    {imagen && (
                      <img
                        className="cms-editor-imagen-version"
                        src={imagen}
                        alt={datos.alt || 'Imagen guardada en esta versión'}
                        loading="lazy"
                      />
                    )}
                    {pares.length > 0 && (
                      <dl>
                        {pares.map(([etiqueta, valor]) => (
                          <div key={etiqueta}>
                            <dt>{etiqueta}</dt>
                            <dd>{valor}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    <button
                      type="button"
                      className="secundario"
                      aria-label={`Restaurar versión ${version} como borrador`}
                      disabled={bloqueado}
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

export function AccionesContenido({
  entrada,
  publica,
  administra,
  pendiente,
  ocupado,
  modificado,
  campos,
  areas,
  restaurar,
  retirar,
  regenerar,
}) {
  const [verHistorial, cambiarHistorial] = useState(false);
  const menu = useRef(null);
  useEffect(() => {
    if (pendiente && menu.current) menu.current.open = true;
  }, [pendiente]);
  if (!entrada && !pendiente) return null;
  const esAviso = entrada?.tipo === 'aviso';
  const puedeRetirar =
    publica && entrada && (esAviso ? administra : entrada.tipo !== 'institucion');
  return (
    <details className="cms-editor-acciones cms-contenido-acciones" ref={menu}>
      <summary>
        <strong>Acciones de la entrada</strong>
        <small>
          {[
            entrada && 'Historial',
            puedeRetirar && entrada.publicado && (esAviso ? 'archivo' : 'visibilidad'),
            puedeRetirar && 'eliminación',
            pendiente && 'actualización del portal',
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </summary>
      {modificado && entrada && (
        <p>Guarda el borrador para habilitar las acciones de esta ficha.</p>
      )}
      <div className="cms-editor-lista-acciones">
        {entrada && (
          <div>
            <button
              type="button"
              className="secundario"
              aria-expanded={verHistorial}
              onClick={() => cambiarHistorial(!verHistorial)}
            >
              {verHistorial ? 'Ocultar historial' : 'Historial'}
            </button>
            <p>Consulta qué datos se guardaron en cada versión.</p>
          </div>
        )}
        {puedeRetirar && entrada.publicado && (
          <div>
            <button
              type="button"
              className="secundario"
              disabled={ocupado || modificado}
              onClick={() => retirar(false)}
            >
              {esAviso ? 'Archivar aviso' : 'Despublicar'}
            </button>
            <p>
              {esAviso
                ? 'Retira el aviso emergente y conserva su ficha en el panel.'
                : 'Retira la entrada del portal y conserva su borrador.'}
            </p>
          </div>
        )}
        {puedeRetirar && (
          <div>
            <button
              type="button"
              className="peligro"
              disabled={ocupado || modificado}
              onClick={() => retirar(true)}
            >
              {esAviso ? 'Eliminar aviso' : 'Eliminar entrada'}
            </button>
            <p>
              {esAviso
                ? 'Borra el aviso del portal y del panel de forma definitiva.'
                : 'Borra la ficha y sus versiones del panel.'}
            </p>
          </div>
        )}
        {pendiente && (
          <div>
            <button type="button" className="secundario" disabled={ocupado} onClick={regenerar}>
              Regenerar portal
            </button>
            <p>Reintenta aplicar al portal los cambios ya confirmados.</p>
          </div>
        )}
      </div>
      {verHistorial && entrada && (
        <HistorialContenido
          historial={entrada.historial}
          campos={campos}
          areas={areas}
          bloqueado={ocupado || modificado}
          restaurar={restaurar}
        />
      )}
    </details>
  );
}
