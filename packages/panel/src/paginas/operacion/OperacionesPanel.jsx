import { useCallback, useEffect, useRef, useState } from 'react';
import { operacionLocal } from '../../local/operacion.js';
import { sincronizarOperacionLocal } from '../../servicios/operacion.js';
import { consultarApi, vigilarSesion } from '../../servicios/sesion.js';
import { CatalogoOperativo } from '../CatalogoOperativo.jsx';
import { BotonDescarga } from '../BotonDescarga.jsx';
import { CatalogoDescargado, ComprobarEtiqueta } from './CatalogoDescargado.jsx';
import { Conflictos } from './Conflictos.jsx';
import { Bascula } from './Bascula.jsx';
import { Inventario } from './Inventario.jsx';
import { Remisiones } from './Remisiones.jsx';
import { Reportes } from './Reportes.jsx';
import { Respaldo } from './Respaldo.jsx';
import { descargarBlob } from './controles.jsx';
import './operacion.css';

const secciones = [
  ['remisiones', 'Remisiones'],
  ['inventario', 'Inventario'],
  ['catalogo', 'Catálogo'],
  ['bascula', 'PLU y báscula'],
  ['reportes', 'Reportes'],
  ['conflictos', 'Por revisar'],
  ['respaldo', 'Respaldo'],
];
const fechaHora = new Intl.DateTimeFormat('es-MX', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Mexico_City',
});

