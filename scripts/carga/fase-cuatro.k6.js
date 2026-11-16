/* global __ENV, __VU, __ITER */
import http from 'k6/http';
import { check, sleep } from 'k6';
import crypto from 'k6/crypto';
import { Trend } from 'k6/metrics';

const config = JSON.parse(open(__ENV.CARGA_CONFIG));
const lecturas = new Trend('lecturas_ms', true);
const escrituras = new Trend('escrituras_ms', true);
export const options = {
  scenarios: {
    jornada: { executor: 'per-vu-iterations', vus: 10, iterations: 10, maxDuration: '5m' },
  },
  thresholds: {
    lecturas_ms: ['p(95)<500'],
    escrituras_ms: ['p(95)<800'],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
};
function uuid() {
  const bytes = new Uint8Array(crypto.randomBytes(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export default function () {
  const usuario = config.usuarios[__VU - 1];
  const headers = {
    Authorization: `Bearer ${usuario.token}`,
    Origin: config.origen,
    'Content-Type': 'application/json',
  };
  for (const ruta of [
    '/productos',
    `/remisiones?desde=${config.fechaHistorica}&hasta=${config.fechaHistorica}`,
    '/operacion/inventario',
    '/reportes/salidas?agrupar=producto',
  ]) {
    const r = http.get(`${config.origen}/api/v1${ruta}`, {
      headers,
      tags: { tipo: 'lectura', name: ruta.split('?')[0] },
    });
    lecturas.add(r.timings.duration);
    check(r, { 'lectura autorizada': (r) => r.status === 200 });
  }
  const agregadoId = uuid(),
    dispositivoUuid = usuario.dispositivoUuid;
  const datos = [
    ['CREAR_REMISION', { fecha: config.fecha, destinoUuid: config.destinoUuid }],
    [
      'AGREGAR_RENGLON',
      {
        origen: 'MANUAL',
        productoUuid: config.productoUuid,
        precioUuid: config.precioUuid,
        fuentePrecio: 'Carga sintética',
        gramos: 500,
        renglonUuid: uuid(),
        partidaUuid: uuid(),
      },
    ],
    ['CERRAR_REMISION', { documentoUuid: uuid() }],
  ];
  let anterior;
  for (let versionBase = 0; versionBase < datos.length; versionBase++) {
    const [tipo, payload] = datos[versionBase];
    const comando = {
      tipo,
      payload,
      agregadoId,
      versionBase,
      operacionUuid: uuid(),
      autorUuid: usuario.id,
      dispositivoUuid,
      secuencia: __ITER * 3 + versionBase + 1,
      ocurridaEn: new Date().toISOString(),
      ...(anterior ? { dependeDe: anterior } : {}),
    };
    anterior = comando.operacionUuid;
    const r = http.post(
      `${config.origen}/api/v1/sync/push`,
      JSON.stringify({ operaciones: [comando] }),
      { headers, tags: { tipo: 'escritura', name: tipo } },
    );
    escrituras.add(r.timings.duration);
    check(r, {
      'escritura aplicada': (r) => r.status === 207 && r.json('resultados.0.estado') === 'APLICADA',
    });
  }
  sleep(0.05);
}
export function handleSummary(datos) {
  return { [__ENV.CARGA_SALIDA]: JSON.stringify(datos, null, 2) };
}
