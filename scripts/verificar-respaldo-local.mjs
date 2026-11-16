import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { conectarBase, crearRespaldoMysql, restaurarPruebaMysql } from './respaldo-mysql.mjs';
import { AlmacenCmsMysql } from '../packages/api/src/cms/almacen.js';
import { proyectarPortal } from '../packages/api/src/cms/contenido.js';
import { crearPublicador } from '../packages/api/src/cms/publicacion.js';
import { crearAutenticacion, hashClave } from '../packages/api/src/cms/autenticacion.js';
import { crearRutasCms } from '../packages/api/src/cms/rutas.js';
import { crearAplicacion } from '../packages/api/src/app.js';
import { abrirRespaldo, cifrarRespaldo, sha256 } from './lib/respaldo.mjs';
import { ejecutarClienteMysql } from './lib/mysql-cliente.mjs';
import { prepararEmision } from './lib/prueba-recuperacion.mjs';
import {
  exportarCorteOperativo,
  conciliarCorteOperativo,
} from '../packages/api/src/operacion/recuperacion.js';
import { abrirCorte, cifrarCorte } from './lib/corte-cifrado.mjs';

const raiz = resolve(import.meta.dirname, '..');
const base = process.env.DATABASE_NAME;
const destino = process.env.RESTORE_DATABASE_NAME;
if (
  process.env.TEST_MYSQL !== '1' ||
  !base?.endsWith('_test') ||
  !destino?.endsWith('_test') ||
  base === destino
)
  throw new Error('Esta comprobación solo admite dos bases de prueba distintas y TEST_MYSQL=1.');
const carpeta = await mkdtemp(join(tmpdir(), 'simce-respaldo-'));
const db = conectarBase(base);
const dbDestino = conectarBase(destino);
const clave = randomBytes(32);
const id = randomUUID();
const nombre = `${id}.webp`;
const medios = join(carpeta, 'origen-medios');
const mediosRestaurados = join(carpeta, 'restauracion-medios');
const imagen = await sharp({
  create: { width: 128, height: 96, channels: 3, background: '#84271f' },
})
  .webp()
  .toBuffer();
