import { useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { consultarApi } from '../servicios/sesion.js';
import { useConsultaPanel } from './useConsultaPanel.js';

const roles = {
  editor: 'Editor',
  operador: 'Operador',
  responsable: 'Responsable',
  admin: 'Administrador',
};
const nuevo = () => ({ correo: '', rol: 'operador', clave: '', activo: true });
const consultarUsuarios = () => consultarApi('/usuarios');
const consultarSesiones = (id) => consultarApi(`/usuarios/${id}/sesiones`);
export function UsuariosPanel({ ejecutar, ocupado, avisar }) {
  const {
    datos: usuarios,
    error,
    cargando,
    actualizar,
    cargar,
  } = useConsultaPanel(consultarUsuarios);
  const [datos, establecerDatos] = useState(nuevo);
  const sesiones = useConsultaPanel(consultarSesiones, { alMontar: false });
  const [motivo, establecerMotivo] = useState('');
  const tituloEditor = useRef(null);
  function seleccionar(usuario) {
    establecerDatos(usuario ? { ...usuario, clave: '' } : nuevo());
    sesiones.reiniciar();
    establecerMotivo('');
  }
  function abrirCuenta(usuario) {
    seleccionar(usuario);
    if (matchMedia('(max-width: 800px)').matches) {
      requestAnimationFrame(() => tituloEditor.current?.focus());
    }
  }
  async function guardar(evento) {
    evento.preventDefault();
    await ejecutar(async () => {
      const payload = datos.id
        ? { correo: datos.correo, rol: datos.rol, activo: datos.activo, version: datos.version }
        : { correo: datos.correo, rol: datos.rol, clave: datos.clave };
      await consultarApi(datos.id ? `/usuarios/${datos.id}` : '/usuarios', {
        metodo: datos.id ? 'PATCH' : 'POST',
        datos: payload,
      });
      seleccionar(null);
      await cargar();
      avisar(
        datos.id
          ? 'Cuenta actualizada. Sus sesiones y enlaces anteriores se invalidaron.'
          : 'Cuenta creada. Debe cambiar su contraseña en el primer ingreso.',
      );
    });
  }
  return (
    <section className="cms-usuarios" aria-label="Administración de usuarios" aria-busy={cargando}>
      <div className="cms-filtros-superiores cms-filtros-editor">
        <h2>Cuentas del módulo</h2>
        <button
          type="button"
          className="secundario"
          disabled={ocupado}
          onClick={() => actualizar()}
        >
          <RefreshCw size={16} aria-hidden="true" /> Actualizar cuentas
        </button>
        <button type="button" disabled={ocupado} onClick={() => abrirCuenta(null)}>
          <Plus size={18} aria-hidden="true" /> Nueva cuenta
        </button>
      </div>
      <div className="cms-columnas">
        <aside className="cms-listado">
          {error && (
            <p role="alert" className="cms-error">
              {error}
            </p>
          )}
          {!usuarios && cargando && (
            <p className="cms-resultado-cantidad cms-cargando" role="status">
              Cargando cuentas…
            </p>
          )}
          {usuarios && (
            <p className="cms-resultado-cantidad">
              {usuarios.length} {usuarios.length === 1 ? 'cuenta' : 'cuentas'}
            </p>
          )}
          <ul>
            {usuarios?.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  className="cms-entrada"
                  aria-label={`${u.correo} · ${roles[u.rol]} · ${u.activo ? 'Activa' : 'Inactiva'}`}
                  disabled={ocupado}
                  aria-pressed={datos.id === u.id}
                  onClick={() => abrirCuenta(u)}
                >
                  <strong>{u.correo}</strong>
                  <span className="cms-publicacion" data-publicada={u.activo}>
                    {roles[u.rol]} · {u.activo ? 'Activa' : 'Inactiva'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <div className="cms-editor">
          <h2 ref={tituloEditor} tabIndex={-1}>
            {datos.id ? 'Editar cuenta' : 'Crear cuenta'}
          </h2>
          <form onSubmit={guardar}>
            <fieldset disabled={ocupado}>
              <label>
                Correo de la cuenta
                <input
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="off"
                  value={datos.correo}
                  onChange={(e) => establecerDatos({ ...datos, correo: e.target.value })}
                />
              </label>
              <label>
                Rol de la cuenta
                <select
                  value={datos.rol}
                  onChange={(e) => establecerDatos({ ...datos, rol: e.target.value })}
                >
                  {Object.entries(roles).map(([id, nombre]) => (
                    <option key={id} value={id}>
                      {nombre}
                    </option>
                  ))}
                </select>
              </label>
              {!datos.id ? (
                <>
                  <label>
                    Contraseña inicial
                    <input
                      type="password"
                      required
                      minLength={10}
                      maxLength={200}
                      autoComplete="new-password"
                      value={datos.clave}
                      onChange={(e) => establecerDatos({ ...datos, clave: e.target.value })}
                    />
                  </label>
                  <p>
                    La persona deberá cambiarla al ingresar. Entrégala por el canal privado
                    acordado.
                  </p>
                </>
              ) : (
                <>
                  <label className="cms-check">
                    <input
                      type="checkbox"
                      checked={datos.activo}
                      onChange={(e) => establecerDatos({ ...datos, activo: e.target.checked })}
                    />
                    Cuenta activa
                  </label>
                  <p>
                    Guardar cierra las sesiones de esta cuenta e invalida sus enlaces de
                    recuperación.
                  </p>
                </>
              )}
              <button type="submit">{datos.id ? 'Guardar cuenta' : 'Crear cuenta'}</button>
            </fieldset>
          </form>
          {datos.id && (
            <section aria-label="Sesiones de la cuenta" aria-busy={sesiones.cargando}>
              <h3>Sesiones</h3>
              <button
                type="button"
                className="secundario"
                disabled={ocupado}
                onClick={() => sesiones.actualizar(datos.id)}
              >
                Consultar sesiones
              </button>
              {sesiones.error && (
                <p className="cms-error" role="alert">
                  {sesiones.error}
                </p>
              )}
              {sesiones.datos && <p role="status">Sesiones activas: {sesiones.datos.length}</p>}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  ejecutar(async () => {
                    const cuenta = await consultarApi(`/usuarios/${datos.id}/revocar-sesiones`, {
                      metodo: 'POST',
                      datos: { version: datos.version, motivo },
                    });
                    establecerDatos({ ...cuenta, clave: '' });
                    sesiones.reiniciar([]);
                    establecerMotivo('');
                    await cargar();
                    avisar('Sesiones revocadas. La cuenta podrá volver a iniciar sesión.');
                  });
                }}
              >
                <label>
                  Motivo de revocación
                  <input
                    required
                    minLength={5}
                    maxLength={500}
                    value={motivo}
                    onChange={(e) => establecerMotivo(e.target.value)}
                    disabled={ocupado}
                  />
                </label>
                <button type="submit" className="peligro" disabled={ocupado}>
                  Revocar todas las sesiones
                </button>
              </form>
            </section>
          )}
        </div>
      </div>
    </section>
  );
}
