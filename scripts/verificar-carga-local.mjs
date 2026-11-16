import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir, cpus, totalmem } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  aplicarComandoOperativo,
  aplicarCambiosOperativos,
  tablasOperativas,
} from '@simce/dominio';
import { AlmacenCmsMysql } from '../packages/api/src/cms/almacen.js';
import { auditar } from '../packages/api/src/cms/contenido.js';
import { crearAutenticacion, hashClave } from '../packages/api/src/cms/autenticacion.js';
import { crearAplicacion } from '../packages/api/src/app.js';
import { crearRutasCms } from '../packages/api/src/cms/rutas.js';
import { crearAlmacenOperacion } from '../packages/api/src/operacion/almacen.js';
import { emitirDocumentos } from '../packages/api/src/operacion/documentos.js';
import { conectarBase } from './respaldo-mysql.mjs';
import { prepararEmision } from './lib/prueba-recuperacion.mjs';

if (process.env.TEST_MYSQL !== '1' || !process.env.DATABASE_NAME?.endsWith('_test'))
  throw new Error('La carga exige una base MySQL de pruebas aislada.');
const raiz = resolve(import.meta.dirname, '..');
const k6 =
  process.env.K6_BIN ??
  (process.platform === 'win32'
    ? join(raiz, '.local/herramientas/k6/k6-v2.4.0-windows-amd64/k6.exe')
    : 'k6');
