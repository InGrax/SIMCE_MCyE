import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it, vi } from 'vitest';
import { perfilOperativoInicial } from '@simce/dominio';
import { crearBaseDatosLocal } from '../src/local/baseDatos.js';
import { crearOperacionLocal } from '../src/local/operacion.js';
import { crearRespaldoOperacion, leerRespaldoOperacion } from '../src/local/respaldoOperacion.js';

it('bloquea una vista local ya abierta al vencer las 72 horas y conserva sus pendientes', async () => {
  const base = crearBaseDatosLocal(crypto.randomUUID());
  const repo = crearOperacionLocal(base);
  const usuario = { id: crypto.randomUUID(), rol: 'operador' };
  const destino = { uuid: crypto.randomUUID(), activo: true };
  const crear = (cuenta) =>
    repo.registrar(cuenta, 'CREAR_REMISION', { fecha: '2026-11-07', destinoUuid: destino.uuid });
  const reloj = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
  try {
    await repo.aplicarPagina(usuario, 0, {
      cursor: 1,
      eventos: [],
      catalogo: { destinos: [destino] },
    });
    await repo.preparar(usuario);
    const local = await repo.accesoLocal();
    await crear(local);
    reloj.mockReturnValue(Date.now() + 72 * 3600_000);
    expect(await repo.accesoLocal()).toBeNull();
    await expect(crear(local)).rejects.toThrow(/acceso local/);
    await expect(repo.modelo(local)).rejects.toThrow(/acceso local/);
    await expect(repo.obtenerPdf(local, destino.uuid)).rejects.toThrow(/acceso local/);
    await expect(repo.exportarRespaldo(local)).rejects.toThrow(/acceso local/);
    expect(await repo.pendientes(usuario)).toHaveLength(1);
  } finally {
    reloj.mockRestore();
    await base.delete();
  }
});

it('evita exportar una cola que el importador no admite por su longitud', async () => {
  await expect(
    crearRespaldoOperacion(
      { id: crypto.randomUUID() },
      { cola: Array(5001).fill({}), documentos: [] },
    ),
  ).rejects.toThrow('5000');
});

