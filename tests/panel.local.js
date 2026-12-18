import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test as base } from '@playwright/test';
import { crearAplicacion } from '../packages/api/src/app.js';
import { AlmacenCmsArchivo } from '../packages/api/src/cms/almacen.js';
import { crearAutenticacion, hashClave } from '../packages/api/src/cms/autenticacion.js';
import { crearRutasCms } from '../packages/api/src/cms/rutas.js';
import { crearAlmacenCatalogo } from '../packages/api/src/catalogo/almacen.js';
import { crearAlmacenOperacion } from '../packages/api/src/operacion/almacen.js';
import { crearServicioOperacion } from '../packages/api/src/operacion/servicio.js';
import { registrarSolicitudSocial } from '../packages/api/src/servicioSocial/solicitudes.js';
import { registrarConsulta, responderConsulta } from '../packages/api/src/talleres/consultas.js';

async function prepararDatos(estado, clave) {
  const hash = await hashClave(clave);
  for (const rol of ['admin', 'responsable', 'editor', 'operador']) {
    estado.usuarios.push({
      rol,
      id: randomUUID(),
      correo: rol + '@example.test',
      activo: true,
      debeCambiar: false,
      hash,
    });
  }
  estado.avisoTalleres = estado.avisoInteres = { version: 'prueba' };
  const talleres = ['Elaboración de embutidos', 'Buenas prácticas de higiene'].map(
    (nombre, orden) => ({
      tipo: 'taller',
      id: randomUUID(),
      version: 1,
      orden,
      historial: [],
      borrador: { nombre },
      publicado: { nombre },
    }),
  );
  talleres[1].inscripcion = { estado: 'programado', activa: false, cupo: 25 };
  estado.entradas.push(...talleres);
  const registro = (nombre) => ({ uuid: randomUUID(), nombre, version: 1, activo: true });
  const linea = registro('Hamburguesas');
  const especie = registro('Conejo');
  const producto = {
    ...registro('Hamburguesa de prueba'),
    plu: '010101',
    linea_uuid: linea.uuid,
    especie_uuid: especie.uuid,
    presentacion: 'Estándar',
  };
  estado.catalogoOperativo = {
    lineas: [linea],
    especies: [especie],
    destinos: [registro('Destino de prueba')],
    productos: [producto],
    precios: [
      {
        uuid: randomUUID(),
        producto_uuid: producto.uuid,
        precio_kg_centavos: 18500,
        vigente_desde: '2025-01-01',
        revision_documentos: false,
      },
    ],
  };
  const datos = { aceptoAviso: true, versionAviso: 'prueba' };
  const programa = estado.entradas.find((e) => e.tipo === 'programa');
  registrarSolicitudSocial(estado, programa.id, {
    ...datos,
    nombre: 'Valeria Gómez',
    correo: 'valeria@example.test',
  });
  const nombres = [
    'Jorge Martínez',
    'Carla Ruiz',
    'Luis Hernández',
    'Daniela Flores',
    'Mateo Ramos',
    'Ana López',
  ];
  for (const [i, nombre] of nombres.entries()) {
    registrarConsulta(
      estado,
      talleres[(i + 1) % 2].id,
      {
        ...datos,
        nombre,
        correo: nombre.split(' ')[0].toLowerCase() + '@example.test',
        mensaje:
          '¿El taller incluye los materiales para la práctica o debo llevarlos el día del curso?',
      },
      new Date(Date.UTC(2026, 10, 12 + i, 16, 15)),
    );
    if (i === 1 || i === 3) {
      responderConsulta(
        estado,
        estado.consultasTalleres.at(-1).id,
        { decision: 'aceptar', version: 1, texto: 'El taller incluye todos los materiales.' },
        estado.usuarios[0],
      );
    }
  }
}

export const test = base.extend({
  panel: async ({ page }, usar) => {
    const carpeta = await mkdtemp(join(tmpdir(), 'simce-panel-ux-'));
    let servidor;
    try {
      const clave = randomBytes(20).toString('hex');
      const almacen = new AlmacenCmsArchivo(join(carpeta, 'estado.json'));
      await almacen.cambiar((estado) => prepararDatos(estado, clave));
      const origenes = [];
      const auth = await crearAutenticacion({
        almacen,
        secreto: randomBytes(48).toString('hex'),
        origenes,
      });
      const catalogo = crearAlmacenCatalogo(almacen);
      const operacion = crearServicioOperacion(crearAlmacenOperacion(almacen, catalogo));
      const rutas = crearRutasCms({ almacen, auth, catalogo, operacion });
      const app = crearAplicacion({
        cms: {
          auth,
          rutas,
          carpetaPanel: resolve('packages/panel/dist'),
          carpetaPortal: resolve('packages/portal/dist'),
        },
      });
      servidor = app.listen(0, '127.0.0.1');
      await once(servidor, 'listening');
      const origen = 'http://127.0.0.1:' + servidor.address().port;
      origenes.push(origen);
      await page.goto(origen + '/panel/');
      await usar(async (rol = 'admin') => {
        await page.getByLabel('Correo', { exact: true }).fill(rol + '@example.test');
        await page.getByLabel('Contraseña', { exact: true }).fill(clave);
        await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
        await page.locator('#contenido-panel').waitFor();
      });
    } finally {
      if (servidor?.listening) {
        await new Promise((ok) => {
          servidor.close(ok);
          servidor.closeAllConnections();
        });
      }
      await rm(carpeta, { recursive: true, force: true });
    }
  },
});
