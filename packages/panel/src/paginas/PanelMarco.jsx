import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  ArrowUpRight,
  BookOpenText,
  CalendarDays,
  ChevronRight,
  History,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  UserCog,
  Users,
  X,
} from 'lucide-react';

const vistas = {
  inicio: ['Inicio', 'Resumen del departamento', LayoutDashboard],
  solicitudes: [
    'Solicitudes',
    'Atiende las consultas de talleres y las solicitudes de servicio social.',
    Inbox,
  ],
  participantes: [
    'Participantes',
    'Revisa inscripciones, asistencia e historial por taller.',
    Users,
  ],
  talleres: ['Talleres', 'Edita las convocatorias y configura fechas, sede y cupo.', CalendarDays],
  contenido: ['Contenido', 'Edita, revisa y publica la información del portal.', BookOpenText],
  operacion: [
    'Operación',
    'Registra producción y remisiones y consulta existencias del Módulo.',
    Package,
  ],
  bitacora: ['Bitácora', 'Consulta los movimientos del panel y los cambios registrados.', History],
  usuarios: ['Usuarios', 'Administra cuentas, roles y sesiones de acceso.', UserCog],
};
const roles = {
  admin: 'Administrador',
  responsable: 'Responsable',
  editor: 'Editor',
  operador: 'Operador',
};

const pantallaCompacta = window.matchMedia('(max-width: 999px)');
function observarPantalla(notificar) {
  pantallaCompacta.addEventListener('change', notificar);
  return () => pantallaCompacta.removeEventListener('change', notificar);
}

export function MarcaPanel() {
  return (
    <div className="cms-identidad">
      <img src="/panel/simce-192.png" width="48" height="48" alt="" />
      <div>
        <strong>SIMCE</strong>
        <small>Módulo de Carnes y Embutidos</small>
      </div>
    </div>
  );
}

export function PanelMarco({
  usuario,
  vista,
  navegar,
  ocupado,
  cerrarSesion,
  children,
  modoLocal,
}) {
  const compacto = useSyncExternalStore(observarPantalla, () => pantallaCompacta.matches);
  const menu = useRef(null);
  const titulo = useRef(null);
  const gestiona = !modoLocal && ['responsable', 'admin'].includes(usuario.rol);
  const grupos = gestiona
    ? {
        Gestión: ['inicio', 'solicitudes', 'participantes', 'talleres', 'contenido', 'operacion'],
        Administración: usuario.rol === 'admin' ? ['bitacora', 'usuarios'] : ['bitacora'],
      }
    : {
        Gestión: !modoLocal && usuario.rol === 'editor' ? ['talleres', 'contenido'] : ['operacion'],
      };

  useEffect(() => {
    document.title = vistas[vista][0] + ' | SIMCE';
    return () => {
      document.title = 'SIMCE | Panel';
    };
  }, [vista]);

  const portal = (
    <a className="cms-enlace-portal" href="/" target="_blank" rel="noreferrer">
      Ver portal público <ArrowUpRight size={18} aria-hidden="true" />
    </a>
  );
  const lateral = (
    <div className="cms-menu">
      <div className="cms-menu-cabecera">
        <MarcaPanel />
        {compacto && (
          <button type="button" aria-label="Cerrar menú" onClick={() => menu.current.close()}>
            <X aria-hidden="true" />
          </button>
        )}
      </div>
      <nav aria-label="Navegación del panel" className="cms-navegacion">
        {Object.entries(grupos).map(([grupo, secciones]) => (
          <div key={grupo}>
            <p>{grupo}</p>
            {secciones.map((clave) => {
              const [nombre, , Icono] = vistas[clave];
              return (
                <button
                  type="button"
                  key={clave}
                  aria-current={vista === clave ? 'page' : undefined}
                  disabled={ocupado}
                  onClick={() => {
                    menu.current?.close();
                    navegar(clave);
                    if (compacto) titulo.current?.focus();
                  }}
                >
                  <Icono size={20} aria-hidden="true" />
                  {nombre}
                  {vista === clave && <ChevronRight size={16} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="cms-menu-pie">
        {compacto && portal}
        <div className="cms-perfil">
          <span aria-hidden="true">
            {(usuario.correo || usuario.rol).slice(0, 1).toUpperCase()}
          </span>
          <div>
            <strong>{roles[usuario.rol]}</strong>
            <small>{usuario.correo}</small>
          </div>
        </div>
        <button type="button" disabled={ocupado} onClick={cerrarSesion}>
          <LogOut size={18} aria-hidden="true" /> Cerrar sesión
        </button>
      </div>
    </div>
  );

  return (
    <div className="cms cms-shell">
      <a className="cms-saltar" href="#contenido-panel">
        Saltar al contenido
      </a>
      {compacto ? (
        <>
          <div className="cms-barra-movil">
            <MarcaPanel />
            <button
              type="button"
              className="secundario"
              aria-label="Abrir menú"
              aria-haspopup="dialog"
              onClick={() => menu.current.showModal()}
            >
              <Menu size={20} aria-hidden="true" /> Menú
            </button>
          </div>
          <dialog ref={menu} aria-label="Menú del panel" className="cms-menu-movil">
            {lateral}
          </dialog>
        </>
      ) : (
        <aside className="cms-lateral">{lateral}</aside>
      )}
      <div className="cms-superficie">
        <header className="cms-pagina-cabecera">
          <div>
            <h1 ref={titulo} tabIndex={-1}>
              {vistas[vista][0]}
            </h1>
            <p>{vistas[vista][1]}</p>
          </div>
          {!compacto && portal}
        </header>
        <main className="cms-marco" id="contenido-panel" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
