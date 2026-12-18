import { useDeferredValue, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  Clock3,
  Inbox,
  Mail,
  RefreshCw,
  Search,
  SearchX,
  Users,
  X,
} from 'lucide-react';
import { consultarApi } from '../servicios/sesion.js';
import {
  DetalleParticipante,
  DetalleSolicitud,
  EstadoSolicitud,
  etiquetasEstado,
  fechaPanel,
} from './DetalleAtencion.jsx';

const titulos = { consultas: 'Consultas de talleres', intereses: 'Servicio social' };

export function SolicitudesPanel({ ejecutar, ocupado, participantes = false, tallerInicial = '' }) {
  const [datos, cambiarDatos] = useState(null);
  const [error, cambiarError] = useState('');
  const [categoria, cambiarCategoria] = useState(participantes ? 'inscripciones' : 'consultas');
  const [busqueda, cambiarBusqueda] = useState('');
  const [actividad, cambiarActividad] = useState(participantes ? tallerInicial : '');
  const [estado, cambiarEstado] = useState('');
  const [seleccion, seleccionar] = useState(null);
  const [detalleMovil, mostrarDetalle] = useState(false);
  const encabezado = useRef(null);
  const listado = useRef(null);
  const filaActual = useRef(null);
  const termino = useDeferredValue(busqueda.trim().toLowerCase());
  const social = categoria === 'intereses';
  async function cargar() {
    cambiarDatos(await consultarApi('/cms/solicitudes'));
    cambiarError('');
  }
  useEffect(() => {
    let activo = true;
    consultarApi('/cms/solicitudes')
      .then((resultado) => {
        if (activo) cambiarDatos(resultado);
      })
      .catch((e) => {
        if (activo) cambiarError(e.message);
      });
    return () => {
      activo = false;
    };
  }, []);
  useEffect(() => {
    if (detalleMovil && matchMedia('(max-width: 760px)').matches) encabezado.current?.focus();
  }, [detalleMovil, seleccion]);
  const actividades = (social ? datos?.programas : datos?.talleres) ?? [];
  const nombreActividad = (r) =>
    r.programaNombre ??
    r.tallerNombre ??
    actividades.find((a) => a.id === (social ? r.programaId : r.tallerId))?.nombre ??
    'Actividad del Módulo';
  const registros = datos?.[categoria] ?? [];
  const filas = registros.filter(
    (r) =>
      (!actividad || (social ? r.programaId : r.tallerId) === actividad) &&
      (!estado || r.estado === estado) &&
      [r.nombre, r.correo, r.folio, nombreActividad(r)].some((v) =>
        v?.toLowerCase().includes(termino),
      ),
  );
  const registro = registros.find((r) => r.id === seleccion) ?? filas[0];
  function reiniciarSeleccion() {
    seleccionar(null);
    mostrarDetalle(false);
  }
  async function actualizarDetalle() {
    seleccionar(registro.id);
    await cargar();
  }
  const estadosFiltro = participantes
    ? ['confirmada', 'cancelada', 'asistio']
    : ['pendiente', 'respondida', 'aceptada', 'rechazada', 'cancelada'];
  function elegirCategoria(clave) {
    cambiarCategoria(clave);
    cambiarBusqueda('');
    cambiarActividad('');
    cambiarEstado('');
    seleccionar(null);
    mostrarDetalle(false);
    ejecutar(cargar);
  }
  const detalleVisible = detalleMovil && Boolean(registro);
  const hayFiltros = Boolean(busqueda || estado || actividad);
  const pendientes =
    !participantes && !hayFiltros ? registros.filter((r) => r.estado === 'pendiente').length : 0;
  const sinResultados = registros.length > 0 && !filas.length;
  const IconoVacio = sinResultados ? SearchX : participantes ? Users : Inbox;
  function limpiarFiltros() {
    cambiarBusqueda('');
    cambiarEstado('');
    cambiarActividad('');
    reiniciarSeleccion();
    listado.current?.focus();
  }
  const filtros = (
    <>
      <label className="cms-busqueda">
        Buscar por nombre, correo o folio
        <span>
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            placeholder="Nombre, correo o folio"
            value={busqueda}
            onChange={(e) => {
              cambiarBusqueda(e.target.value);
              reiniciarSeleccion();
            }}
            disabled={ocupado}
            maxLength={160}
          />
        </span>
      </label>
      <label>
        Estado
        <select
          value={estado}
          onChange={(e) => {
            cambiarEstado(e.target.value);
            reiniciarSeleccion();
          }}
          disabled={ocupado}
        >
          <option value="">Todos</option>
          {estadosFiltro.map((clave) => (
            <option key={clave} value={clave}>
              {etiquetasEstado[clave]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {social ? 'Programa' : 'Taller'}
        <select
          value={actividad}
          onChange={(e) => {
            cambiarActividad(e.target.value);
            reiniciarSeleccion();
          }}
          disabled={ocupado}
        >
          <option value="">Todos</option>
          {actividades.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </select>
      </label>
    </>
  );
  const cantidad = (
    <div className="cms-recuento">
      <p ref={listado} tabIndex={-1} aria-live="polite" className="cms-resultado-cantidad">
        {filas.length} {filas.length === 1 ? 'registro' : 'registros'}
      </p>
      {pendientes > 0 && (
        <button
          type="button"
          className="cms-filtro-rapido"
          disabled={ocupado}
          title="Mostrar solo pendientes"
          onClick={() => {
            cambiarEstado('pendiente');
            reiniciarSeleccion();
            listado.current?.focus();
          }}
        >
          <Clock3 size={15} aria-hidden="true" />
          {pendientes} {pendientes === 1 ? 'pendiente' : 'pendientes'}
        </button>
      )}
      {hayFiltros && (
        <button
          className="cms-filtro-rapido"
          type="button"
          disabled={ocupado}
          onClick={limpiarFiltros}
        >
          <X size={15} aria-hidden="true" /> Limpiar filtros
        </button>
      )}
    </div>
  );
  return (
    <section
      className="cms-bandeja"
      id="solicitudes-panel"
      aria-label={participantes ? 'Gestión de participantes' : 'Bandeja de solicitudes'}
    >
      <div className="cms-bandeja-barra">
        {participantes ? (
          <strong className="cms-inscripciones">
            Inscripciones {datos && <span>{datos.inscripciones.length}</span>}
          </strong>
        ) : (
          <nav className="cms-categorias" aria-label="Tipos de solicitudes">
            {Object.entries(titulos).map(([clave, titulo]) => (
              <button
                type="button"
                key={clave}
                aria-pressed={categoria === clave}
                disabled={ocupado}
                onClick={() => elegirCategoria(clave)}
              >
                {titulo} {datos && <span>{datos[clave].length}</span>}
              </button>
            ))}
          </nav>
        )}
        <button
          type="button"
          className="secundario cms-actualizar"
          aria-label="Actualizar"
          title="Actualizar"
          disabled={ocupado}
          onClick={() => ejecutar(cargar)}
        >
          <RefreshCw size={17} aria-hidden="true" /> <span>Actualizar</span>
        </button>
      </div>
      {error && (
        <p className="cms-error" role="alert">
          {error}
        </p>
      )}
      {!datos && !error && (
        <p className="cms-bandeja-espera" role="status">
          Cargando {participantes ? 'inscripciones' : 'solicitudes'}…
        </p>
      )}
      {datos && (
        <div
          className="cms-filtros-superiores"
          role="group"
          aria-label={participantes ? 'Filtros de participantes' : 'Filtros de solicitudes'}
          data-detalle={detalleVisible}
        >
          {filtros}
        </div>
      )}
      {datos && (
        <div
          className={registro ? 'cms-bandeja-columnas' : 'cms-bandeja-vacia'}
          data-detalle={detalleVisible}
        >
          <section className="cms-bandeja-listado" aria-label="Listado de registros">
            {cantidad}
            {filas.length ? (
              <ul className="cms-bandeja-registros">
                {filas.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      className="cms-bandeja-fila"
                      ref={registro?.id === r.id ? filaActual : null}
                      aria-pressed={registro?.id === r.id}
                      disabled={ocupado}
                      onClick={() => {
                        seleccionar(r.id);
                        mostrarDetalle(true);
                      }}
                    >
                      <span className="cms-bandeja-fila-cabecera">
                        <strong>{r.nombre}</strong>
                        <EstadoSolicitud estado={r.estado} />
                      </span>
                      <span className="cms-bandeja-asunto">{nombreActividad(r)}</span>
                      <span className="cms-bandeja-meta">
                        <span className="cms-folio">{r.folio}</span>
                        <span>{fechaPanel(r.creadoEn ?? r.momento, true)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="cms-vacio cms-detalle-vacio">
                <IconoVacio size={28} aria-hidden="true" />
                <strong>
                  {sinResultados
                    ? 'Sin resultados'
                    : `Todavía no hay ${participantes ? 'inscripciones' : 'solicitudes'}`}
                </strong>
                <p>
                  {sinResultados
                    ? 'Prueba con otro nombre, correo o folio, o limpia los filtros.'
                    : 'Los registros aparecerán aquí cuando se envíen desde el portal.'}
                </p>
              </div>
            )}
          </section>
          {registro && (
            <section className="cms-bandeja-detalle" aria-label="Detalle del registro">
              <button
                type="button"
                className="secundario cms-volver-lista"
                onClick={() => {
                  mostrarDetalle(false);
                  requestAnimationFrame(() => {
                    (filaActual.current ?? listado.current)?.focus();
                  });
                }}
              >
                <ArrowLeft size={18} aria-hidden="true" /> Volver a la lista
              </button>
              <div ref={encabezado} tabIndex={-1} className="cms-detalle-encabezado">
                <div className="cms-detalle-folio">
                  <span className="cms-folio">{registro.folio}</span>
                  <EstadoSolicitud estado={registro.estado} />
                </div>
                <h2>{registro.nombre}</h2>
                <p className="cms-detalle-asunto">
                  <CalendarDays size={16} aria-hidden="true" />
                  {nombreActividad(registro)}
                </p>
                <div className="cms-contacto">
                  <p>
                    <Mail size={16} aria-hidden="true" />
                    {registro.correo}
                  </p>
                  <p>
                    <Clock3 size={16} aria-hidden="true" />
                    {fechaPanel(registro.creadoEn ?? registro.momento)}
                  </p>
                </div>
              </div>
              {!filas.includes(registro) && (
                <p className="cms-fuera-filtro">
                  Este registro ya no coincide con los filtros activos.
                </p>
              )}
              {participantes ? (
                <DetalleParticipante
                  key={registro.id}
                  registro={registro}
                  taller={datos.talleres.find((t) => t.id === registro.tallerId)}
                  aviso={datos.aviso}
                  ejecutar={ejecutar}
                  ocupado={ocupado}
                  cargar={actualizarDetalle}
                />
              ) : (
                <DetalleSolicitud
                  key={registro.id}
                  registro={registro}
                  social={social}
                  ejecutar={ejecutar}
                  ocupado={ocupado}
                  cargar={actualizarDetalle}
                />
              )}
            </section>
          )}
        </div>
      )}
    </section>
  );
}
