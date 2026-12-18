let token;
let alRenovar;
let renovacion;
let cuenta;
let generacion = 0;
export function vigilarSesion() {
  const inicio = generacion;
  return () => {
    if (inicio !== generacion) throw new Error('La sesión cambió. Se canceló la operación.');
  };
}
async function conectar(url, opciones) {
  try {
    return await fetch(url, opciones);
  } catch {
    const error = new Error(
      'No pudimos conectar con el sitio. Inténtalo de nuevo en unos momentos.',
    );
    error.codigo = 'SIN_CONEXION';
    throw error;
  }
}
export function establecerSesion(valor, notificar, usuarioId) {
  if (cuenta !== usuarioId || (!valor && !usuarioId)) {
    generacion++;
    renovacion = undefined;
  }
  cuenta = usuarioId;
  token = valor;
  alRenovar = notificar ?? alRenovar;
}
export function cabecerasSesion() {
  return token ? { Authorization: `Bearer ${token}` } : {};
}
function invalidarSesion() {
  establecerSesion(null);
  alRenovar?.(null);
}
async function solicitarRefresco(comprobar) {
  comprobar();
  const respuesta = await conectar('/api/v1/auth/refrescar', {
    method: 'POST',
    credentials: 'same-origin',
  });
  comprobar();
  if (!respuesta.ok) {
    invalidarSesion();
    throw new Error('La sesión terminó. Vuelve a iniciar sesión.');
  }
  const sesion = await respuesta.json();
  comprobar();
  if (cuenta && cuenta !== sesion.usuario?.id) {
    invalidarSesion();
    throw new Error('La sesión cambió de cuenta. Vuelve a iniciar sesión.');
  }
  establecerSesion(sesion.token, undefined, sesion.usuario?.id);
  alRenovar?.(sesion);
  return sesion;
}
export function renovarSesion() {
  if (!renovacion) {
    const comprobar = vigilarSesion();
    const renovar = () => solicitarRefresco(comprobar);
    const solicitud =
      typeof window !== 'undefined' && navigator.locks
        ? navigator.locks.request('simce-refresco', renovar)
        : renovar();
    const pendiente = solicitud.finally(() => {
      if (renovacion === pendiente) renovacion = undefined;
    });
    renovacion = pendiente;
  }
  return renovacion;
}
export async function consultarApi(
  ruta,
  { metodo = 'GET', datos, cuerpo, cabeceras = {}, reintentar = true } = {},
) {
  const tokenEnviado = token;
  const comprobar = vigilarSesion();
  const respuesta = await conectar(`/api/v1${ruta}`, {
    method: metodo,
    credentials: 'same-origin',
    headers: {
      ...cabecerasSesion(),
      ...(datos ? { 'Content-Type': 'application/json' } : {}),
      ...cabeceras,
    },
    body: datos ? JSON.stringify(datos) : cuerpo,
  });
  comprobar();
  if (respuesta.status === 401 && ruta !== '/auth/login') {
    if (tokenEnviado && reintentar) {
      if (token === tokenEnviado) await renovarSesion();
      comprobar();
      if (token) return consultarApi(ruta, { metodo, datos, cuerpo, cabeceras, reintentar: false });
    }
    if (token === tokenEnviado) invalidarSesion();
  }
  if (!respuesta.ok) {
    let mensaje;
    let codigo;
    try {
      const rechazo = await respuesta.json();
      mensaje = rechazo.mensaje;
      codigo = rechazo.error;
    } catch {
      mensaje = 'No fue posible completar la solicitud.';
    }
    const error = new Error(mensaje);
    error.codigo = codigo;
    throw error;
  }
  if (respuesta.status === 204) return null;
  const tipo = respuesta.headers.get('content-type') ?? '';
  const resultado = await (/application\/pdf|text\/csv|image\/webp/.test(tipo)
    ? respuesta.blob()
    : tipo.includes('text/html')
      ? respuesta.text()
      : respuesta.json());
  comprobar();
  return resultado;
}
