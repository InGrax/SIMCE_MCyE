import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Plus } from 'lucide-react';
import './gestor.css';
import './editores.css';
import './bandejas.css';
import { rolesOperativos } from '@simce/dominio';
import { useVistaPrevia } from './useVistaPrevia.js';
import { consultarApi, establecerSesion, renovarSesion } from '../servicios/sesion.js';
import { Prototipo } from './Prototipo.jsx';
import { EditorTaller } from './EditorTaller.jsx';
import { hayCambiosTallerPublico } from './estadoTaller.js';
import { AccionesContenido } from './AccionesContenido.jsx';
import { FotografiasEntrada } from './ImagenContenido.jsx';
import {
  hayCambiosContenidoPublico,
  hayCambiosFicha,
  nuevaFichaContenido,
} from './estadoContenido.js';
import { SolicitudesPanel } from './SolicitudesPanel.jsx';
import { InicioPanel } from './InicioPanel.jsx';
import { MarcaPanel, PanelMarco } from './PanelMarco.jsx';
import { OperacionesPanel } from './operacion/OperacionesPanel.jsx';
import { operacionLocal } from '../local/operacion.js';
import { sincronizarOperacionLocal } from '../servicios/operacion.js';
import { UsuariosPanel } from './UsuariosPanel.jsx';
import { AuditoriaPanel } from './AuditoriaPanel.jsx';
import { RecuperarAcceso, RestablecerAcceso } from './RecuperarAcceso.jsx';

const nombres = {
  area: 'Áreas',
  practica: 'Prácticas académicas',
  actividad: 'Servicios y actividades',
  producto: 'Productos',
  programa: 'Servicio social',
  taller: 'Talleres',
  aviso: 'Avisos',
  institucion: 'Información institucional',
  galeria: 'Galería',
};
const especificos = {
  area: ['etiqueta'],
  practica: ['carrera', 'asignatura', 'licenciaturas'],
  actividad: ['areas', 'enfoque'],
  producto: ['especies', 'enfoque', 'mostrarPrecio', 'precio'],
  programa: ['codigo', 'licenciaturas', 'actividades'],
  aviso: ['fecha'],
  institucion: ['responsable', 'correo', 'mapa', 'ubicacion', 'objetivo'],
  galeria: ['areaId'],
};
const etiquetas = {
  nombre: 'Nombre o título',
  descripcion: 'Descripción',
  foto: 'Imagen',
  alt: 'Texto alternativo',
  etiqueta: 'Etiqueta del área',
  carrera: 'Licenciatura o ámbito académico',
  asignatura: 'Asignatura',
  licenciaturas: 'Licenciaturas (una por línea)',
  areas: 'Áreas donde se realiza',
  areaId: 'Área de la galería',
  enfoque: 'Enfoque académico o proceso',
  especies: 'Especies (una por línea)',
  codigo: 'Clave del programa',
  actividades: 'Actividades (una por línea)',
  fecha: 'Fecha del aviso',
  responsable: 'Responsable',
  correo: 'Correo institucional',
  mapa: 'Enlace de Google Maps',
  ubicacion: 'Ubicación',
  objetivo: 'Objetivo institucional',
  precio: 'Precio por kilogramo (MXN)',
  mostrarPrecio: 'Mostrar el precio en el portal',
};
const listas = ['licenciaturas', 'especies', 'actividades'];
const imagenTipos = ['area', 'practica', 'actividad', 'producto', 'galeria'];

function Acceso({ recibir, ejecutar, ocupado, estado, recuperar }) {
  return (
    <main className="cms-acceso">
      <section className="cms-login">
        <MarcaPanel />
        <h1>Acceso al panel</h1>
        <p>Ingresa con tu cuenta del CEA para administrar el módulo.</p>
        {estado}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const datos = new FormData(e.currentTarget);
            ejecutar(async () =>
              recibir(
                await consultarApi('/auth/login', {
                  metodo: 'POST',
                  datos: Object.fromEntries(datos),
                }),
              ),
            );
          }}
        >
          <label>
            Correo
            <input name="correo" type="email" autoComplete="username" required maxLength={160} />
          </label>
          <label>
            Contraseña
            <input
              name="clave"
              type="password"
              autoComplete="current-password"
              required
              maxLength={200}
            />
          </label>
          <button disabled={ocupado}>
            Iniciar sesión <ArrowRight size={18} aria-hidden="true" />
          </button>
        </form>
        <button type="button" className="secundario" disabled={ocupado} onClick={recuperar}>
          Olvidé mi contraseña
        </button>
        <a href="/">
          <ArrowLeft size={16} aria-hidden="true" /> Volver al portal público
        </a>
      </section>
    </main>
  );
}