export function OperacionesPanel({
  inicial = {},
  usuario,
  modoLocal,
  administra,
  ocupado: ocupadoGestor,
  ejecutar,
}) {
  const [seccion, cambiarSeccion] = useState(inicial.seccion ?? 'remisiones');
  const [crear, cambiarCrear] = useState(inicial.crear ?? false);
  const [modelo, cambiarModelo] = useState(null);
  const [ocupado, cambiarOcupado] = useState(false);
  const [sincronizando, cambiarSincronizando] = useState(false);
  const [enLinea, cambiarEnLinea] = useState(() => navigator.onLine);
  const [preparado, cambiarPreparado] = useState(false);
  const [falla, cambiarFalla] = useState(null);
  const [error, cambiarError] = useState('');
  const [mensaje, cambiarMensaje] = useState('');
  const accionActiva = useRef(false);
  const syncActiva = useRef(null);

  function abrirSeccion(id) {
    cambiarCrear(false);
    cambiarSeccion(id);
    cambiarError('');
    cambiarMensaje('');
  }

  const refrescar = useCallback(async () => {
    cambiarModelo(await operacionLocal.modelo(usuario));
    cambiarPreparado((await operacionLocal.accesoLocal())?.id === usuario.id);
  }, [usuario]);

  const sincronizar = useCallback(
    async (trasCambio = false) => {
      // Un cambio guardado durante una descarga necesita una lectura posterior.
      if (trasCambio && syncActiva.current) await syncActiva.current;
      if (modoLocal || !navigator.onLine || syncActiva.current) return syncActiva.current;
      syncActiva.current = (async () => {
        cambiarSincronizando(true);
        try {
          await sincronizarOperacionLocal(operacionLocal, usuario);
          cambiarFalla(null);
        } catch (e) {
          cambiarFalla(e);
        } finally {
          try {
            await refrescar();
          } catch (e) {
            cambiarError(e.message);
          }
          syncActiva.current = null;
          cambiarSincronizando(false);
        }
      })();
      return syncActiva.current;
    },
    [modoLocal, usuario, refrescar],
  );

  useEffect(() => {
    refrescar().catch((e) => cambiarError(e.message));
    sincronizar();
    const conectar = () => {
      cambiarEnLinea(true);
      sincronizar();
    };
    const desconectar = () => cambiarEnLinea(false);
    window.addEventListener('online', conectar);
    window.addEventListener('offline', desconectar);
    const intervalo = setInterval(sincronizar, 30_000);
    return () => {
      window.removeEventListener('online', conectar);
      window.removeEventListener('offline', desconectar);
      clearInterval(intervalo);
    };
  }, [refrescar, sincronizar]);

  async function intentar(accion, alError = cambiarError) {
    if (accionActiva.current) return false;
    accionActiva.current = true;
    cambiarOcupado(true);
    cambiarError('');
    cambiarMensaje('');
    try {
      return (await accion()) ?? true;
    } catch (e) {
      alError(e.message);
      return false;
    } finally {
      accionActiva.current = false;
      cambiarOcupado(false);
    }
  }
  function registra(tipo, preparar, registro, alError) {
    return intentar(async () => {
      const resultado = await operacionLocal.registrar(
        usuario,
        tipo,
        preparar(),
        registro
          ? {
              agregadoId: registro.uuid,
              versionBase: registro.version,
            }
          : {},
      );
      await refrescar();
      if (tipo !== 'AGREGAR_RENGLON') cambiarMensaje('Cambio guardado en este dispositivo.');
      sincronizar(true);
      return resultado;
    }, alError);
  }
  async function descargar(uuid, folio) {
    const comprobar = vigilarSesion();
    const local = await operacionLocal.obtenerPdf(usuario, uuid);
    comprobar();
    if (local)
      return descargarBlob(new Blob([local.bytes], { type: 'application/pdf' }), `${folio}.pdf`);
    if (!conectado) throw new Error('Este PDF se puede descargar cuando se recupere la conexión.');
    const archivo = await consultarApi(`/operacion/documentos/${uuid}/pdf`);
    await operacionLocal.guardarPdf(usuario, uuid, new Uint8Array(await archivo.arrayBuffer()));
    comprobar();
    descargarBlob(archivo, `${folio}.pdf`);
  }
  const reconciliar = useCallback(
    async (datos) => {
      await operacionLocal.reconciliar(usuario, datos);
      await refrescar();
    },
    [usuario, refrescar],
  );
  const vista = modelo?.vista;
  const cola = modelo?.cola ?? [];
  const pendientes = cola.filter((r) => r.estado === 'PENDIENTE');
  const conflictos = cola.filter((r) => ['RECHAZADA', 'CONFLICTO'].includes(r.estado)).length;
  const conectado = enLinea && !modoLocal && falla?.codigo !== 'SIN_CONEXION';
  const puedePreparar = conectado && vista?.catalogo;
  const ultima = modelo?.replica.ultimaSincronizacion;
  const herramientas = secciones.filter(([id]) => id !== 'reportes' || administra);
  return (
    <section className="cms-bandeja operacion" aria-label="Operación del módulo">
      <header className="cms-bandeja-barra operacion-barra">
        <details className="operacion-sincronizacion">
          <summary>
            <span className="operacion-senal" data-conectado={conectado} aria-hidden="true" />
            <strong role="status">
              {conectado ? 'Con conexión' : 'Sin conexión'} · {pendientes.length}{' '}
              {pendientes.length === 1 ? 'pendiente' : 'pendientes'}
              {conflictos > 0 && ` · ${conflictos} por revisar`}
            </strong>
            <span className="operacion-sinc-etiqueta">Sincronización</span>
          </summary>
          <small>
            {ultima
              ? `Última sincronización ${fechaHora.format(new Date(ultima))}`
              : 'Aún sin sincronizar'}
          </small>
          <div className="operacion-acciones">
            <button
              type="button"
              className="secundario"
              disabled={sincronizando || modoLocal || !enLinea}
              onClick={() => sincronizar()}
            >
              {sincronizando ? 'Sincronizando…' : 'Sincronizar'}
            </button>
            {puedePreparar && (
              <button
                type="button"
                className="secundario"
                disabled={ocupado || sincronizando}
                onClick={() =>
                  intentar(async () => {
                    if (!navigator.serviceWorker?.controller)
                      throw new Error(
                        'Espera a que el panel termine de instalarse o recárgalo con conexión.',
                      );
                    await operacionLocal.preparar(usuario);
                    await navigator.storage?.persist?.().catch(() => false);
                    await refrescar();
                    cambiarMensaje(
                      'Dispositivo preparado para continuar sin conexión durante 72 horas.',
                    );
                  })
                }
              >
                {preparado ? 'Renovar preparación' : 'Preparar dispositivo'}
              </button>
            )}
          </div>
        </details>
        {pendientes.some((p) => Date.now() - Date.parse(p.comando.ocurridaEn) > 7 * 86400_000) && (
          <small>Hay operaciones pendientes desde hace más de siete días.</small>
        )}
      </header>
      {vista?.catalogo?.precios.some(
        (precio) =>
          precio.simulado &&
          vista.catalogo.productos.some((p) => p.activo && precio.uuid === p.precio_bascula_uuid),
      ) && (
        <p className="operacion-aviso" role="note">
          Hay precios de prueba. Usa las etiquetas del simulador solo para ensayos.
        </p>
      )}
      {falla && falla.codigo !== 'SIN_CONEXION' && (
        <div className="cms-error" role="alert">
          {falla.message}
          {['CURSOR_REQUIERE_REINICIO', 'REPLICA_INCOMPLETA'].includes(falla.codigo) && (
            <button
              type="button"
              className="secundario"
              disabled={ocupado}
              onClick={() =>
                intentar(async () => {
                  await operacionLocal.reiniciarReplica(usuario);
                  await sincronizar(true);
                })
              }
            >
              Reconstruir réplica
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="cms-error" role="alert">
          {error}
        </p>
      )}
      {mensaje && (
        <p className="cms-exito" role="status">
          {mensaje}
        </p>
      )}
      <div className="cms-bandeja-barra operacion-herramientas">
        <label className="operacion-selector">
          Herramienta
          <select
            value={seccion}
            disabled={ocupado || ocupadoGestor}
            onChange={(e) => abrirSeccion(e.target.value)}
          >
            {herramientas.map(([id, etiqueta]) => (
              <option key={id} value={id}>
                {etiqueta}
              </option>
            ))}
          </select>
        </label>
        <nav className="cms-categorias" aria-label="Herramientas de operación">
          {herramientas.map(([id, etiqueta]) => (
            <button
              type="button"
              key={id}
              aria-pressed={id === seccion}
              disabled={ocupado || ocupadoGestor}
              onClick={() => abrirSeccion(id)}
            >
              {etiqueta}
            </button>
          ))}
        </nav>
      </div>
      {seccion === 'respaldo' ? (
        <Respaldo
          {...{ usuario, ocupado, intentar }}
          incidencias={modelo?.replica.incidenciasRespaldo ?? []}
          alRestaurar={async () => {
            await refrescar();
            sincronizar(true);
          }}
        />
      ) : seccion === 'reportes' ? (
        conectado && administra ? (
          <Reportes ocupado={ocupado} />
        ) : (
          <p className="cms-vacio">
            Conéctate para consultar y exportar los reportes del servidor.
          </p>
        )
      ) : seccion === 'conflictos' ? (
        <Conflictos
          {...{ cola, conectado, administra, ocupado, intentar }}
          reconciliar={reconciliar}
        />
      ) : seccion === 'catalogo' && conectado && administra ? (
        <>
          <CatalogoOperativo
            administra
            avisar={(texto) => {
              cambiarMensaje(texto);
              sincronizar(true);
            }}
            ocupado={ocupadoGestor}
            ejecutar={ejecutar}
            acciones={
              <BotonDescarga
                disabled={ocupado}
                descargar={async () =>
                  descargarBlob(
                    await consultarApi('/productos/exportar-bascula'),
                    'programacion-manual-bascula.csv',
                  )
                }
              >
                Descargar lista para programar la báscula
              </BotonDescarga>
            }
          />
          {vista?.catalogo && <ComprobarEtiqueta {...{ vista, ocupado }} />}
        </>
      ) : !vista?.catalogo ? (
        <p className="cms-vacio" role="status">
          {sincronizando || (!modelo && !error)
            ? 'Descargando catálogo y movimientos…'
            : 'Sincroniza para descargar el catálogo operativo.'}
        </p>
      ) : seccion === 'bascula' ? (
        <Bascula
          {...{ vista, intentar }}
          sincronizar={() => sincronizar(true)}
          editar={conectado && administra}
          ocupado={ocupado}
          abrirCatalogo={() => abrirSeccion('catalogo')}
        />
      ) : seccion === 'catalogo' ? (
        <>
          <CatalogoDescargado {...{ vista, ocupado }} />
          <ComprobarEtiqueta {...{ vista, ocupado }} />
        </>
      ) : seccion === 'inventario' ? (
        <Inventario {...{ vista, ocupado, administra, crear }} registrar={registra} />
      ) : (
        <Remisiones {...{ vista, registra, ocupado, administra, usuario, descargar, crear }} />
      )}
    </section>
  );
}