const reporte = { pasos: [] };
let servicio;
async function iniciar(almacen, portal, carpetaMedios) {
  const publicador = crearPublicador({
    almacen,
    carpetaPortal: portal,
    carpetaMedios,
    moduloSsr: join(raiz, 'packages/portal/dist-ssr/entry-server.js'),
  });
  await publicador.publicar();
  const auth = await crearAutenticacion({
    almacen,
    secreto: randomBytes(48).toString('hex'),
    origenes: ['http://127.0.0.1'],
  });
  const rutas = crearRutasCms({ almacen, auth, publicador, carpetaMedios });
  const servidor = crearAplicacion({
    cms: { auth, rutas, carpetaPortal: portal, carpetaPanel: join(raiz, 'packages/panel/dist') },
  }).listen(0, '127.0.0.1');
  await new Promise((ok, no) => {
    servidor.once('listening', ok);
    servidor.once('error', no);
  });
  return { servidor, url: `http://127.0.0.1:${servidor.address().port}` };
}
async function cerrar() {
  if (servicio) {
    await new Promise((ok) => servicio.servidor.close(ok));
    servicio = null;
  }
}
try {
  await db.migrate.latest();
  const almacen = new AlmacenCmsMysql(db);
  await almacen.iniciar();
  await mkdir(medios);
  await writeFile(join(medios, nombre), imagen);
  const hash = await hashClave(randomBytes(20).toString('hex'));
  await almacen.cambiar((s) => {
    const usuarioId = randomUUID();
    s.usuarios.push({
      id: usuarioId,
      correo: 'respaldo@example.test',
      hash,
      activo: true,
      debeCambiar: false,
      rol: 'responsable',
    });
    s.medios.push({
      id,
      ruta: `/medios/${nombre}`,
      alt: 'Imagen sintética de restauración',
      ancho: 128,
      alto: 96,
    });
    const datos = {
      nombre: 'Prueba local de restauración',
      foto: `/medios/${nombre}`,
      alt: 'Imagen sintética de restauración',
      areaId: s.entradas.find((e) => e.tipo === 'area').id,
    };
    s.entradas.push({
      id: randomUUID(),
      tipo: 'galeria',
      borrador: datos,
      publicado: structuredClone(datos),
      orden: 99,
      version: 1,
      historial: [],
    });
    s.sesiones.push({
      usuarioId,
      hash: 'sesion-sintetica',
      familia: randomUUID(),
      vence: Date.now() + 60000,
      revocado: false,
    });
    s.recuperaciones.push({
      usuarioId,
      hash: 'enlace-sintetico',
      vence: Date.now() + 60000,
      usado: false,
    });
    s.revisionPortal++;
  });
  const portalOrigen = join(carpeta, 'portal-origen');
  const portalDestino = join(carpeta, 'portal-restaurado');
  await cp(join(raiz, 'packages/portal/dist'), portalOrigen, { recursive: true });
  await cp(join(raiz, 'packages/portal/dist'), portalDestino, { recursive: true });
  servicio = await iniciar(almacen, portalOrigen, medios);
  const htmlOriginal = await (await fetch(servicio.url)).text();
  assert.ok(htmlOriginal.includes('Prueba local de restauración'));
  await cerrar();
  servicio = await iniciar(new AlmacenCmsMysql(db), portalOrigen, medios);
  assert.equal(await (await fetch(servicio.url)).text(), htmlOriginal);
  await cerrar();
  reporte.pasos.push('Contenido e imagen conservados al reiniciar la API con MySQL');
  const publico = proyectarPortal(await almacen.leer());
  const cp32 = await prepararEmision(almacen, db);
  await cp32.cerrar(almacen, db);
  const remisiones = await db('remisiones').select('remision_uuid', 'folio_final');
  const registros = (conexion) =>
    conexion('operacion_registros').select('*').orderBy(['tipo', 'uuid']);
  const archivosPdf = (conexion) =>
    conexion('operacion_pdf').select('uuid', 'archivo').orderBy('uuid');
  const nucleo = await registros(db);
  const documentos = await archivosPdf(db);
  const auditoriaOriginal = (await almacen.leer()).auditoria;
  const archivo = join(carpeta, 'copia.simcebk');
  const manifiesto = await crearRespaldoMysql({ db, base, carpetaMedios: medios, archivo, clave });
  const copiaAntigua = join(carpeta, 'copia-antes-de-la-migracion.simcebk');
  await db.migrate.down({ name: '202611140001_auditoria_independiente.js' });
  try {
    const sql = await ejecutarClienteMysql('mysqldump', base);
    assert.equal(await db.schema.hasTable('auditoria_eventos'), false);
    const paquete = abrirRespaldo(await readFile(archivo), clave);
    await writeFile(copiaAntigua, cifrarRespaldo({ ...paquete, sql }, clave), { mode: 0o600 });
  } finally {
    await db.migrate.latest();
  }
  const posterior = await cp32.cerrar(almacen, db);
  const corte = abrirCorte(
    cifrarCorte(await exportarCorteOperativo(almacen, cp32.catalogo), clave),
    clave,
  );
  assert.ok(!(await readFile(archivo)).includes(Buffer.from('respaldo@example.test')));
  await restaurarPruebaMysql({
    db: dbDestino,
    base: destino,
    carpetaMedios: mediosRestaurados,
    archivo: copiaAntigua,
    clave,
  });
  const recuperado = await new AlmacenCmsMysql(dbDestino).leer();
  assert.deepEqual(recuperado.auditoria.slice(0, auditoriaOriginal.length), auditoriaOriginal);
  assert.deepEqual(proyectarPortal(recuperado), publico);
  assert.deepEqual(
    await dbDestino('remisiones').select('remision_uuid', 'folio_final'),
    remisiones,
  );
  assert.deepEqual(await registros(dbDestino), nucleo);
  assert.deepEqual(await archivosPdf(dbDestino), documentos);
  assert.equal(sha256(await readFile(join(mediosRestaurados, nombre))), sha256(imagen));
  assert.ok(recuperado.sesiones.every((s) => s.revocado));
  assert.ok(recuperado.recuperaciones.every((s) => s.usado));
  const destinoCms = new AlmacenCmsMysql(dbDestino);
  assert.equal(recuperado.restauracionOperativa.estado, 'PENDIENTE');
  await assert.rejects(cp32.cerrar(destinoCms, dbDestino), { codigo: 'RECONCILIACION_REQUERIDA' });
  const opciones = {
    confirmarCorteCompleto: true,
    motivo: 'Emisiones originales verificadas en prueba CP-32 MySQL',
  };
  await assert.rejects(
    conciliarCorteOperativo(destinoCms, { ...corte, origen: randomUUID() }, opciones),
    { codigo: 'RECUPERACION_INVALIDA' },
  );
  assert.deepEqual(await registros(dbDestino), nucleo);
  await conciliarCorteOperativo(destinoCms, corte, opciones);
  assert.deepEqual(await registros(dbDestino), await registros(db));
  assert.deepEqual(await archivosPdf(dbDestino), await archivosPdf(db));
  const repetida = await cp32
    .servicio(destinoCms, dbDestino)
    .procesar(posterior.comandos.at(-1), cp32.usuario);
  assert.equal(repetida.repetida, true);
  assert.equal(
    repetida.cambios.find((c) => c.tipo === 'remisiones').registro.folioFinal,
    posterior.remision.folioFinal,
  );
  assert.equal((await conciliarCorteOperativo(destinoCms, corte, opciones)).repetida, true);
  const siguiente = await cp32.cerrar(destinoCms, dbDestino);
  assert.equal(
    Number(siguiente.remision.folioFinal.split('-').at(-1)),
    Number(posterior.remision.folioFinal.split('-').at(-1)) + 1,
  );
  reporte.pasos.push(
    'CP-32 MySQL: cierre bloqueado tras recuperar copia antigua, conciliación cifrada de emisiones posteriores, PDF y recibos originales conservados y siguiente folio sin reutilización',
  );
  reporte.pasos.push(
    'Volcado consistente de toda la base y manifiesto de imágenes',
    'Respaldo cifrado con AES-256-GCM',
    'Restauración en otra base y carpeta vacías',
    'Migración de una copia anterior con conservación de toda su bitácora',
    'Folios, contenido e imágenes conciliados; sesiones y enlaces anteriores invalidados',
  );
  servicio = await iniciar(new AlmacenCmsMysql(dbDestino), portalDestino, mediosRestaurados);
  assert.equal(await (await fetch(servicio.url)).text(), htmlOriginal);
  const respuestaImagen = await fetch(`${servicio.url}/medios/${nombre}`);
  assert.equal(respuestaImagen.status, 200);
  assert.equal(sha256(Buffer.from(await respuestaImagen.arrayBuffer())), sha256(imagen));
  reporte.pasos.push('HTML regenerado y medio servido después de restaurar');
  const evidencias = join(raiz, 'artifacts/fase-1');
  await mkdir(evidencias, { recursive: true });
  await writeFile(
    join(evidencias, 'respaldo-local.json'),
    JSON.stringify(
      {
        ...reporte,
        medios: manifiesto.medios,
        sha256: manifiesto.sha256,
        fecha: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify(reporte));
} finally {
  await cerrar();
  await db.destroy();
  await dbDestino.destroy();
  if (
    dirname(carpeta) === resolve(tmpdir()) &&
    carpeta.startsWith(join(resolve(tmpdir()), 'simce-respaldo-'))
  )
    await rm(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
