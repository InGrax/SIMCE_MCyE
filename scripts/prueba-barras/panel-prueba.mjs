import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer as crearHttp } from 'node:http';
import { createServer as crearHttps } from 'node:https';
import { isIPv4 } from 'node:net';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { crearAplicacion } from '../../packages/api/src/app.js';
import { crearAlmacenCatalogo } from '../../packages/api/src/catalogo/almacen.js';
import { AlmacenCmsArchivo } from '../../packages/api/src/cms/almacen.js';
import { crearAutenticacion, hashClave } from '../../packages/api/src/cms/autenticacion.js';
import { crearRutasCms } from '../../packages/api/src/cms/rutas.js';
import { crearAlmacenOperacion } from '../../packages/api/src/operacion/almacen.js';
import { crearServicioOperacion } from '../../packages/api/src/operacion/servicio.js';
import { abrirExistencias, prepararCatalogoPrueba } from './catalogo.mjs';
import { generarPagina, carpetaPrueba } from './generar.mjs';

export async function iniciarEnsayo(opciones, puerto = 3091) {
  const seguro = opciones.ip !== undefined;
  if (seguro && (!isIPv4(opciones.ip) || opciones.ip === '0.0.0.0')) {
    throw new Error('Usa --ip con la dirección IPv4 de una interfaz de la computadora.');
  }
  if (opciones['perfil-ios'] && !seguro) {
    throw new Error('Usa --ip junto con --perfil-ios para habilitar HTTPS.');
  }

  const host = opciones.ip ?? '127.0.0.1';

  const origenes = [];
  const carpetaLocal = opciones.datos ? resolve(opciones.datos) : join(carpetaPrueba, '.local');
  const carpetaPanel = resolve(import.meta.dirname, '../../packages/panel/dist');
  try {
    await access(join(carpetaPanel, 'index.html'));
  } catch {
    throw new Error('Primero compila el panel con npm run build --workspace @simce/panel.');
  }

  let tls;
  if (seguro) {
    try {
      tls = {
        cert: await readFile(join(carpetaLocal, 'panel-cert.pem')),
        key: await readFile(join(carpetaLocal, 'panel-key.pem')),
      };
    } catch {
      throw new Error(`Genera panel-cert.pem y panel-key.pem en ${carpetaLocal} según la guía.`);
    }
  }

  const rutaPerfil = '/simce-prueba.mobileconfig';
  const perfilIos = opciones['perfil-ios']
    ? await readFile(join(carpetaLocal, rutaPerfil.slice(1)))
    : null;

  const pagina = await generarPagina();
  await mkdir(carpetaLocal, { recursive: true });
  const carpeta = await mkdtemp(join(carpetaLocal, 'ensayo-'));
  const entrada = {
    correo: 'responsable@example.test',
    clave: randomBytes(18).toString('base64url'),
  };
  const usuario = {
    id: randomUUID(),
    correo: entrada.correo,
    rol: 'responsable',
    activo: true,
    debeCambiar: false,
    hash: await hashClave(entrada.clave),
  };
  const almacen = new AlmacenCmsArchivo(join(carpeta, 'estado.json'));
  await almacen.cambiar(async (estado) => {
    estado.usuarios.push(usuario);
    await prepararCatalogoPrueba(estado);
  });

  const catalogo = crearAlmacenCatalogo(almacen);

  const autenticacion = await crearAutenticacion({
    almacen,
    secreto: randomBytes(48).toString('hex'),
    origenes,
    segura: seguro,
  });
  const operacion = crearServicioOperacion(crearAlmacenOperacion(almacen, catalogo));
  await abrirExistencias(operacion, usuario);
  const rutas = crearRutasCms({ almacen, auth: autenticacion, catalogo, operacion });
  // Sirve el panel compilado con la API en el mismo origen de la cámara.
  const app = crearAplicacion({
    cms: { auth: autenticacion, rutas, carpetaPortal: carpetaPanel, carpetaPanel },
  });
  const servidor = tls ? crearHttps(tls) : crearHttp();
  servidor.on('request', (req, res) => {
    if (req.method === 'GET' && ['/', '/index.html'].includes(req.url)) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(pagina);
      return;
    }
    if (perfilIos && req.url === '/panel/' && req.socket.remoteAddress !== host) {
      console.log(`Panel abierto desde otro dispositivo (${req.socket.remoteAddress}).`);
    }
    app(req, res);
  });
  const archivoAcceso = join(carpeta, 'acceso.json');
  await writeFile(archivoAcceso, JSON.stringify(entrada, null, 2), { mode: 0o600 });
  servidor.listen(puerto, host);
  await once(servidor, 'listening');
  const asignado = servidor.address().port;
  const origen = `${seguro ? 'https' : 'http'}://${host}:${asignado}`;
  origenes.push(origen);
  if (!seguro) origenes.push(`http://localhost:${asignado}`);
  if (perfilIos) {
    const descarga = crearHttp((req, res) => {
      if (req.method !== 'GET' || req.url !== rutaPerfil) {
        res.writeHead(404).end();
        return;
      }
      res
        .writeHead(200, {
          'Content-Type': 'application/x-apple-aspen-config',
          'Content-Length': perfilIos.length,
          'Cache-Control': 'no-store',
        })
        .end(perfilIos);
      if (req.socket.remoteAddress !== host) {
        console.log(`Perfil descargado desde otro dispositivo (${req.socket.remoteAddress}).`);
      }
    });
    descarga.listen(3092, host);
    await once(descarga, 'listening');
    console.log(`Perfil para iPhone: http://${host}:3092${rutaPerfil}`);
  }
  return { servidor, operacion, archivoAcceso, origen, entrada };
}

export async function main() {
  const { values: opciones } = parseArgs({
    options: {
      ip: { type: 'string' },
      datos: { type: 'string' },
      'perfil-ios': { type: 'boolean' },
    },
  });
  const { origen, archivoAcceso } = await iniciarEnsayo(opciones);
  console.log(`Imprimir etiquetas: ${origen}/`);
  console.log(`Panel de prueba: ${origen}/panel/`);
  console.log(`Archivo con el correo y la contraseña del ensayo: ${archivoAcceso}`);
}
if (import.meta.main) await main();
