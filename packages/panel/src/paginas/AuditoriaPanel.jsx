import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { consultarApi } from '../servicios/sesion.js';
import { fechaPanel } from './DetalleAtencion.jsx';

export function AuditoriaPanel({ ejecutar, ocupado }) {
  const [eventos, establecerEventos] = useState([]);
  const [filtros, establecerFiltros] = useState({
    usuario: '',
    entidad: '',
    recurso: '',
    desde: '',
    hasta: '',
  });
  const [consulta, establecerConsulta] = useState({});
  const [pagina, establecerPagina] = useState(1);
  async function cargar(filtro = {}, numero = 1) {
    const parametros = new URLSearchParams(Object.entries(filtro).filter(([, valor]) => valor));
    parametros.set('pagina', numero);
    parametros.set('limite', 100);
    establecerEventos(await consultarApi(`/cms/auditoria?${parametros}`));
    establecerConsulta(filtro);
    establecerPagina(numero);
  }
  useEffect(() => {
    ejecutar(() => cargar());
  }, []);
  return (
    <section className="cms-auditoria" aria-labelledby="titulo-auditoria">
      <div className="cms-bandeja-barra">
        <h2 id="titulo-auditoria">Actividad registrada</h2>
        <button
          className="secundario cms-actualizar"
          type="button"
          disabled={ocupado}
          onClick={() => ejecutar(() => cargar(consulta, pagina))}
          aria-label="Actualizar bitácora"
          title="Actualizar bitácora"
        >
          <RefreshCw size={17} aria-hidden="true" /> <span>Actualizar bitácora</span>
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() => cargar({ ...filtros }));
        }}
      >
        <fieldset
          disabled={ocupado}
          className="cms-filtros-superiores"
          aria-label="Filtros de bitácora"
        >
          {Object.entries({
            usuario: 'ID de usuario',
            entidad: 'Entidad',
            recurso: 'ID del recurso',
            desde: 'Desde (UTC)',
            hasta: 'Hasta (UTC)',
          }).map(([campo, etiqueta]) => (
            <label key={campo}>
              {etiqueta}
              <input
                type={['desde', 'hasta'].includes(campo) ? 'date' : 'text'}
                maxLength={128}
                value={filtros[campo]}
                onChange={(e) => establecerFiltros({ ...filtros, [campo]: e.target.value })}
              />
            </label>
          ))}
          <button type="submit">Filtrar bitácora</button>
        </fieldset>
      </form>
      <p role="status">
        Página {pagina} · {eventos.length} eventos
      </p>
      <ol>
        {eventos.map((e) => (
          <li key={e.id}>
            <div>
              <strong>{e.accion.toLowerCase().replaceAll('_', ' ')}</strong>
              <time dateTime={e.momento}>{fechaPanel(e.momento)}</time>
            </div>
            <dl>
              <dt>Entidad</dt>
              <dd>{e.entidad ?? 'Registro histórico'}</dd>
              <dt>Recurso</dt>
              <dd>{e.recurso}</dd>
              <dt>Cuenta</dt>
              <dd>{e.usuarioId}</dd>
              {e.origen && (
                <>
                  <dt>Origen</dt>
                  <dd>
                    {e.origen.canal}
                    {e.origen.dispositivoUuid ? ` · ${e.origen.dispositivoUuid}` : ''}
                  </dd>
                </>
              )}
            </dl>
            {('anterior' in e || 'posterior' in e) && (
              <details>
                <summary>Ver cambio registrado</summary>
                <pre>
                  {JSON.stringify({ anterior: e.anterior, posterior: e.posterior }, null, 2)}
                </pre>
              </details>
            )}
          </li>
        ))}
      </ol>
      {!eventos.length && <p>No hay movimientos para estos filtros.</p>}
      <div className="cms-bandeja-barra">
        <button
          type="button"
          className="secundario"
          disabled={ocupado || pagina === 1}
          onClick={() => ejecutar(() => cargar(consulta, pagina - 1))}
        >
          Página anterior
        </button>
        <button
          type="button"
          className="secundario"
          disabled={ocupado || eventos.length < 100}
          onClick={() => ejecutar(() => cargar(consulta, pagina + 1))}
        >
          Página siguiente
        </button>
      </div>
    </section>
  );
}
