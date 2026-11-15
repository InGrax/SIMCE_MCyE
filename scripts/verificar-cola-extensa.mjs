import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import request from 'supertest';
import { crearAplicacion } from '../packages/api/src/app.js';
import { AlmacenCmsArchivo } from '../packages/api/src/cms/almacen.js';
import { crearAutenticacion, hashClave } from '../packages/api/src/cms/autenticacion.js';
import { crearRutasCms } from '../packages/api/src/cms/rutas.js';
import { prepararEmision } from './lib/prueba-recuperacion.mjs';
import { crearBaseDatosLocal } from '../packages/panel/src/local/baseDatos.js';
import { crearOperacionLocal } from '../packages/panel/src/local/operacion.js';
import { sincronizarOperacionLocal } from '../packages/panel/src/servicios/operacion.js';

const temporal = await mkdtemp(join(tmpdir(), 'simce-cola-extensa-'));
const base = crearBaseDatosLocal(`simce-cola-${randomUUID()}`);
const almacen = new AlmacenCmsArchivo(join(temporal, 'estado.json'));
const prueba = await prepararEmision(almacen);
const clave = randomBytes(20).toString('hex');
await almacen.cambiar(async (s) =>
  Object.assign(
    s.usuarios.find((u) => u.id === prueba.usuario.id),
    { correo: 'cola@example.test', hash: await hashClave(clave) },
  ),
);
const operacion = prueba.servicio(almacen);
const origen = 'http://localhost:3000';
const auth = await crearAutenticacion({
  almacen,
  secreto: randomBytes(32).toString('hex'),
  origenes: [origen],
});
const app = crearAplicacion({
  cms: {
    auth,
    rutas: crearRutasCms({ almacen, auth, operacion, catalogo: prueba.catalogo }),
    carpetaPanel: temporal,
    carpetaPortal: temporal,
  },
});
const login = await request(app)
  .post('/api/v1/auth/login')
  .set('Origin', origen)
  .send({ correo: 'cola@example.test', clave })
  .expect(200);
const usuario = login.body.usuario;
const local = crearOperacionLocal(base);
const modelo = prueba.comandos();
const comandos = [modelo[0]];
for (let i = 0; i < 501; i++)
  comandos.push({
    ...modelo[1],
    payload: { ...modelo[1].payload, renglonUuid: randomUUID(), partidaUuid: randomUUID() },
    operacionUuid: randomUUID(),
    versionBase: i + 1,
    secuencia: i + 2,
    dependeDe: comandos.at(-1).operacionUuid,
  });
comandos.push({
  ...modelo[2],
  versionBase: 502,
  secuencia: 503,
  dependeDe: comandos.at(-1).operacionUuid,
});
let perderRespuesta = true,
  reenvios = 0;
async function api(ruta, opciones) {
  const req = request(app)[opciones ? 'post' : 'get'](`/api/v1${ruta}`);
  req.set('Origin', origen).auth(login.body.token, { type: 'bearer' });
  const respuesta = await (opciones ? req.send(opciones.datos).expect(207) : req.expect(200));
  if (opciones) {
    assert.ok(opciones.datos.operaciones.length <= 30);
    assert.ok(respuesta.body.resultados.every((r) => r.estado === 'APLICADA'));
    reenvios += respuesta.body.resultados.filter((r) => r.repetida).length;
    if (perderRespuesta) {
      perderRespuesta = false;
      throw new Error('Respuesta perdida después de aplicar');
    }
  }
  return respuesta.body;
}
try {
  // Cola real persistida en IndexedDB; transporte y API reales, con pérdida de una respuesta.
  await base.colaOperativa.bulkAdd(
    comandos.map((comando) => ({
      usuarioId: usuario.id,
      operacionUuid: comando.operacionUuid,
      comando,
      estado: 'PENDIENTE',
    })),
  );
  const cierreAntes = await operacion.procesar(comandos.at(-1), usuario);
  assert.equal(cierreAntes.estado, 'ESPERA');
  await assert.rejects(sincronizarOperacionLocal(local, usuario, api), /Respuesta perdida/);
  assert.equal((await local.pendientes(usuario)).length, 503);
  base.close();
  await base.open();
  await sincronizarOperacionLocal(local, usuario, api);
  assert.equal((await local.pendientes(usuario)).length, 0);
  const estado = await almacen.leer();
  const remision = estado.operacion.registros.remisiones.find(
    (r) => r.uuid === modelo[0].agregadoId,
  );
  assert.equal(remision.renglones.length, 501);
  assert.equal(
    estado.operacion.registros.movimientos.filter((m) => m.remisionUuid === remision.uuid).length,
    501,
  );
  assert.equal(Object.keys(estado.operacion.recibos).length, 503);
  assert.equal(
    estado.auditoria.filter((e) => e.operacionUuid === comandos.at(-1).operacionUuid).length,
    1,
  );
  assert.equal(estado.operacion.series['REM-2026'], 1);
  assert.equal(reenvios, 30);
  assert.equal((await local.modelo(usuario)).vista.remisiones[0].folioFinal, remision.folioFinal);
  const reporte = {
    caso: 'CP-25',
    fecha: new Date().toISOString(),
    operaciones: 503,
    renglones: 501,
    repetidasTrasPerderRespuesta: reenvios,
    cierreEsperóDependencias: true,
    aprobado: true,
  };
  await mkdir(resolve('artifacts/fase-4'), { recursive: true });
  await writeFile(resolve('artifacts/fase-4/cola-extensa.json'), JSON.stringify(reporte, null, 2));
  console.log(JSON.stringify(reporte));
} finally {
  await base.delete();
  if (
    dirname(temporal) === resolve(tmpdir()) &&
    temporal.startsWith(join(resolve(tmpdir()), 'simce-cola-extensa-'))
  )
    await rm(temporal, { recursive: true, force: true });
}
