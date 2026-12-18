import { useState } from 'react';
import { precioVigenteBascula } from '@simce/dominio';
import { consultarApi } from '../../servicios/sesion.js';
import { FichaProducto } from '../CatalogoOperativo.jsx';
import { ComprobarEtiqueta } from './CatalogoDescargado.jsx';
import { Campo, descargarBlob, FormularioOperacion, mxn } from './controles.jsx';
import listaInicial from './plu-iniciales.csv?raw';

function estadoPrecio(producto, precio) {
  if (!producto.activo) return 'Inactivo';
  if (!precio) return 'Sin precio vigente';
  const estado =
    producto.precio_bascula_uuid !== precio.uuid
      ? 'Por confirmar'
      : precio.simulado
        ? 'Simulado'
        : 'Confirmado';
  return `${mxn(precio.precio_kg_centavos)}/kg · ${estado}`;
}

const propuestas = listaInicial
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((linea) => {
    const [plu, nombre] = linea.split(',');
    return { plu, nombre };
  });

export function Bascula({ vista, ocupado, editar, intentar, sincronizar, abrirCatalogo }) {
  const [busqueda, buscar] = useState('');
  const [seleccion, elegir] = useState('');
  const { catalogo, perfil } = vista;
  const disponibles = catalogo.productos.toSorted((a, b) => a.plu.localeCompare(b.plu));
  const faltantes = propuestas.filter(
    (s) =>
      s.plu.length === perfil.longitudPlu &&
      !disponibles.some(
        (p) => p.nombre.localeCompare(s.nombre, 'es', { sensitivity: 'base' }) === 0,
      ),
  );
  const sugerencia = faltantes.find((s) => s.plu === seleccion);
  const producto = disponibles.find((p) => p.uuid === seleccion);
  const precio = producto && precioVigenteBascula(catalogo.precios, producto.uuid);
  const filtrar = (p) =>
    [p.plu, p.nombre].some((v) =>
      v.toLocaleLowerCase('es').includes(busqueda.trim().toLocaleLowerCase('es')),
    );
  const registradosVisibles = disponibles.filter(filtrar);
  const claveUsada = (plu) =>
    disponibles.some((p) => p.plu === plu || p.plu_retirados?.split(',').includes(plu));
  async function guardar(ruta, metodo, datos) {
    await consultarApi(ruta, { metodo, datos });
    await sincronizar();
    elegir('');
  }
  const actualizar = (datos) =>
    intentar(() =>
      guardar(`/productos/${producto.uuid}/bascula`, 'PATCH', {
        version: producto.version,
        ...datos,
      }),
    );
  return (
    <section className="bascula-panel" aria-labelledby="titulo-bascula">
      <h2 id="titulo-bascula">PLU y báscula</h2>
      <details className="cms-medios">
        <summary>Configurar la báscula física</summary>
        <ol>
          <li>
            En la programación de artículos de la báscula, registra cada producto con el PLU de esta
            lista y su precio en MXN por kilogramo. Conserva los ceros iniciales en la etiqueta.
          </li>
          <li>
            Configura la etiqueta EAN-13 por importe con prefijo {perfil.prefijo},{' '}
            {perfil.longitudPlu} dígitos de PLU, {perfil.longitudImporte} dígitos de importe en
            centavos y un dígito de control. El perfil de SIMCE usa una resolución de{' '}
            {perfil.resolucionGramos} g.
          </li>
          <li>
            Pesa una pieza e imprime una etiqueta. Comprueba el PLU con el lector de prueba de esta
            sección y compara el precio por kg y el importe impresos con la programación.
          </li>
          <li>
            Selecciona el producto y pulsa «Confirmar precio en báscula». Repite al cambiar el PLU o
            el precio. Escanea juntas las piezas de la programación confirmada. Para etiquetas de
            otro precio usa la revisión manual.
          </li>
        </ol>
      </details>
      <Campo
        titulo="Buscar producto o PLU"
        type="search"
        value={busqueda}
        onChange={(e) => buscar(e.target.value)}
      />
      <div className="operacion-acciones">
        {editar && disponibles.length > 0 && (
          <button
            className="secundario"
            onClick={() =>
              intentar(async () =>
                descargarBlob(
                  await consultarApi('/productos/exportar-bascula'),
                  'plu-registrados.csv',
                ),
              )
            }
          >
            Descargar lista registrada
          </button>
        )}
        <button className="secundario" onClick={abrirCatalogo}>
          Abrir catálogo
        </button>
      </div>
      {disponibles.length ? (
        <ul className="operacion-lista">
          {!registradosVisibles.length && <li>Sin coincidencias en el catálogo.</li>}
          {registradosVisibles.map((p) => {
            const actual = precioVigenteBascula(catalogo.precios, p.uuid);
            return (
              <li key={p.uuid}>
                <button
                  className="cms-bandeja-fila"
                  type="button"
                  aria-pressed={seleccion === p.uuid}
                  onClick={() => elegir(p.uuid)}
                >
                  <strong>
                    {p.plu} · {p.nombre}
                  </strong>
                  <span>{estadoPrecio(p, actual)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>Aún no hay productos registrados. Empieza con las claves propuestas.</p>
      )}
      {producto && (
        <section className="cms-form-gestion" key={producto.uuid}>
          <h3>
            {producto.nombre} · {producto.plu}
          </h3>
          {precio && <p>Precio vigente {mxn(precio.precio_kg_centavos)}/kg</p>}
          {editar && (
            <>
              {producto.activo && precio && producto.precio_bascula_uuid !== precio.uuid && (
                <button disabled={ocupado} onClick={() => actualizar({ precioUuid: precio.uuid })}>
                  Confirmar precio en báscula
                </button>
              )}
              <details className="cms-medios">
                <summary>Cambiar PLU</summary>
                <FormularioOperacion
                  ocupado={ocupado}
                  accion={({ plu }) => actualizar({ plu })}
                  boton="Guardar nuevo PLU"
                >
                  <Campo
                    titulo="Nuevo PLU"
                    nombre="plu"
                    inputMode="numeric"
                    pattern={`[0-9]{${perfil.longitudPlu}}`}
                    maxLength={perfil.longitudPlu}
                    required
                  />
                  <p>
                    El PLU anterior quedará reservado. Programa el nuevo en la báscula y confirma su
                    precio antes de escanear.
                  </p>
                </FormularioOperacion>
              </details>
            </>
          )}
        </section>
      )}
      {faltantes.length > 0 && (
        <details className="cms-medios" open={disponibles.length === 0 || undefined}>
          <summary>Claves propuestas para dar de alta</summary>
          <p>Registra cada producto con su especie y presentación antes de programarlo.</p>
          <button
            className="secundario"
            onClick={() =>
              descargarBlob(
                new Blob(['\uFEFF', listaInicial], { type: 'text/csv;charset=utf-8' }),
                'plu-iniciales.csv',
              )
            }
          >
            Descargar claves propuestas
          </button>
          <ul className="operacion-lista">
            {faltantes.filter(filtrar).map((s) => (
              <li key={s.plu}>
                <strong>
                  {s.plu} · {s.nombre}
                </strong>
                {claveUsada(s.plu) && (
                  <span>Clave ocupada. Escribe otra al registrar el producto.</span>
                )}
                {editar && (
                  <button className="secundario" onClick={() => elegir(s.plu)}>
                    Registrar {s.nombre}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {editar && sugerencia && (
            <FichaProducto
              key={sugerencia.plu}
              sugerencia={{ ...sugerencia, plu: claveUsada(sugerencia.plu) ? '' : sugerencia.plu }}
              clasificaciones={{ ...catalogo, perfil }}
              ocupado={ocupado}
              ejecutar={intentar}
              guardar={guardar}
            />
          )}
        </details>
      )}
      <ComprobarEtiqueta {...{ vista, ocupado, intentar }} />
    </section>
  );
}