it('migra IndexedDB, guarda operaciones y PDF en conjunto y aísla cuentas', async () => {
  const nombre = `simce-operacion-${crypto.randomUUID()}`;
  const anterior = new Dexie(nombre);
  anterior.version(1).stores({
    remisiones: 'remisionUuid, estado, fechaCreacion',
    operaciones: 'operacionUuid, estadoCola, agregadoId, fechaCreacion',
  });
  await anterior.operaciones.add({ operacionUuid: 'demo', estadoCola: 'PENDIENTE' });
  anterior.close();
  const fallida = crearBaseDatosLocal(nombre);
  fallida.version(2).upgrade(async (tx) => {
    await tx.table('operaciones').update('demo', { estadoCola: 'APLICADA' });
    throw new Error('Fallo de migración simulado');
  });
  await expect(fallida.open()).rejects.toThrow('Fallo de migración simulado');
  fallida.close();
  const recuperable = new Dexie(nombre);
  await recuperable.open();
  expect(recuperable.verno).toBe(1);
  expect(await recuperable.table('operaciones').get('demo')).toMatchObject({
    estadoCola: 'PENDIENTE',
  });
  recuperable.close();
  const base = crearBaseDatosLocal(nombre);
  try {
    const repositorio = crearOperacionLocal(base);
    const usuario = { id: crypto.randomUUID(), rol: 'operador', correo: 'prueba@example.test' };
    const otro = { ...usuario, id: crypto.randomUUID() };
    const destino = { uuid: crypto.randomUUID(), nombre: 'Destino', activo: true, version: 1 };
    const producto = {
      uuid: crypto.randomUUID(),
      nombre: 'Producto',
      activo: true,
      version: 1,
      plu: '010101',
    };
    const precio = {
      uuid: crypto.randomUUID(),
      producto_uuid: producto.uuid,
      precio_kg_centavos: 18500,
      vigente_desde: '2025-01-01',
    };
    await repositorio.aplicarPagina(usuario, 0, {
      cursor: 5,
      revisionCatalogo: 'catalogo-1',
      eventos: [],
      catalogo: { destinos: [destino], productos: [producto], precios: [precio] },
      perfil: perfilOperativoInicial,
    });
    await repositorio.preparar(usuario);
    expect(await repositorio.accesoLocal()).toMatchObject({ ...usuario, debeCambiar: false });
    const { agregadoId } = await repositorio.registrar(usuario, 'CREAR_REMISION', {
      fecha: '2026-11-07',
      destinoUuid: destino.uuid,
    });
    const documentoUuid = crypto.randomUUID();
    const cerrar = () =>
      repositorio.registrar(
        usuario,
        'CERRAR_REMISION',
        { documentoUuid },
        { agregadoId, versionBase: 2 },
      );
    await expect(
      repositorio.registrar(
        usuario,
        'CERRAR_REMISION',
        { documentoUuid },
        { agregadoId, versionBase: 1 },
      ),
    ).rejects.toMatchObject({ codigo: 'REMISION_VACIA' });
    expect(await repositorio.pendientes(usuario)).toHaveLength(1);
    expect(await repositorio.obtenerPdf(usuario, documentoUuid)).toBeUndefined();
    await repositorio.registrar(
      usuario,
      'AGREGAR_RENGLON',
      {
        origen: 'ESCANEO',
        codigo: '2010101086955',
        precioUuid: precio.uuid,
        fuentePrecio: 'Etiqueta',
        renglonUuid: crypto.randomUUID(),
        partidaUuid: crypto.randomUUID(),
      },
      { agregadoId, versionBase: 1 },
    );
    const antesDelCierre = await repositorio.modelo(usuario);
    const fallarPersistencia = () => {
      throw new DOMException('Espacio agotado simulado', 'QuotaExceededError');
    };
    base.colaOperativa.hook('creating', fallarPersistencia);
    await expect(cerrar()).rejects.toThrow('Espacio agotado simulado');
    base.colaOperativa.hook('creating').unsubscribe(fallarPersistencia);
    expect(await repositorio.modelo(usuario)).toEqual(antesDelCierre);
    expect(await repositorio.obtenerPdf(usuario, documentoUuid)).toBeUndefined();
    await cerrar();
    base.close();
    await base.open();
    const recargado = crearOperacionLocal(base);
    const { vista, cola } = await recargado.modelo(usuario);
    expect(vista.remisiones[0]).toMatchObject({
      estado: 'CERRADA',
      provisionalUuid: documentoUuid,
    });
    expect(cola[2].comando.dependeDe).toBe(cola[1].operacionUuid);
    expect(
      new TextDecoder().decode(
        (await recargado.obtenerPdf(usuario, documentoUuid)).bytes.slice(0, 4),
      ),
    ).toBe('%PDF');
    expect(await recargado.obtenerPdf(otro, documentoUuid)).toBeUndefined();
    expect(await recargado.pendientes(otro)).toHaveLength(0);
    const respaldo = await crearRespaldoOperacion(
      usuario,
      await recargado.exportarRespaldo(usuario),
    );
    await expect(leerRespaldoOperacion(respaldo, otro)).rejects.toThrow(/otra cuenta/);
    await expect(
      leerRespaldoOperacion(respaldo.replace('CREAR_REMISION', 'EDITAR_REMISION'), usuario),
    ).rejects.toThrow(/integridad/);
    const leido = await leerRespaldoOperacion(respaldo, usuario);
    expect(leido.documentos).toHaveLength(1);
    expect(await recargado.restaurarRespaldo(usuario, leido)).toEqual({
      recuperadas: 0,
      duplicadas: 3,
      conflictos: 0,
    });
    leido.cola[0].comando.payload.fecha = '2026-11-08';
    expect(await recargado.restaurarRespaldo(usuario, leido)).toEqual({
      recuperadas: 0,
      duplicadas: 2,
      conflictos: 1,
    });
    expect((await recargado.modelo(usuario)).vista.remisiones[0].fecha).toBe('2026-11-07');
    expect((await recargado.cursor(usuario.id)).incidenciasRespaldo).toHaveLength(1);
    expect(await base.operaciones.get('demo')).toMatchObject({ estadoCola: 'PENDIENTE' });
    await recargado.actualizarAcceso({ ...usuario, rol: 'editor' });
    expect(await recargado.accesoLocal()).toBeNull();
    expect(await recargado.pendientes(usuario)).toHaveLength(3);
  } finally {
    await base.delete();
  }
});