function CambioClave({ recibir, ejecutar, ocupado, volver, estado }) {
  return (
    <main className="cms-acceso">
      <section className="cms-login">
        <MarcaPanel />
        <h1>Cambia tu contraseña inicial</h1>
        <p>Elige una contraseña personal de al menos 10 caracteres.</p>
        {estado}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ejecutar(async () =>
              recibir(
                await consultarApi('/auth/clave', {
                  metodo: 'POST',
                  datos: Object.fromEntries(new FormData(e.currentTarget)),
                }),
              ),
            );
          }}
        >
          <label>
            Contraseña inicial
            <input
              type="password"
              name="anterior"
              autoComplete="current-password"
              required
              maxLength={200}
            />
          </label>
          <label>
            Nueva contraseña
            <input
              type="password"
              name="nueva"
              autoComplete="new-password"
              minLength={10}
              maxLength={200}
              required
            />
          </label>
          <button disabled={ocupado}>Actualizar contraseña</button>
        </form>
        <button type="button" className="secundario" disabled={ocupado} onClick={volver}>
          Volver al inicio de sesión
        </button>
        <a href="/">
          <ArrowLeft size={16} aria-hidden="true" /> Volver al portal público
        </a>
      </section>
    </main>
  );
}

function SubirImagen({ alSubir, ejecutar, ocupado }) {
  const [archivo, cambiarArchivo] = useState(null);
  const [vista, cambiarVista] = useState('');
  const [alt, cambiarAlt] = useState('');
  const [recorte, cambiarRecorte] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const [recortar, activarRecorte] = useState(false);
  const imagen = useRef(null);
  useEffect(() => {
    if (!archivo) {
      cambiarVista('');
      return;
    }
    const url = URL.createObjectURL(archivo);
    cambiarVista(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);
  const cambiar = (campo, valor) => cambiarRecorte({ ...recorte, [campo]: Number(valor) });
  return (
    <details className="cms-medios">
      <summary>Subir y recortar una imagen</summary>
      <div className="cms-medios-cuerpo">
        <label>
          Archivo JPEG, PNG o WebP · máximo 5 MB
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files[0];
              if (file?.size > 5 * 1024 * 1024) {
                ejecutar(async () => {
                  throw new Error('El archivo supera los 5 MB.');
                });
                return;
              }
              cambiarArchivo(file ?? null);
            }}
          />
        </label>
        {vista && (
          <>
            <div className="cms-recorte">
              <img
                ref={imagen}
                src={vista}
                alt="Vista del recorte"
                onLoad={() =>
                  cambiarRecorte({
                    left: 0,
                    top: 0,
                    width: imagen.current.naturalWidth,
                    height: imagen.current.naturalHeight,
                  })
                }
              />
              {recortar && (
                <span
                  style={{
                    left: `${(recorte.left / (imagen.current?.naturalWidth || 1)) * 100}%`,
                    top: `${(recorte.top / (imagen.current?.naturalHeight || 1)) * 100}%`,
                    width: `${(recorte.width / (imagen.current?.naturalWidth || 1)) * 100}%`,
                    height: `${(recorte.height / (imagen.current?.naturalHeight || 1)) * 100}%`,
                  }}
                />
              )}
            </div>
            <label className="cms-check">
              <input
                type="checkbox"
                checked={recortar}
                onChange={(e) => activarRecorte(e.target.checked)}
              />
              Recortar imagen
            </label>
            {recortar && (
              <div className="cms-recorte-campos">
                {[
                  ['left', 'Desde la izquierda'],
                  ['top', 'Desde arriba'],
                  ['width', 'Ancho'],
                  ['height', 'Alto'],
                ].map(([campo, titulo]) => (
                  <label key={campo}>
                    {titulo} (px)
                    <input
                      type="number"
                      min={campo === 'width' || campo === 'height' ? 1 : 0}
                      max={
                        campo === 'left' || campo === 'width'
                          ? imagen.current?.naturalWidth
                          : imagen.current?.naturalHeight
                      }
                      value={recorte[campo]}
                      onChange={(e) => cambiar(campo, e.target.value)}
                    />
                  </label>
                ))}
              </div>
            )}
          </>
        )}
        <label>
          Texto alternativo
          <input
            value={alt}
            onChange={(e) => cambiarAlt(e.target.value)}
            maxLength={300}
            placeholder="Describe lo que aporta la imagen"
          />
        </label>
        <button
          type="button"
          disabled={ocupado || !archivo || !alt.trim()}
          onClick={() =>
            ejecutar(async () => {
              const medio = await consultarApi('/cms/medios', {
                metodo: 'POST',
                cuerpo: archivo,
                cabeceras: {
                  'Content-Type': 'application/octet-stream',
                  'X-Imagen-Alt': encodeURIComponent(alt),
                  ...(recortar ? { 'X-Recorte': JSON.stringify(recorte) } : {}),
                },
              });
              await alSubir(medio);
              cambiarArchivo(null);
              cambiarAlt('');
            })
          }
        >
          Subir imagen
        </button>
      </div>
    </details>
  );
}