if (process.platform === 'win32') await access(k6);
const temporal = await mkdtemp(join(tmpdir(), 'simce-carga-'));
const evidencias = resolve(raiz, 'artifacts/fase-4');
await mkdir(evidencias, { recursive: true });
const db = conectarBase(process.env.DATABASE_NAME);
let servidor;
try {
  await db.migrate.latest();
  assert.equal(
    Number((await db('operacion_registros').count({ total: '*' }).first()).total),
    0,
    'Usa una base vacía para la carga.',
  );
  const almacen = new AlmacenCmsMysql(db);
  await almacen.iniciar();
  const prueba = await prepararEmision(almacen, db);
  const almacenOperacion = crearAlmacenOperacion(almacen, prueba.catalogo, db);
  const catalogo = await prueba.catalogo.leer();
  const registros = Object.fromEntries(tablasOperativas.map((tipo) => [tipo, []]));
  const plantilla = prueba.comandos();
  const momento = '2026-11-14T18:00:00.000Z';
  console.log('Preparando 60 remisiones históricas de 500 renglones con reglas y PDF reales.');
  for (let n = 0; n < 60; n++) {
    const fecha = new Date(Date.UTC(2021, 10 + n, 1)).toISOString().slice(0, 10);
    const agregadoId = randomUUID();
    const aplicar = (comando) =>
      aplicarComandoOperativo({ ...registros, catalogo }, comando, {
        usuario: prueba.usuario,
        momento,
      });
    aplicarCambiosOperativos(
      registros,
      aplicar({
        ...plantilla[0],
        agregadoId,
        operacionUuid: randomUUID(),
        payload: { ...plantilla[0].payload, fecha },
      }),
    );
    for (let i = 0; i < 500; i++)
      aplicarCambiosOperativos(
        registros,
        aplicar({
          ...plantilla[1],
          agregadoId,
          versionBase: i + 1,
          operacionUuid: randomUUID(),
          payload: {
            ...plantilla[1].payload,
            renglonUuid: randomUUID(),
            partidaUuid: randomUUID(),
          },
        }),
      );
    const cambios = aplicar({
      ...plantilla[2],
      agregadoId,
      versionBase: 501,
      operacionUuid: randomUUID(),
      payload: { documentoUuid: randomUUID() },
    });
    await almacenOperacion.cambiar(async (tx) => {
      await emitirDocumentos(tx, cambios, momento);
      await tx.guardarCambios(cambios, cambios);
      for (const [i, renglon] of cambios[0].registro.renglones.entries())
        auditar(tx.estado, prueba.usuario, 'IMPORTAR_RENGLON_SINTETICO', agregadoId, {
          entidad: 'remisiones',
          anterior: null,
          posterior: { version: i + 2, renglon },
          dispositivoUuid: plantilla[1].dispositivoUuid,
        });
      auditar(tx.estado, prueba.usuario, 'IMPORTAR_DATOS_SINTETICOS_CARGA', agregadoId, {
        entidad: 'remisiones',
        posterior: { renglones: 500 },
      });
    });
    aplicarCambiosOperativos(registros, cambios);
    if ((n + 1) % 10 === 0) console.log(`${(n + 1) * 500} renglones persistidos.`);
  }
  const contar = async () =>
    Number(
      (
        await db('operacion_registros')
          .where({ tipo: 'remisiones' })
          .sum({ total: db.raw("JSON_LENGTH(documento, '$.renglones')") })
          .first()
      ).total,
    );
  assert.equal(await contar(), 30000);
  const eventosIniciales = Number(
    (await db('auditoria_eventos').count({ total: '*' }).first()).total,
  );
  assert.ok(eventosIniciales >= 30000);
  const clave = randomBytes(24).toString('base64url'),
    hash = await hashClave(clave);
  const usuarios = Array.from({ length: 10 }, (_, n) => ({
    id: randomUUID(),
    correo: `carga-${n}@example.test`,
    rol: 'responsable',
    hash,
    activo: true,
    debeCambiar: false,
  }));
  await almacen.cambiar((s) => s.usuarios.push(...usuarios));
  const origenes = [];
  const auth = await crearAutenticacion({
    almacen,
    secreto: randomBytes(32).toString('hex'),
    origenes,
  });
  const operacion = prueba.servicio(almacen, db);
  servidor = crearAplicacion({
    cms: {
      auth,
      rutas: crearRutasCms({ almacen, auth, catalogo: prueba.catalogo, operacion }),
      carpetaPortal: temporal,
      carpetaPanel: temporal,
    },
  }).listen(0, '127.0.0.1');
  await new Promise((ok, no) => {
    servidor.once('listening', ok);
    servidor.once('error', no);
  });
  const origen = `http://127.0.0.1:${servidor.address().port}`;
  origenes.push(origen);
  const sesiones = [];
  for (const u of usuarios) {
    const r = await fetch(`${origen}/api/v1/auth/login`, {
      method: 'POST',
      headers: { Origin: origen, 'Content-Type': 'application/json' },
      body: JSON.stringify({ correo: u.correo, clave }),
    });
    assert.equal(r.status, 200);
    sesiones.push({ id: u.id, token: (await r.json()).token, dispositivoUuid: randomUUID() });
  }
  const inicio = performance.now();
  const respuesta = await fetch(`${origen}/api/v1/operacion/inventario`, {
    headers: { Authorization: `Bearer ${sesiones[0].token}` },
  });
  const inventario = await respuesta.json();
  const consultaMs = performance.now() - inicio;
  assert.equal(respuesta.status, 200);
  assert.equal(inventario.movimientos.length, 30000);
  assert.equal(
    inventario.existencias.find((p) => p.productoUuid === catalogo.productos[0].uuid).gramos,
    -30000000,
  );
  const config = join(temporal, 'config.json');
  await writeFile(
    config,
    JSON.stringify({
      origen,
      usuarios: sesiones,
      fecha: '2026-11-14',
      fechaHistorica: '2026-10-01',
      destinoUuid: catalogo.destinos[0].uuid,
      productoUuid: catalogo.productos[0].uuid,
      precioUuid: catalogo.precios[0].uuid,
    }),
    { mode: 0o600 },
  );
  const salida = join(evidencias, 'k6-resumen.json');
  console.log('Ejecutando k6: 10 cuentas simultáneas, 100 ciclos de lectura y cierre.');
  const codigo = await new Promise((ok, no) => {
    const hijo = spawn(
      k6,
      ['run', '--quiet', '--no-usage-report', join(raiz, 'scripts/carga/fase-cuatro.k6.js')],
      {
        windowsHide: true,
        stdio: 'inherit',
        env: { ...process.env, CARGA_CONFIG: config, CARGA_SALIDA: salida },
      },
    );
    hijo.once('error', no);
    hijo.once('exit', ok);
  });
  const resumen = JSON.parse(await readFile(salida, 'utf8'));
  const reporte = {
    fecha: new Date().toISOString(),
    almacenamiento: 'MySQL temporal aislado',
    node: process.version,
    cpu: cpus()[0].model,
    memoriaBytes: totalmem(),
    renglonesIniciales: 30000,
    eventosAuditoriaIniciales: eventosIniciales,
    usuariosConcurrentes: 10,
    ciclosPorUsuario: 10,
    consultaExistenciasMs: consultaMs,
    p95LecturasMs: resumen.metrics.lecturas_ms.values['p(95)'],
    p95EscriturasMs: resumen.metrics.escrituras_ms.values['p(95)'],
    renglonesFinales: await contar(),
    aprobado: false,
  };
  reporte.aprobado = codigo === 0 && reporte.renglonesFinales === 30100 && consultaMs < 500;
  await writeFile(join(evidencias, 'carga-local.json'), JSON.stringify(reporte, null, 2));
  console.log(JSON.stringify(reporte));
  assert.equal(codigo, 0, 'k6 no cumplió los umbrales; consulta la evidencia.');
  assert.equal(reporte.renglonesFinales, 30100);
  assert.ok(consultaMs < 500, 'La consulta inicial de existencias excedió 500 ms (CP-18).');
} finally {
  if (servidor) await new Promise((ok) => servidor.close(ok));
  await db.destroy();
  if (
    dirname(temporal) === resolve(tmpdir()) &&
    temporal.startsWith(join(resolve(tmpdir()), 'simce-carga-'))
  )
    await rm(temporal, { recursive: true, force: true });
}
