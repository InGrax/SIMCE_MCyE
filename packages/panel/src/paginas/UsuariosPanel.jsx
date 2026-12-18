import { useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { consultarApi } from '../servicios/sesion.js';

const roles = {
  editor: 'Editor',
  operador: 'Operador',
  responsable: 'Responsable',
  admin: 'Administrador',
};
const nuevo = () => ({ correo: '', rol: 'operador', clave: '', activo: true });
export function UsuariosPanel({ ejecutar, ocupado, avisar }) {
  const [usuarios, establecerUsuarios] = useState([]);
  const [datos, establecerDatos] = useState(nuevo);
  const [sesiones, establecerSesiones] = useState(null);
  const [motivo, establecerMotivo] = useState('');
  const tituloEditor = useRef(null);
  async function cargar() {
    establecerUsuarios(await consultarApi('/usuarios'));
  }
  useEffect(() => {
    ejecutar(cargar);
  }, []);
  function seleccionar(usuario) {
    establecerDatos(usuario ? { ...usuario, clave: '' } : nuevo());
    establecerSesiones(null);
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
    <section className="cms-usuarios" aria-label="Administración de usuarios">
      <div className="cms-filtros-superiores cms-filtros-editor">
        <h2>Cuentas del módulo</h2>
        <button
          type="button"
          className="secundario"
          disabled={ocupado}
          onClick={() => ejecutar(cargar)}
        >
          <RefreshCw size={16} aria-hidden="true" /> Actualizar cuentas
        </button>
        <button type="button" disabled={ocupado} onClick={() => abrirCuenta(null)}>
          <Plus size={18} aria-hidden="true" /> Nueva cuenta
        </button>
      </div>
      <div className="cms-columnas">
        <aside className="cms-listado">
          <p className="cms-resultado-cantidad">
            {usuarios.length} {usuarios.length === 1 ? 'cuenta' : 'cuentas'}
          </p>
          <ul>
            {usuarios.map((u) => (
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
            <section aria-label="Sesiones de la cuenta">
              <h3>Sesiones</h3>
              <button
                type="button"
                className="secundario"
                disabled={ocupado}
                onClick={() =>
                  ejecutar(async () =>
                    establecerSesiones(await consultarApi(`/usuarios/${datos.id}/sesiones`)),
                  )
                }
              >
                Consultar sesiones
              </button>
              {sesiones !== null && <p role="status">Sesiones activas: {sesiones.length}</p>}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  ejecutar(async () => {
                    const cuenta = await consultarApi(`/usuarios/${datos.id}/revocar-sesiones`, {
                      metodo: 'POST',
                      datos: { version: datos.version, motivo },
                    });
                    establecerDatos({ ...cuenta, clave: '' });
                    establecerSesiones([]);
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
