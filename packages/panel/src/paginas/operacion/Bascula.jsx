import { useId, useRef, useState } from 'react';
import { hoyOperativo, precioVigenteBascula } from '@simce/dominio';
import { consultarApi } from '../../servicios/sesion.js';
import { FichaProducto, FormularioPrecio } from '../CatalogoOperativo.jsx';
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

function FilaBascula({ titulo, detalle, abierta, alternar, error, children }) {
  const id = useId();
  return (
    <li className="bascula-fila">
      <button
        className="cms-bandeja-fila"
        type="button"
        aria-expanded={abierta}
        aria-controls={id}
        onClick={alternar}
      >
        <strong>{titulo}</strong>
        <span>{detalle}</span>
      </button>
      <div className="bascula-opciones" id={id} hidden={!abierta}>
        {abierta && children}
        {abierta && error && (
          <p className="cms-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}

function OpcionesProducto({ producto, precio, vista, ocupado, editar, intentar, guardar }) {
  const { catalogo, perfil } = vista;
  const especie = catalogo.especies.find((e) => e.uuid === producto.especie_uuid);
  const hoy = hoyOperativo();
  const historial = catalogo.precios.filter((p) => p.producto_uuid === producto.uuid);
  const programados = historial
    .filter((p) => p.vigente_desde > hoy)
    .sort((a, b) => a.vigente_desde.localeCompare(b.vigente_desde));
  const editorPrecio = useRef(null);
  const [aviso, mostrarAviso] = useState('');
  async function guardarPrecio(datos) {
    await guardar(`/productos/${producto.uuid}/precios`, 'POST', datos, { cerrar: false });
    if (editorPrecio.current) {
      editorPrecio.current.open = false;
      editorPrecio.current.querySelector('summary').focus();
    }
    mostrarAviso(datos.vigente_desde > hoy ? 'Precio programado.' : 'Precio guardado.');
  }
  const actualizar = (datos) =>
    intentar(() =>
      guardar(`/productos/${producto.uuid}/bascula`, 'PATCH', {
        version: producto.version,
        ...datos,
      }),
    );
  return (
    <>
      <p>{[especie?.nombre, producto.presentacion].filter(Boolean).join(' · ')}</p>
      {programados.map((p) => (
        <p key={p.uuid}>
          Desde el{' '}
          <time dateTime={p.vigente_desde}>{p.vigente_desde.split('-').reverse().join('/')}</time>
          {' · '}
          {mxn(p.precio_kg_centavos)}/kg
        </p>
      ))}
      {aviso && <p role="status">{aviso}</p>}
      {editar && producto.activo && precio && producto.precio_bascula_uuid !== precio.uuid && (
        <>
          <p>Verifica que la báscula tenga el precio vigente antes de confirmar.</p>
          <button
            type="button"
            disabled={ocupado}
            onClick={() => actualizar({ precioUuid: precio.uuid })}
          >
            Confirmar precio en báscula
          </button>
        </>
      )}
      {editar && (
        <details
          className="cms-medios"
          ref={editorPrecio}
          onToggle={(e) => {
            if (e.currentTarget.open) mostrarAviso('');
          }}
        >
          <summary>{precio ? 'Cambiar precio por kg' : 'Registrar precio por kg'}</summary>
          <FormularioPrecio
            fecha={hoy}
            historial={historial}
            ocupado={ocupado}
            ejecutar={intentar}
            guardar={guardarPrecio}
          />
        </details>
      )}
      {producto.activo && (
        <ComprobarEtiqueta
          key={precio?.uuid}
          {...{ vista, ocupado, intentar }}
          productoUuid={producto.uuid}
        />
      )}
      {editar && (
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
      )}
    </>
  );
}

export function Bascula({ vista, ocupado, editar, intentar, sincronizar, abrirCatalogo }) {
  const [busqueda, buscar] = useState('');
  const [seleccion, elegir] = useState('');
  const [fallo, cambiarFallo] = useState(null);
  const error = fallo?.clave === seleccion ? fallo.mensaje : '';
  const { catalogo, perfil } = vista;
  const disponibles = catalogo.productos.toSorted((a, b) => a.plu.localeCompare(b.plu));
  const faltantes = propuestas.filter(
    (s) =>
      s.plu.length === perfil.longitudPlu &&
      !disponibles.some(
        (p) => p.nombre.localeCompare(s.nombre, 'es', { sensitivity: 'base' }) === 0,
      ),
  );
  const filtrar = (p) =>
    [p.plu, p.nombre].some((v) =>
      v.toLocaleLowerCase('es').includes(busqueda.trim().toLocaleLowerCase('es')),
    );
  const registradosVisibles = disponibles.filter(filtrar);
  const claveUsada = (plu) =>
    disponibles.some((p) => p.plu === plu || p.plu_retirados?.split(',').includes(plu));
  async function guardar(ruta, metodo, datos, { cerrar = true } = {}) {
    await consultarApi(ruta, { metodo, datos });
    await sincronizar();
    if (cerrar) elegir((actual) => (actual === seleccion ? '' : actual));
  }
  function alternar(clave) {
    elegir((anterior) => (anterior === clave ? '' : clave));
    cambiarFallo(null);
  }
  function intentarEnFila(accion) {
    cambiarFallo(null);
    return intentar(accion, (mensaje) => cambiarFallo({ clave: seleccion, mensaje }));
  }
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
        onChange={(e) => {
          buscar(e.target.value);
          elegir('');
        }}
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
        <ul className="operacion-lista bascula-lista">
          {!registradosVisibles.length && <li>Sin coincidencias en el catálogo.</li>}
          {registradosVisibles.map((p) => {
            const actual = precioVigenteBascula(catalogo.precios, p.uuid);
            return (
              <FilaBascula
                key={p.uuid}
                titulo={`${p.plu} · ${p.nombre}`}
                detalle={estadoPrecio(p, actual)}
                abierta={seleccion === p.uuid}
                alternar={() => alternar(p.uuid)}
                error={error}
              >
                <OpcionesProducto
                  {...{ vista, ocupado, editar, guardar }}
                  producto={p}
                  precio={actual}
                  intentar={intentarEnFila}
                />
              </FilaBascula>
            );
          })}
        </ul>
      ) : (
        <p>Aún no hay productos registrados. Empieza con las claves propuestas.</p>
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
          <ul className="operacion-lista bascula-lista">
            {faltantes.filter(filtrar).map((s) => {
              const ocupada = claveUsada(s.plu);
              const titulo = `${s.plu} · ${s.nombre}`;
              if (!editar)
                return (
                  <li key={s.plu}>
                    <strong>{titulo}</strong>
                    {ocupada && <span>Clave ocupada</span>}
                  </li>
                );
              return (
                <FilaBascula
                  key={s.plu}
                  titulo={titulo}
                  detalle={ocupada ? 'Clave ocupada' : 'Registrar producto'}
                  abierta={seleccion === s.plu}
                  alternar={() => alternar(s.plu)}
                  error={error}
                >
                  {ocupada && <p>Elige otro PLU para registrar este producto.</p>}
                  <FichaProducto
                    sugerencia={{ ...s, plu: ocupada ? '' : s.plu }}
                    clasificaciones={{ ...catalogo, perfil }}
                    ocupado={ocupado}
                    ejecutar={intentarEnFila}
                    guardar={guardar}
                  />
                </FilaBascula>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}