export function GestorContenido() {
  const [recuperando, cambiarRecuperando] = useState(false);
  const [tokenRecuperacion, cambiarTokenRecuperacion] = useState(
    () => new URLSearchParams(location.hash.slice(1)).get('restablecer') ?? '',
  );
  const [sesion, cambiarSesion] = useState(undefined);
  const [contenido, cambiarContenido] = useState(null);
  const [tipo, cambiarTipo] = useState('area');
  const [entrada, cambiarEntrada] = useState(null);
  const [datos, cambiarDatos] = useState({});
  const [orden, cambiarOrden] = useState(0);
  const [mensaje, cambiarMensaje] = useState('');
  const [error, cambiarError] = useState('');
  const [ocupado, cambiarOcupado] = useState(false);
  const [confirmar, confirmarRevision] = useState(false);
  const [confirmando, mostrarConfirmacion] = useState(false);
  const {
    datos: previa,
    actualizar: previsualizar,
    reiniciar: cerrarPrevia,
    cargando: generando,
    error: errorPrevia,
  } = useVistaPrevia();
  const [vista, cambiarVista] = useState(null);
  const [espacio, cambiarEspacio] = useState('ficha');
  const [opcionesVista, cambiarOpcionesVista] = useState({});
  const bloqueo = useRef(false);
  const editado = useRef(false);
  const tituloEditor = useRef(null);
  const confirmacion = useRef(null);
  const botonPublicar = useRef(null);
  const ultimaSesion = useRef(null);
  const modificado =
    tipo !== 'taller' &&
    (hayCambiosFicha(datos, entrada?.borrador ?? nuevaFichaContenido) ||
      Number(orden) !== (entrada?.orden ?? 0));
  useEffect(() => {
    if (tipo !== 'taller') editado.current = modificado;
  }, [tipo, modificado]);
  useEffect(() => {
    if (confirmando) confirmacion.current?.focus();
  }, [confirmando]);

  function cerrarConfirmacion() {
    mostrarConfirmacion(false);
    confirmarRevision(false);
  }

  function recibir(valor) {
    const previa = ultimaSesion.current;
    ultimaSesion.current = valor;
    establecerSesion(valor?.token, recibir);
    cambiarSesion(valor);
    if (valor?.local) cambiarVista('operacion');
    if (valor && !valor.local) operacionLocal.actualizarAcceso(valor.usuario).catch(() => {});
    if (
      previa?.local &&
      valor &&
      !valor.local &&
      previa.usuario.id === valor.usuario.id &&
      !rolesOperativos.includes(valor.usuario.rol)
    ) {
      operacionLocal
        .pendientes(previa.usuario)
        .then((cola) => {
          if (cola.length)
            cambiarError(
              `La cuenta perdió el permiso de operación. Se conservaron ${cola.length} operaciones en este dispositivo para revisión.`,
            );
        })
        .catch(() => {});
    }
    if (!valor) {
      editado.current = false;
      cambiarContenido(null);
      cambiarEntrada(null);
      cambiarTipo('area');
      cambiarDatos({});
      cambiarOrden(0);
      cerrarPrevia();
      cambiarVista(null);
      cambiarOpcionesVista({});
      cambiarEspacio('ficha');
      cerrarConfirmacion();
    }
  }
  useEffect(() => {
    const recibirEnlace = () => {
      const parametros = new URLSearchParams(location.hash.slice(1));
      if (!parametros.has('restablecer')) return;
      cambiarTokenRecuperacion(parametros.get('restablecer') ?? '');
      cambiarError('');
      cambiarMensaje('');
      history.replaceState(null, '', location.pathname + location.search);
    };
    recibirEnlace();
    window.addEventListener('hashchange', recibirEnlace);
    return () => window.removeEventListener('hashchange', recibirEnlace);
  }, []);
  useEffect(() => {
    renovarSesion()
      .then(recibir)
      .catch(async (error) => {
        if (error.codigo === 'SIN_CONEXION') {
          const usuario = await operacionLocal.accesoLocal().catch(() => null);
          if (usuario) return recibir({ usuario, local: true });
        }
        cambiarSesion(null);
      });
  }, []);
  useEffect(() => {
    if (!sesion?.local) return;
    const reconectar = () =>
      renovarSesion()
        .then(recibir)
        .catch(() => {});
    window.addEventListener('online', reconectar);
    const intervalo = setInterval(() => {
      if (navigator.onLine) reconectar();
    }, 30_000);
    return () => {
      window.removeEventListener('online', reconectar);
      clearInterval(intervalo);
    };
  }, [sesion?.local]);
  useEffect(() => {
    if (!sesion || sesion.local) return;
    let actividad = Date.now();
    let comprobacion = Date.now();
    const actualizar = () => {
      actividad = Date.now();
    };
    const temporizador = setInterval(() => {
      if (Date.now() - actividad > 8 * 3600_000) {
        consultarApi('/auth/salir', { metodo: 'POST' }).catch(() => {});
        recibir(null);
      } else if (Date.now() - comprobacion > 15 * 60_000 && Date.now() - actividad < 15 * 60_000) {
        comprobacion = Date.now();
        consultarApi('/auth/yo').catch((e) => cambiarError(e.message));
      }
    }, 60000);
    window.addEventListener('pointerdown', actualizar);
    window.addEventListener('keydown', actualizar);
    document.addEventListener('scroll', actualizar, { passive: true });
    return () => {
      clearInterval(temporizador);
      window.removeEventListener('pointerdown', actualizar);
      window.removeEventListener('keydown', actualizar);
      document.removeEventListener('scroll', actualizar);
    };
  }, [sesion?.usuario?.id, sesion?.local]);
  useEffect(() => {
    const avisar = (e) => {
      if (editado.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, []);
  async function cargar() {
    const valor = await consultarApi('/cms/entradas');
    cambiarContenido(valor);
    return valor;
  }
  useEffect(() => {
    if (sesion && !sesion.local && !sesion.usuario.debeCambiar && sesion.usuario.rol !== 'operador')
      cargar().catch((e) => cambiarError(e.message));
  }, [sesion?.usuario?.id, sesion?.usuario?.debeCambiar, sesion?.local]);
  async function ejecutar(accion) {
    if (bloqueo.current) return;
    bloqueo.current = true;
    cambiarOcupado(true);
    cambiarError('');
    cambiarMensaje('');
    try {
      await accion();
    } catch (e) {
      cambiarError(e.message);
    } finally {
      bloqueo.current = false;
      cambiarOcupado(false);
    }
  }
  function cerrarSesion() {
    return ejecutar(async () => {
      if (editado.current && !window.confirm('¿Cerrar sesión y descartar los cambios sin guardar?'))
        return;
      await operacionLocal.bloquear().catch((error) => {
        if (sesion?.local) throw error;
      });
      try {
        if (!sesion?.local)
          await consultarApi('/auth/salir', { metodo: 'POST', reintentar: false });
        cambiarMensaje('Inicia sesión para continuar.');
      } finally {
        recibir(null);
      }
    });
  }
  function mostrarEspacio(destino) {
    if (destino === espacio && !previa) return;
    cambiarEspacio(destino);
    cerrarPrevia();
    cerrarConfirmacion();
    cambiarError('');
    cambiarMensaje('');
  }
  function seleccionar(item, nuevoTipo = tipo, destino = 'ficha') {
    if (editado.current && !window.confirm('Hay cambios sin guardar. ¿Quieres descartarlos?'))
      return false;
    cambiarTipo(nuevoTipo);
    cambiarEspacio(destino);
    cambiarEntrada(item);
    cambiarDatos(structuredClone(item?.borrador ?? nuevaFichaContenido));
    cambiarOrden(item?.orden ?? 0);
    cerrarConfirmacion();
    editado.current = false;
    cerrarPrevia();
    cambiarError('');
    cambiarMensaje('');
    return true;
  }
  function campo(nombre, valor) {
    cambiarDatos((actual) => ({ ...actual, [nombre]: valor }));
    cerrarConfirmacion();
  }
  function abrirEditor(item) {
    if (seleccionar(item) && matchMedia('(max-width: 800px)').matches)
      requestAnimationFrame(() => tituloEditor.current?.focus());
  }
  async function guardar() {
    const item = await consultarApi(entrada ? `/cms/entradas/${entrada.id}` : '/cms/entradas', {
      metodo: entrada ? 'PUT' : 'POST',
      datos: { tipo, datos, version: entrada?.version, orden: Number(orden) },
    });
    editado.current = false;
    cambiarEntrada(item);
    cambiarDatos(item.borrador);
    cambiarOrden(item.orden ?? 0);
    await cargar();
    return item;
  }

  async function actualizarPublicacion(ruta, item, mensaje, metodo = 'POST') {
    try {
      await consultarApi(ruta, {
        metodo,
        ...(item && {
          datos: { version: item.version, confirmarRevision: ruta.endsWith('/publicar') },
        }),
      });
    } catch (error) {
      if (error.codigo === 'PUBLICACION_PENDIENTE') {
        const actual = await cargar();
        if (item) seleccionar(actual.entradas.find((e) => e.id === item.id) ?? null, tipo, espacio);
      }
      throw error;
    }
    const actual = await cargar();
    if (item) seleccionar(actual.entradas.find((e) => e.id === item.id) ?? null, tipo, espacio);
    cambiarMensaje(mensaje);
  }

  async function publicarContenido() {
    const item = !entrada || modificado ? await guardar() : entrada;
    const mensaje = entrada?.publicado
      ? 'Cambios publicados en el portal.'
      : esAviso
        ? 'Aviso publicado en el portal.'
        : 'Entrada publicada en el portal.';
    await actualizarPublicacion(`/cms/entradas/${item.id}/publicar`, item, mensaje);
  }

  function retirarContenido(eliminar) {
    const confirmacion = eliminar
      ? esAviso
        ? '¿Eliminar este aviso? Se borrará del portal y del panel.'
        : '¿Eliminar esta entrada y su historial? Esta acción es definitiva.'
      : esAviso
        ? '¿Archivar este aviso? Dejará de aparecer en el portal.'
        : '¿Retirar esta entrada del portal público?';
    if (!window.confirm(confirmacion)) return;
    const mensaje = esAviso
      ? eliminar
        ? 'Aviso eliminado.'
        : 'Aviso archivado. Su ficha sigue disponible en el panel.'
      : eliminar
        ? 'Entrada eliminada.'
        : 'Entrada retirada del portal. Su borrador está disponible.';
    ejecutar(() =>
      actualizarPublicacion(
        `/cms/entradas/${entrada.id}${eliminar ? '' : '/despublicar'}`,
        entrada,
        mensaje,
        eliminar ? 'DELETE' : 'POST',
      ),
    );
  }

  function restaurarContenido(version) {
    ejecutar(async () => {
      const item = await consultarApi(`/cms/entradas/${entrada.id}/restaurar/${version}`, {
        metodo: 'POST',
        datos: { version: entrada.version },
      });
      seleccionar(item);
      await cargar();
      cambiarMensaje('Versión restaurada como borrador.');
      tituloEditor.current?.focus();
    });
  }

  const administraAvisos = sesion?.usuario?.rol === 'admin';
  const publica = administraAvisos || sesion?.usuario?.rol === 'responsable';
  const esAviso = tipo === 'aviso';
  const archivado = esAviso && Boolean(entrada?.archivadoEn);
  const publicado = Boolean(entrada?.publicado);
  const fotoGuardada = entrada?.borrador.foto ?? '';
  const cambiosPorPublicar = tipo !== 'taller' && hayCambiosContenidoPublico(entrada);
  const publicacionPendiente = Boolean(
    publica && contenido && contenido.revisionPortal !== contenido.revisionHtml,
  );
  const puedePublicar =
    publica && (!archivado || administraAvisos) && (!publicado || cambiosPorPublicar || modificado);
  const espacios = [
    ['ficha', 'Ficha'],
    ...(imagenTipos.includes(tipo) ? [['imagenes', 'Imágenes']] : []),
  ];
  const vistaActual =
    sesion?.local || sesion?.usuario?.rol === 'operador'
      ? 'operacion'
      : publica
        ? (vista ?? 'inicio')
        : vista === 'talleres'
          ? 'talleres'
          : 'contenido';
  useEffect(() => {
    const usuario = sesion?.usuario;
    if (
      !usuario ||
      sesion.local ||
      usuario.debeCambiar ||
      !rolesOperativos.includes(usuario.rol) ||
      vistaActual === 'operacion'
    )
      return;
    async function sincronizarSiPendiente() {
      if (navigator.onLine && (await operacionLocal.pendientes(usuario)).length)
        await sincronizarOperacionLocal(operacionLocal, usuario);
    }
    const conectar = () => sincronizarSiPendiente().catch(() => {});
    conectar();
    window.addEventListener('online', conectar);
    return () => window.removeEventListener('online', conectar);
  }, [
    sesion?.usuario?.id,
    sesion?.usuario?.rol,
    sesion?.usuario?.debeCambiar,
    sesion?.local,
    vistaActual,
  ]);
  function navegar(destino, opciones = {}) {
    if (destino === vistaActual) return;
    if (destino === 'talleres' && tipo !== 'taller') {
      if (!seleccionar(null, 'taller')) return;
    } else if (destino === 'contenido' && tipo === 'taller') {
      if (!seleccionar(null, 'area')) return;
    } else if (tipo === 'taller' && editado.current) {
      if (!window.confirm('Hay cambios sin guardar. ¿Quieres descartarlos?')) return;
      editado.current = false;
    }
    cambiarOpcionesVista(opciones);
    cerrarPrevia();
    cambiarVista(destino);
    cambiarError('');
    cambiarMensaje('');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  const estado = (
    <>
      {error && (
        <div className="cms-error" role="alert">
          {error}
        </div>
      )}
      {mensaje && (
        <div className="cms-exito" role="status">
          {mensaje}
        </div>
      )}
    </>
  );
  if (tokenRecuperacion)
    return (
      <RestablecerAcceso
        ocupado={ocupado}
        estado={estado}
        volver={async () => {
          await cerrarSesion();
          cambiarTokenRecuperacion('');
        }}
        ejecutar={(nueva, confirmacion) =>
          ejecutar(async () => {
            if (nueva !== confirmacion) throw new Error('Las contraseñas no coinciden.');
            await consultarApi('/auth/restablecer', {
              metodo: 'POST',
              datos: { token: tokenRecuperacion, nueva },
              reintentar: false,
            });
            recibir(null);
            cambiarTokenRecuperacion('');
            cambiarRecuperando(false);
            cambiarMensaje('Contraseña actualizada. Inicia sesión con tu nueva contraseña.');
          })
        }
      />
    );
  if (sesion === undefined)
    return (
      <main className="cms-acceso">
        <p role="status">Comprobando sesión…</p>
      </main>
    );
  if (!sesion)
    return recuperando ? (
      <RecuperarAcceso
        ocupado={ocupado}
        estado={estado}
        volver={() => {
          cambiarRecuperando(false);
          cambiarError('');
          cambiarMensaje('');
        }}
        ejecutar={(correo) =>
          ejecutar(async () => {
            const respuesta = await consultarApi('/auth/recuperar', {
              metodo: 'POST',
              datos: { correo },
            });
            cambiarMensaje(respuesta.mensaje);
          })
        }
      />
    ) : (
      <Acceso
        recibir={recibir}
        ejecutar={ejecutar}
        ocupado={ocupado}
        estado={estado}
        recuperar={() => {
          cambiarRecuperando(true);
          cambiarError('');
          cambiarMensaje('');
        }}
      />
    );
  if (sesion.usuario.debeCambiar)
    return (
      <CambioClave
        recibir={recibir}
        ejecutar={ejecutar}
        ocupado={ocupado}
        volver={cerrarSesion}
        estado={estado}
      />
    );
  if (location.pathname.includes('/prototipo'))
    return (
      <>
        <a href="/panel/">Volver al gestor</a>
        <Prototipo />
      </>
    );
  const entradas = ['talleres', 'contenido'].includes(vistaActual)
    ? contenido?.entradas.filter((e) => e.tipo === tipo).sort((a, b) => a.orden - b.orden)
    : undefined;
  return (
    <PanelMarco
      usuario={sesion.usuario}
      modoLocal={sesion.local}
      vista={vistaActual}
      navegar={navegar}
      ocupado={ocupado}
      cerrarSesion={cerrarSesion}
    >
      {estado}
      {vistaActual === 'inicio' ? (
        <InicioPanel navegar={navegar} />
      ) : vistaActual === 'operacion' ? (
        <OperacionesPanel
          key={sesion.usuario.id}
          inicial={opcionesVista}
          usuario={sesion.usuario}
          modoLocal={sesion.local}
          administra={publica}
          {...{ ejecutar, ocupado }}
        />
      ) : ['solicitudes', 'participantes'].includes(vistaActual) ? (
        <SolicitudesPanel
          key={vistaActual}
          ejecutar={ejecutar}
          ocupado={ocupado}
          participantes={vistaActual === 'participantes'}
          inicial={opcionesVista}
        />
      ) : vistaActual === 'usuarios' ? (
        <UsuariosPanel ejecutar={ejecutar} ocupado={ocupado} avisar={cambiarMensaje} />
      ) : vistaActual === 'bitacora' ? (
        <AuditoriaPanel ocupado={ocupado} />
      ) : (
        <div className="cms-columnas cms-columnas-con-barra">
          <div
            className="cms-filtros-superiores cms-filtros-editor"
            role="group"
            aria-label={
              vistaActual === 'talleres' ? 'Acciones de talleres' : 'Filtros de contenido'
            }
          >
            {vistaActual === 'talleres' ? (
              <h2>Convocatorias</h2>
            ) : (
              <label>
                Tipo de contenido
                <select
                  value={tipo}
                  disabled={ocupado}
                  onChange={(e) => seleccionar(null, e.target.value)}
                >
                  {Object.entries(nombres)
                    .filter(([clave]) => clave !== 'taller')
                    .map(([clave, nombre]) => (
                      <option value={clave} key={clave}>
                        {nombre}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <button type="button" disabled={ocupado} onClick={() => abrirEditor(null)}>
              <Plus size={18} aria-hidden="true" />
              {vistaActual === 'talleres' ? 'Crear taller' : 'Crear entrada'}
            </button>
          </div>
          <aside className="cms-listado">
            <p className="cms-resultado-cantidad">
              {entradas
                ? `${entradas.length} ${entradas.length === 1 ? 'registro' : 'registros'}`
                : 'Cargando entradas…'}
            </p>
            {entradas?.length === 0 && (
              <p className="cms-vacio">
                {tipo === 'taller'
                  ? 'Aquí aparecerán los talleres que guardes.'
                  : 'Aquí aparecerán las entradas que guardes.'}
              </p>
            )}
            <ul>
              {entradas?.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="cms-entrada"
                    aria-pressed={entrada?.id === item.id}
                    disabled={ocupado}
                    onClick={() => abrirEditor(item)}
                  >
                    <strong>{item.borrador.nombre ?? item.borrador.titulo}</strong>
                    <span
                      className="cms-publicacion"
                      data-publicada={Boolean(item.publicado && !item.archivadoEn)}
                    >
                      {item.archivadoEn ? 'Archivado' : item.publicado ? 'Publicado' : 'Borrador'}
                      {item.publicado &&
                      (item.tipo === 'taller'
                        ? hayCambiosTallerPublico(item)
                        : hayCambiosContenidoPublico(item))
                        ? ' · cambios pendientes'
                        : ''}
                    </span>
                    {item.validacion === 'referencia' && (
                      <span>Contenido de referencia por validar</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <section className="cms-editor" aria-labelledby="cms-titulo-editor">
            <h2 id="cms-titulo-editor" ref={tituloEditor} tabIndex={-1}>
              {entrada
                ? (entrada.borrador.nombre ?? entrada.borrador.titulo)
                : tipo === 'taller'
                  ? 'Nuevo taller'
                  : `Nueva entrada · ${nombres[tipo]}`}
            </h2>
            {tipo === 'taller' && contenido && contenido.edicionUnificadaTalleres !== true && (
              <p className="cms-error" role="alert">
                El servidor usa la versión anterior. Actualízalo para guardar el taller y su
                inscripción juntos.
              </p>
            )}
            {tipo === 'taller' ? (
              <EditorTaller
                key={entrada ? `${entrada.id}-${entrada.version}` : 'nuevo-taller'}
                entrada={entrada}
                publica={publica}
                ocupado={ocupado || contenido?.edicionUnificadaTalleres !== true}
                ejecutar={ejecutar}
                alEditar={(modificado) => (editado.current = modificado)}
                alGuardar={async (item) => {
                  editado.current = false;
                  cambiarEntrada(item);
                  await cargar();
                }}
                alActualizar={async (id) => {
                  const actual = await cargar();
                  editado.current = false;
                  seleccionar(actual.entradas.find((e) => e.id === id) ?? null);
                }}
                alParticipantes={(taller) => navegar('participantes', { taller })}
                avisar={cambiarMensaje}
                publicacionPendiente={publicacionPendiente}
              />
            ) : (
              <div className="cms-contenido">
                <AccionesContenido
                  key={entrada?.id ?? tipo}
                  entrada={entrada}
                  publica={publica}
                  administra={administraAvisos}
                  pendiente={publicacionPendiente}
                  ocupado={ocupado || Boolean(previa)}
                  modificado={modificado}
                  campos={['descripcion', ...(especificos[tipo] ?? []), 'alt'].map((clave) => [
                    clave,
                    etiquetas[clave].replace(' (una por línea)', ''),
                  ])}
                  areas={
                    new Map(
                      (contenido?.entradas ?? [])
                        .filter((e) => e.tipo === 'area')
                        .map((area) => [area.id, area.borrador.nombre]),
                    )
                  }
                  restaurar={restaurarContenido}
                  retirar={retirarContenido}
                  regenerar={() =>
                    ejecutar(() =>
                      actualizarPublicacion('/cms/regenerar', null, 'Portal regenerado.'),
                    )
                  }
                />
                {espacios.length > 1 && (
                  <nav className="cms-editor-navegacion" aria-label="Secciones de la entrada">
                    {espacios.map(([id, etiqueta]) => (
                      <button
                        key={id}
                        type="button"
                        className={espacio === id && !previa ? undefined : 'secundario'}
                        aria-current={espacio === id && !previa ? 'page' : undefined}
                        disabled={ocupado}
                        onClick={() => mostrarEspacio(id)}
                      >
                        {etiqueta}
                      </button>
                    ))}
                  </nav>
                )}
                {!previa && (
                  <form
                    onChange={generando || errorPrevia ? () => cerrarPrevia() : undefined}
                    onSubmit={(e) => {
                      cerrarPrevia();
                      e.preventDefault();
                      if (e.nativeEvent.submitter === botonPublicar.current && puedePublicar) {
                        mostrarConfirmacion(true);
                      } else if (!entrada || modificado) {
                        ejecutar(async () => {
                          await guardar();
                          cerrarConfirmacion();
                          cambiarMensaje('Borrador guardado.');
                        });
                      }
                    }}
                  >
                    <h3>{espacio === 'ficha' ? 'Ficha de contenido' : 'Imágenes de la entrada'}</h3>
                    <fieldset className="cms-contenido-campos" disabled={ocupado}>
                      {espacio === 'ficha' &&
                        ['nombre', 'descripcion', ...(especificos[tipo] ?? [])].map((nombre) => {
                          const valor =
                            datos[nombre] ?? (nombre === 'nombre' ? datos.titulo : '') ?? '';
                          if (nombre === 'areaId')
                            return (
                              <label key={nombre}>
                                {etiquetas[nombre]}
                                <select
                                  value={valor}
                                  onChange={(e) => campo(nombre, e.target.value)}
                                >
                                  <option value="">Galería general (sin área)</option>
                                  {contenido?.entradas
                                    .filter((e) => e.tipo === 'area')
                                    .map((area) => (
                                      <option key={area.id} value={area.id}>
                                        {area.borrador.nombre}
                                      </option>
                                    ))}
                                </select>
                              </label>
                            );
                          if (nombre === 'mostrarPrecio')
                            return (
                              <label className="cms-check" key={nombre}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(valor)}
                                  onChange={(e) => campo(nombre, e.target.checked)}
                                />
                                {etiquetas[nombre]}
                              </label>
                            );
                          if (nombre === 'areas')
                            return (
                              <fieldset key={nombre}>
                                <legend>{etiquetas[nombre]}</legend>
                                {contenido?.entradas
                                  .filter((e) => e.tipo === 'area')
                                  .map((area) => (
                                    <label className="cms-check" key={area.id}>
                                      <input
                                        type="checkbox"
                                        checked={
                                          (datos.areas ?? []).includes(area.id) ||
                                          (datos.areas ?? []).includes(area.borrador.nombre)
                                        }
                                        onChange={(e) =>
                                          campo(
                                            'areas',
                                            e.target.checked
                                              ? [...(datos.areas ?? []), area.id]
                                              : (datos.areas ?? []).filter(
                                                  (id) =>
                                                    id !== area.id && id !== area.borrador.nombre,
                                                ),
                                          )
                                        }
                                      />
                                      {area.borrador.nombre}
                                    </label>
                                  ))}
                              </fieldset>
                            );
                          const multilinea =
                            listas.includes(nombre) ||
                            ['descripcion', 'objetivo', 'requisitos'].includes(nombre);
                          return (
                            <label key={nombre} htmlFor={`cms-contenido-${nombre}`}>
                              <span id={`cms-etiqueta-${nombre}`}>{etiquetas[nombre]}</span>
                              {multilinea ? (
                                <textarea
                                  id={`cms-contenido-${nombre}`}
                                  aria-labelledby={`cms-etiqueta-${nombre}`}
                                  rows={4}
                                  value={Array.isArray(valor) ? valor.join('\n') : valor}
                                  maxLength={4000}
                                  onChange={(e) =>
                                    campo(
                                      nombre,
                                      listas.includes(nombre)
                                        ? e.target.value.split('\n')
                                        : e.target.value,
                                    )
                                  }
                                />
                              ) : (
                                <input
                                  id={`cms-contenido-${nombre}`}
                                  type={
                                    ['inicio', 'fin', 'fecha'].includes(nombre)
                                      ? 'date'
                                      : nombre === 'correo'
                                        ? 'email'
                                        : nombre === 'precio'
                                          ? 'number'
                                          : 'text'
                                  }
                                  step={nombre === 'precio' ? '0.01' : undefined}
                                  min={nombre === 'precio' ? 0 : undefined}
                                  value={valor}
                                  maxLength={nombre === 'nombre' ? 160 : 1000}
                                  required={nombre === 'nombre'}
                                  onChange={(e) => campo(nombre, e.target.value)}
                                />
                              )}
                            </label>
                          );
                        })}
                      {espacio === 'imagenes' && (
                        <>
                          <FotografiasEntrada
                            guardada={entrada?.borrador}
                            seleccion={datos}
                            publicada={entrada?.publicado?.foto}
                          />
                          <label>
                            Imagen asociada
                            <select
                              value={datos.foto ?? ''}
                              onChange={(e) => {
                                const ruta = e.target.value;
                                const medio = contenido?.medios.find((m) => m.ruta === ruta);
                                campo('foto', ruta);
                                campo(
                                  'alt',
                                  ruta && ruta === fotoGuardada
                                    ? (entrada.borrador.alt ?? '')
                                    : (medio?.alt ?? ''),
                                );
                              }}
                            >
                              <option value="">Sin imagen</option>
                              {fotoGuardada &&
                                !contenido?.medios.some((m) => m.ruta === fotoGuardada) && (
                                  <option value={fotoGuardada}>Fotografía actual</option>
                                )}
                              {contenido?.medios.map((m) => (
                                <option key={m.id} value={m.ruta}>
                                  {m.alt}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Texto alternativo de esta imagen
                            <input
                              value={datos.alt ?? ''}
                              maxLength={300}
                              onChange={(e) => campo('alt', e.target.value)}
                              required={Boolean(datos.foto)}
                            />
                          </label>
                          <SubirImagen
                            ejecutar={ejecutar}
                            ocupado={ocupado}
                            alSubir={async (medio) => {
                              await cargar();
                              campo('foto', medio.ruta);
                              campo('alt', medio.alt);
                              cambiarMensaje(
                                'Imagen validada y comprimida. Guarda el borrador para asociarla.',
                              );
                            }}
                          />
                        </>
                      )}
                      {espacio === 'ficha' && (
                        <label>
                          Orden en la lista
                          <input
                            type="number"
                            min={0}
                            max={10000}
                            value={orden}
                            onChange={(e) => {
                              cambiarOrden(e.target.value);
                              cerrarConfirmacion();
                            }}
                          />
                        </label>
                      )}
                    </fieldset>
                    <div className="cms-editor-pie">
                      <p className="cms-editor-estado" role="status">
                        <strong className={publicado ? 'cms-actualizado' : undefined}>
                          {archivado
                            ? 'Archivado'
                            : publicado
                              ? 'Publicado'
                              : entrada
                                ? 'Borrador'
                                : 'Nueva entrada'}
                        </strong>
                        <span>
                          {modificado
                            ? 'Cambios por guardar'
                            : archivado
                              ? publicacionPendiente
                                ? 'Actualización del portal pendiente'
                                : 'Fuera del portal'
                              : publicado
                                ? cambiosPorPublicar
                                  ? 'Cambios pendientes de publicación'
                                  : publicacionPendiente
                                    ? 'Actualización del portal pendiente'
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
                            cerrarConfirmacion();
                            previsualizar({ id: entrada?.id, tipo, datos, orden: Number(orden) });
                          }}
                        >
                          Vista previa
                        </button>
                        {puedePublicar && (
                          <button type="submit" ref={botonPublicar} disabled={ocupado}>
                            {archivado
                              ? 'Volver a publicar aviso'
                              : publicado
                                ? 'Publicar cambios'
                                : esAviso
                                  ? 'Publicar aviso'
                                  : 'Publicar entrada'}
                          </button>
                        )}
                      </div>
                    </div>
                    {confirmando && puedePublicar && (
                      <section
                        className="cms-editor-confirmacion"
                        aria-labelledby="cms-confirmar-contenido"
                      >
                        <h3 id="cms-confirmar-contenido" tabIndex={-1} ref={confirmacion}>
                          Confirmar publicación
                        </h3>
                        <p>
                          {esAviso
                            ? 'El aviso aparecerá al abrir el portal hasta que un administrador lo archive o lo elimine.'
                            : publicado
                              ? 'El portal se actualizará con estos cambios.'
                              : 'Esta entrada será visible en el portal público.'}
                        </p>
                        <label className="cms-check">
                          <input
                            type="checkbox"
                            checked={confirmar}
                            disabled={ocupado}
                            onChange={(e) => confirmarRevision(e.target.checked)}
                          />
                          Revisé el texto, las imágenes y la información antes de publicar.
                        </label>
                        <div className="cms-acciones">
                          <button
                            type="button"
                            disabled={ocupado || !confirmar}
                            onClick={() => ejecutar(publicarContenido)}
                          >
                            Confirmar publicación
                          </button>
                          <button
                            type="button"
                            className="secundario"
                            disabled={ocupado}
                            onClick={() => {
                              cerrarConfirmacion();
                              botonPublicar.current?.focus();
                            }}
                          >
                            Volver a los datos
                          </button>
                        </div>
                      </section>
                    )}
                  </form>
                )}
                {previa && (
                  <section className="cms-previa">
                    <h3>Vista previa · sin publicar</h3>
                    <button type="button" className="secundario" onClick={() => cerrarPrevia()}>
                      Cerrar vista previa
                    </button>
                    <iframe
                      title="Vista previa del portal"
                      srcDoc={previa}
                      sandbox="allow-same-origin"
                    />
                  </section>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </PanelMarco>
  );
}
