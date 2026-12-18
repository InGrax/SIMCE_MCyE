import { useEffect, useRef, useState } from 'react';
import { useVistaPrevia } from './useVistaPrevia.js';
import { consultarApi } from '../servicios/sesion.js';
import { OperacionTaller } from './InscripcionesTaller.jsx';
import { HistorialTaller } from './HistorialTaller.jsx';
import { hayCambiosTallerPublico, valoresFichaTaller } from './estadoTaller.js';

// El registro usa la misma hora institucional que el resto del panel.
const horaRegistro = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Mexico_City',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const local = (iso) => (iso ? horaRegistro.format(new Date(iso)).replace(' ', 'T') : '');
const utc = (valor) => {
  const fecha = new Date(`${valor}:00-06:00`);
  return Number.isFinite(fecha.getTime()) ? fecha.toISOString() : '';
};

export function EditorTaller({
  entrada,
  publica,
  ocupado,
  ejecutar,
  alEditar,
  alGuardar,
  alActualizar,
  alParticipantes,
  avisar,
  publicacionPendiente,
}) {
  const inscripcion = entrada?.inscripcion;
  const registro =
    entrada?.borrador.inscripcion === undefined ? inscripcion : entrada.borrador.inscripcion;
  const [datos, cambiarDatos] = useState(() => ({
    estadoTaller: 'informativo',
    ...entrada?.borrador,
    nombre: entrada?.borrador.nombre ?? entrada?.borrador.titulo ?? '',
    sede: entrada?.borrador.sede ?? registro?.sede ?? inscripcion?.sede ?? '',
    temario: entrada?.borrador.temario ?? registro?.temario ?? inscripcion?.temario ?? '',
  }));
  const [acepta, cambiarAcepta] = useState(Boolean(registro && registro.activa !== false));
  const [cupo, cambiarCupo] = useState(registro?.cupo ?? inscripcion?.cupo ?? 25);
  const [apertura, cambiarApertura] = useState(local(registro?.apertura ?? inscripcion?.apertura));
  const [cierre, cambiarCierre] = useState(local(registro?.cierre ?? inscripcion?.cierre));
  const [motivoPeriodo, cambiarMotivoPeriodo] = useState(registro?.motivo ?? '');
  const [orden, cambiarOrden] = useState(entrada?.orden);
  const [confirmando, pedirConfirmacion] = useState(false);
  const [revisado, confirmarRevision] = useState(false);
  const [motivoFechas, cambiarMotivoFechas] = useState('');
  const {
    datos: previa,
    actualizar: previsualizar,
    reiniciar: cerrarPrevia,
    cargando: generando,
    error: errorPrevia,
  } = useVistaPrevia();
  const [verHistorial, mostrarHistorial] = useState(false);
  const confirmacion = useRef(null);
  const form = useRef(null);
  const publicarBoton = useRef(null);
  const terminado = Boolean(inscripcion && inscripcion.estado !== 'programado');
  const fechasPublicadas = entrada?.fechasPublicadas ?? entrada?.publicado;
  const cambioFechas =
    (acepta || inscripcion) &&
    fechasPublicadas &&
    ['inicio', 'fin'].some((campo) => datos[campo] !== fechasPublicadas[campo]);
  const cambioPeriodo =
    publica &&
    acepta &&
    inscripcion &&
    !terminado &&
    (apertura !== local(inscripcion.apertura) || cierre !== local(inscripcion.cierre));
  const puedeGestionar = publica && Boolean(inscripcion || registro);
  const valoresActuales = JSON.stringify([
    valoresFichaTaller(datos),
    acepta ? [Number(cupo), apertura, cierre, motivoPeriodo.trim()] : null,
    orden === undefined ? null : Number(orden),
  ]);
  const valoresIniciales = useRef(valoresActuales);
  const modificado = valoresActuales !== valoresIniciales.current;
  const publicado = Boolean(entrada?.publicado);
  const cambiosPorPublicar = hayCambiosTallerPublico(entrada, datos, cuerpo().inscripcion);
  const puedePublicar =
    publica && inscripcion?.estado !== 'cancelado' && (!publicado || cambiosPorPublicar);

  useEffect(() => {
    alEditar(modificado);
  }, [alEditar, modificado]);

  useEffect(() => {
    if (confirmando) confirmacion.current?.focus();
  }, [confirmando]);

  function editar(accion) {
    accion();
    confirmarRevision(false);
    pedirConfirmacion(false);
  }
  function campo(nombre) {
    return {
      value: datos[nombre] ?? '',
      disabled: ocupado,
      onChange: ({ target }) => editar(() => cambiarDatos({ ...datos, [nombre]: target.value })),
    };
  }
  function cuerpo() {
    const ficha = { ...datos };
    delete ficha.inscripcion;
    const fecha = (valor, original) => (valor && valor === local(original) ? original : utc(valor));
    return {
      tipo: 'taller',
      datos: ficha,
      ...(orden === undefined ? {} : { orden: Number(orden) }),
      ...(publica &&
        !terminado && {
          inscripcion: acepta
            ? {
                cupo: Number(cupo),
                apertura: fecha(apertura, registro?.apertura ?? inscripcion?.apertura),
                cierre: fecha(cierre, registro?.cierre ?? inscripcion?.cierre),
                motivo: motivoPeriodo,
              }
            : null,
        }),
    };
  }
  async function guardar() {
    const taller = await consultarApi(entrada ? `/cms/entradas/${entrada.id}` : '/cms/entradas', {
      metodo: entrada ? 'PUT' : 'POST',
      datos: { ...cuerpo(), version: entrada?.version },
    });
    await alGuardar(taller);
    avisar('Borrador guardado. Los cambios aún no están publicados.');
    return taller;
  }
  async function publicar() {
    const taller = !entrada || modificado ? await guardar() : entrada;
    try {
      await consultarApi(`/cms/entradas/${taller.id}/publicar`, {
        metodo: 'POST',
        datos: { version: taller.version, confirmarRevision: true, motivo: motivoFechas },
      });
    } catch (error) {
      if (error.codigo === 'PUBLICACION_PENDIENTE') await alActualizar(taller.id);
      throw error;
    }
    await alActualizar(taller.id);
    avisar(
      publicado
        ? 'Cambios publicados en el portal.'
        : 'Taller publicado. El portal público ya está actualizado.',
    );
  }
  function deshacerConfirmacion() {
    pedirConfirmacion(false);
    confirmarRevision(false);
    publicarBoton.current?.focus();
  }
  async function retirar(eliminar) {
    if (
      eliminar &&
      !window.confirm('¿Eliminar este taller? La acción se registrará en la bitácora.')
    )
      return;
    try {
      await consultarApi(`/cms/entradas/${entrada.id}${eliminar ? '' : '/despublicar'}`, {
        metodo: eliminar ? 'DELETE' : 'POST',
        datos: { version: entrada.version },
      });
    } catch (error) {
      if (error.codigo === 'PUBLICACION_PENDIENTE')
        await alActualizar(eliminar ? null : entrada.id);
      throw error;
    }
    await alActualizar(eliminar ? null : entrada.id);
    avisar(eliminar ? 'Taller eliminado.' : 'El taller ya no aparece en el portal.');
  }

  return (
    <div className="cms-taller">
      {(entrada || publicacionPendiente) && (
        <div className="cms-taller-herramientas">
          {puedeGestionar && (
            <details className="cms-taller-gestion">
              <summary>
                <strong>Gestionar taller</strong>
                <small>Participantes, descargas y cierre</small>
              </summary>
              <OperacionTaller
                entrada={entrada}
                ejecutar={ejecutar}
                ocupado={ocupado}
                cambiosSinGuardar={modificado}
                actualizar={alActualizar}
                avisar={avisar}
                verParticipantes={() => alParticipantes(entrada.id)}
              />
            </details>
          )}
          <details className="cms-taller-acciones">
            <summary>
              <strong>Acciones del taller</strong>
              <small>Historial, visibilidad y eliminación</small>
            </summary>
            {modificado && <p>Guarda el borrador para habilitar las acciones de esta ficha.</p>}
            <div className="cms-taller-lista-acciones">
              {entrada && (
                <div>
                  <button
                    type="button"
                    className="secundario"
                    onClick={() => mostrarHistorial(!verHistorial)}
                    aria-expanded={verHistorial}
                  >
                    {verHistorial ? 'Ocultar historial' : 'Historial'}
                  </button>
                  <p>Consulta los datos guardados de cada versión.</p>
                </div>
              )}
              {publica && entrada && (
                <>
                  {publicado && (
                    <div>
                      <button
                        type="button"
                        className="secundario"
                        disabled={ocupado || modificado}
                        onClick={() => ejecutar(() => retirar(false))}
                      >
                        Despublicar
                      </button>
                      <p>Retira el taller del portal y conserva sus registros.</p>
                    </div>
                  )}
                  <div>
                    <button
                      type="button"
                      className="peligro"
                      disabled={ocupado || modificado}
                      onClick={() => ejecutar(() => retirar(true))}
                    >
                      Eliminar taller
                    </button>
                    <p>Solo para talleres sin consultas ni inscripciones.</p>
                  </div>
                </>
              )}
              {publica && publicacionPendiente && (
                <button
                  type="button"
                  className="secundario"
                  disabled={ocupado || modificado}
                  onClick={() =>
                    ejecutar(async () => {
                      await consultarApi('/cms/regenerar', { metodo: 'POST' });
                      await alActualizar(entrada?.id ?? null);
                      avisar('Portal regenerado.');
                    })
                  }
                >
                  Regenerar portal
                </button>
              )}
            </div>
            {verHistorial && (
              <HistorialTaller
                historial={entrada.historial}
                ocupado={ocupado || modificado}
                restaurar={(version) =>
                  ejecutar(async () => {
                    const item = await consultarApi(
                      `/cms/entradas/${entrada.id}/restaurar/${version}`,
                      {
                        metodo: 'POST',
                        datos: { version: entrada.version },
                      },
                    );
                    await alGuardar(item);
                    avisar('Versión restaurada como borrador.');
                  })
                }
              />
            )}
          </details>
        </div>
      )}
      {previa ? (
        <section className="cms-previa">
          <h3>Vista previa · sin publicar</h3>
          <button type="button" className="secundario" onClick={() => cerrarPrevia()}>
            Cerrar vista previa
          </button>
          <iframe title="Vista previa del portal" srcDoc={previa} sandbox="allow-same-origin" />
        </section>
      ) : (
        <form
          ref={form}
          onChange={generando || errorPrevia ? () => cerrarPrevia() : undefined}
          onSubmit={(e) => {
            cerrarPrevia();
            e.preventDefault();
            if (publicarBoton.current && e.nativeEvent.submitter === publicarBoton.current)
              pedirConfirmacion(true);
            else ejecutar(guardar);
          }}
        >
          <h3>Datos del taller</h3>
          <label>
            Nombre del taller
            <input maxLength={160} required {...campo('nombre')} />
          </label>
          <label>
            <span id="descripcion-taller">Descripción</span>
            <textarea
              aria-labelledby="descripcion-taller"
              rows={4}
              maxLength={4000}
              {...campo('descripcion')}
            />
          </label>
          <div className="cms-taller-campos">
            <label>
              Fecha de inicio del evento
              <input type="date" required={acepta && !terminado} {...campo('inicio')} />
            </label>
            <label>
              Fecha de conclusión del evento
              <input type="date" required={acepta && !terminado} {...campo('fin')} />
            </label>
          </div>
          <label>
            Sede
            <input
              maxLength={300}
              required={acepta && !terminado}
              {...campo('sede')}
              readOnly={!publica && Boolean(registro)}
            />
          </label>
          <label>
            <span id="temario-taller">Temario</span>
            <textarea
              aria-labelledby="temario-taller"
              rows={4}
              maxLength={4000}
              required={acepta && !terminado}
              {...campo('temario')}
              readOnly={!publica && Boolean(registro)}
            />
          </label>
          {publica && (
            <section className="cms-taller-registro">
              <label className="cms-check">
                <input
                  type="checkbox"
                  checked={acepta}
                  disabled={ocupado || terminado}
                  onChange={(e) => editar(() => cambiarAcepta(e.target.checked))}
                />
                Aceptar inscripciones en línea
              </label>
              {acepta && (
                <fieldset disabled={ocupado || terminado}>
                  <legend>Periodo de registro · hora de Ciudad de México</legend>
                  <div className="cms-taller-campos">
                    <label>
                      Cupo{' '}
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        required
                        value={cupo}
                        onChange={(e) => editar(() => cambiarCupo(e.target.value))}
                      />
                    </label>
                    <label>
                      Apertura del registro{' '}
                      <input
                        type="datetime-local"
                        required
                        value={apertura}
                        onChange={(e) => editar(() => cambiarApertura(e.target.value))}
                      />
                    </label>
                    <label>
                      Cierre del registro{' '}
                      <input
                        type="datetime-local"
                        required
                        value={cierre}
                        onChange={(e) => editar(() => cambiarCierre(e.target.value))}
                      />
                    </label>
                  </div>
                </fieldset>
              )}
            </section>
          )}
          {cambioPeriodo && (
            <label>
              Motivo del cambio del periodo de registro{' '}
              <input
                maxLength={500}
                required
                value={motivoPeriodo}
                onChange={(e) => editar(() => cambiarMotivoPeriodo(e.target.value))}
              />
            </label>
          )}
          <details className="cms-taller-opcionales">
            <summary>Datos adicionales</summary>
            <label>
              <span id="requisitos-taller">Requisitos</span>
              <textarea
                aria-labelledby="requisitos-taller"
                rows={2}
                maxLength={1000}
                {...campo('requisitos')}
              />
            </label>
            <div className="cms-taller-campos">
              <label>
                Costo indicativo <input maxLength={1000} {...campo('costo')} />
              </label>
              <label>
                Orden en la lista{' '}
                <input
                  type="number"
                  min={0}
                  max={10000}
                  disabled={ocupado}
                  value={orden ?? ''}
                  onChange={(e) => editar(() => cambiarOrden(e.target.value || undefined))}
                />
              </label>
              {!acepta && !inscripcion && (
                <label>
                  Estado del taller
                  <select {...campo('estadoTaller')}>
                    <option value="informativo">Información</option>
                    <option value="abierto">Convocatoria abierta</option>
                    <option value="cerrado">Cerrado</option>
                    <option value="concluido">Concluido</option>
                  </select>
                </label>
              )}
            </div>
          </details>
          <div className="cms-taller-pie">
            <p className="cms-taller-estado" role="status">
              <strong className={publicado ? 'cms-actualizado' : undefined}>
                {publicado ? 'Publicado' : entrada ? 'Borrador' : 'Taller nuevo'}
              </strong>
              <span>
                {modificado
                  ? 'Cambios por guardar'
                  : publicado
                    ? cambiosPorPublicar
                      ? 'Cambios pendientes de publicación'
                      : 'Al día'
                    : entrada
                      ? 'Pendiente de publicación'
                      : 'Completa los datos para empezar'}
              </span>
            </p>
            <div className="cms-acciones">
              {(!entrada || modificado) && (
                <button
                  type="submit"
                  className={publica ? 'secundario' : undefined}
                  disabled={ocupado}
                >
                  Guardar borrador
                </button>
              )}
              {errorPrevia && (
                <p role="alert" className="cms-error">
                  {errorPrevia}
                </p>
              )}
              <button
                type="button"
                className="secundario"
                disabled={ocupado}
                aria-busy={generando}
                aria-disabled={generando || ocupado}
                onClick={() => {
                  if (generando) return;
                  if (form.current.reportValidity())
                    previsualizar({ id: entrada?.id, ...cuerpo() });
                }}
              >
                Vista previa
              </button>
              {puedePublicar && (
                <button
                  type="submit"
                  ref={publicarBoton}
                  disabled={ocupado || inscripcion?.estado === 'cancelado'}
                >
                  {publicado ? 'Publicar cambios' : 'Publicar taller'}
                </button>
              )}
            </div>
          </div>
          {confirmando && (
            <section
              className="cms-taller-confirmacion"
              aria-labelledby="titulo-confirmacion-taller"
            >
              <h3 id="titulo-confirmacion-taller" tabIndex={-1} ref={confirmacion}>
                Confirmar publicación
              </h3>
              {publicado && <p>El portal se actualizará con los datos de este borrador.</p>}
              {cambioFechas && (
                <label>
                  Motivo del cambio de fechas del evento{' '}
                  <input
                    maxLength={500}
                    value={motivoFechas}
                    onChange={(e) => cambiarMotivoFechas(e.target.value)}
                  />
                </label>
              )}
              <label className="cms-check">
                <input
                  type="checkbox"
                  checked={revisado}
                  onChange={(e) => confirmarRevision(e.target.checked)}
                />
                Revisé los datos del taller antes de publicar.
              </label>
              <div className="cms-acciones">
                <button
                  type="button"
                  disabled={ocupado || !revisado || Boolean(cambioFechas && !motivoFechas.trim())}
                  onClick={() => ejecutar(publicar)}
                >
                  Confirmar publicación
                </button>
                <button
                  type="button"
                  className="secundario"
                  disabled={ocupado}
                  onClick={deshacerConfirmacion}
                >
                  Volver a los datos
                </button>
              </div>
            </section>
          )}
        </form>
      )}
    </div>
  );
}
