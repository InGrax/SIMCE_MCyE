import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  hoyOperativo,
  motivoPrecioPrueba,
  perfilOperativoInicial,
  prepararEscaneoContinuo,
} from '@simce/dominio';
import { crearAlmacenCatalogo } from '../../packages/api/src/catalogo/almacen.js';
import { etiqueta, muestras } from './muestras.js';

// Una sola transacción del almacén de archivo. Nunca reemplazar tarifas o PLU del operador.
export async function prepararCatalogoPrueba(estado) {
  const repo = crearAlmacenCatalogo({ cambiar: (fn) => fn(estado) });
  const catalogo = (estado.catalogoOperativo ??= await repo.leerEn(estado));
  const guardar = (tipo, fila, anterior) =>
    repo.guardar({ id: 'sistema' }, () => ({
      tipo,
      fila,
      anterior,
      accion: 'CONFIGURAR_SIMULADOR_EAN13',
    }));
  const clasificar = async (tipo, nombre) => {
    const anterior = catalogo[tipo].find((f) => f.nombre === nombre);
    if (anterior) {
      assert.ok(anterior.activo, 'Clasificación inactiva: ' + nombre);
      return anterior.uuid;
    }
    const fila = await guardar(tipo, { uuid: randomUUID(), nombre, activo: true, version: 1 });
    return fila.uuid;
  };
  await clasificar('destinos', 'Destino de prueba');
  // Deja libre la fecha de hoy para probar un cambio de precio desde el panel.
  const fecha = hoyOperativo(new Date(Date.now() - 86_400_000));
  for (const muestra of muestras) {
    const { plu, nombre, especie, presentacion, precioKg } = muestra;
    const anterior = catalogo.productos.find((p) => p.plu === plu || p.nombre === nombre);
    if (anterior) {
      assert.ok(
        anterior.activo && anterior.plu === plu && anterior.nombre === nombre,
        'Conflicto de PLU ' + plu,
      );
      const precios = catalogo.precios.filter((p) => p.producto_uuid === anterior.uuid);
      if (precios.length) {
        assert.ok(
          precios.length === 1 &&
            precios[0].motivo === motivoPrecioPrueba &&
            precios[0].precio_kg_centavos === precioKg &&
            anterior.precio_bascula_uuid === precios[0].uuid,
          'El producto ya tiene otro precio o programación: ' + plu,
        );
        continue;
      }
      assert.ok(
        anterior.version === 1 &&
          anterior.presentacion === 'Estándar' &&
          !anterior.precio_bascula_uuid,
        'El producto ya fue editado: ' + plu,
      );
    }
    assert.ok(
      !catalogo.productos.some((p) => p.plu_retirados?.split(',').includes(plu)),
      'PLU retirado: ' + plu,
    );
    const producto = {
      ...anterior,
      uuid: anterior?.uuid ?? randomUUID(),
      nombre,
      plu,
      presentacion,
      linea_uuid:
        anterior?.linea_uuid ??
        (await clasificar('lineas', nombre === 'Nuggets de conejo' ? 'Nuggets' : nombre)),
      especie_uuid: await clasificar('especies', especie),
      activo: true,
      version: (anterior?.version ?? 0) + 1,
    };
    const precio = await guardar('precios', {
      uuid: randomUUID(),
      producto_uuid: producto.uuid,
      precio_kg_centavos: precioKg,
      vigente_desde: fecha,
      motivo: motivoPrecioPrueba,
      revision_documentos: false,
    });
    // La programación corresponde a la página de ensayo, no a una báscula física.
    await guardar('productos', { ...producto, precio_bascula_uuid: precio.uuid }, anterior);
  }
  for (const muestra of muestras) {
    const datos = prepararEscaneoContinuo(
      etiqueta(muestra).codigo,
      catalogo,
      perfilOperativoInicial,
    );
    const p = catalogo.productos.find((p) => p.uuid === datos.productoUuid);
    assert.equal(p.nombre, muestra.nombre);
    assert.equal(p.presentacion, muestra.presentacion);
    assert.equal(catalogo.especies.find((e) => e.uuid === p.especie_uuid).nombre, muestra.especie);
  }
}

// Solo para la instancia desechable que arranca panel-prueba.mjs.
export async function abrirExistencias(operacion, usuario) {
  const { catalogo } = await operacion.datos();
  const dispositivoUuid = randomUUID();
  for (const [indice, producto] of catalogo.productos.entries()) {
    const resultado = await operacion.procesar(
      {
        tipo: 'ABRIR_EXISTENCIA',
        agregadoId: randomUUID(),
        operacionUuid: randomUUID(),
        dispositivoUuid,
        autorUuid: usuario.id,
        secuencia: indice + 1,
        versionBase: 0,
        ocurridaEn: new Date().toISOString(),
        payload: {
          productoUuid: producto.uuid,
          fecha: hoyOperativo(),
          gramos: 2500,
          motivo: 'Existencia ficticia para prueba de escaneo',
        },
      },
      usuario,
    );
    assert.equal(resultado.estado, 'APLICADA', resultado.mensaje);
  }
}
