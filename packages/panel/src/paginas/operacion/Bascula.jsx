import { useState } from 'react';
import { Check, Download, Scale } from 'lucide-react';
import { hoyOperativo, precioVigenteBascula } from '@simce/dominio';
import { consultarApi } from '../../servicios/sesion.js';
import { BotonDescarga } from '../BotonDescarga.jsx';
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

function OpcionesProducto({
  producto,
  vista,
  ocupado,
  editar,
  ejecutar,
  guardar,
  aviso,
  mostrarAviso,
}) {
  const { catalogo, perfil } = vista;
  const especie = catalogo.especies.find((e) => e.uuid === producto.especie_uuid);
  const hoy = hoyOperativo();
  const historial = catalogo.precios.filter((p) => p.producto_uuid === producto.uuid);
  const precio = precioVigenteBascula(historial, producto.uuid, hoy);
  const programados = historial
    .filter((p) => p.vigente_desde > hoy)
    .sort((a, b) => a.vigente_desde.localeCompare(b.vigente_desde));
  async function guardarPrecio(datos) {
    await guardar(`/productos/${producto.uuid}/precios`, 'POST', datos);
    mostrarAviso(datos.vigente_desde > hoy ? 'Precio programado.' : 'Precio guardado.');
  }
  const actualizar = (datos) =>
    ejecutar(async () => {
      await guardar(`/productos/${producto.uuid}/bascula`, 'PATCH', {
        version: producto.version,
        ...datos,
      });
      mostrarAviso(datos.plu ? 'PLU actualizado.' : 'Precio confirmado.');
    });
  return (
    <>
      <header className="cms-detalle-encabezado">
        <p className="cms-detalle-folio">
          <span className="cms-folio">PLU {producto.plu}</span>
          <strong>{estadoPrecio(producto, precio)}</strong>
        </p>
        <h2>{producto.nombre}</h2>
        <p>{[especie?.nombre, producto.presentacion].filter(Boolean).join(' · ')}</p>
        {programados.map((p) => (
          <p key={p.uuid}>
            Desde el{' '}
            <time dateTime={p.vigente_desde}>{p.vigente_desde.split('-').reverse().join('/')}</time>
            {' · '}
            {mxn(p.precio_kg_centavos)}/kg
          </p>
        ))}
        {editar && producto.activo && precio && producto.precio_bascula_uuid !== precio.uuid && (
          <div className="bascula-confirmar">
            <p>Verifica que la báscula tenga el precio vigente antes de confirmar.</p>
            <button
              type="button"
              disabled={ocupado}
              onClick={() => actualizar({ precioUuid: precio.uuid })}
            >
              <Check size={18} aria-hidden="true" />
              Confirmar precio en báscula
            </button>
          </div>
        )}
      </header>
      {aviso && (
        <p role="status" className="cms-exito">
          {aviso}
        </p>
      )}
      {editar && (
        <section>
          <h3>{precio ? 'Cambiar precio por kg' : 'Registrar precio por kg'}</h3>
          <FormularioPrecio
            fecha={hoy}
            historial={historial}
            ocupado={ocupado}
            ejecutar={ejecutar}
            guardar={guardarPrecio}
          />
        </section>
      )}
      <div className="bascula-acciones">
        {producto.activo && (
          <ComprobarEtiqueta
            key={`${producto.plu}:${precio?.uuid}`}
            vista={vista}
            productoUuid={producto.uuid}
          />
        )}
        {editar && (
          <section>
            <h3>Cambiar PLU</h3>
            <FormularioOperacion
              ocupado={ocupado}
              accion={({ plu }) => actualizar({ plu })}
              boton="Guardar nuevo PLU"
              limpiar
            >
              <Campo
                titulo="Nuevo PLU"
                nombre="plu"
                inputMode="numeric"
                pattern={`[0-9]{${perfil.longitudPlu}}`}
                maxLength={perfil.longitudPlu}
                placeholder={`${perfil.longitudPlu} dígitos`}
                required
              />
            </FormularioOperacion>
            <p>
              El PLU anterior quedará reservado. Programa el nuevo en la báscula y confirma su
              precio antes de escanear.
            </p>
          </section>
        )}
      </div>
    </>
  );
}

function ConfiguracionBascula({ perfil }) {
  return (
    <section className="bascula-guia">
      <h3>
        <Scale size={20} aria-hidden="true" /> Configurar la báscula física
      </h3>
      <ol>
        <li>
          Programa cada artículo con su PLU y precio en MXN por kilogramo. Conserva los ceros
          iniciales de la etiqueta.
        </li>
        <li>
          Configura EAN-13 por importe. Usa el prefijo {perfil.prefijo}, {perfil.longitudPlu}{' '}
          dígitos de PLU, {perfil.longitudImporte} de importe en centavos y un dígito de control. La
          resolución es de {perfil.resolucionGramos} g.
        </li>
        <li>
          Pesa una pieza e imprime la etiqueta. Comprueba el PLU en esta sección y compara el precio
          por kg y el importe impresos con la programación.
        </li>
        <li>
          Selecciona el producto y pulsa «Confirmar precio en báscula» cada vez que cambie el PLU o
          el precio. Escanea juntas las piezas de la programación confirmada. Usa la revisión manual
          si tienen otro precio.
        </li>
      </ol>
    </section>
  );
}

export function Bascula({ vista, ocupado, editar, intentar, sincronizar, abrirCatalogo }) {
  const [busqueda, buscar] = useState('');
  const [seleccion, elegir] = useState('');
  const [error, cambiarError] = useState('');
  const [aviso, mostrarAviso] = useState('');
  const { catalogo, perfil } = vista;
  const disponibles = catalogo.productos.toSorted((a, b) => a.plu.localeCompare(b.plu));
  const faltantes = propuestas.filter(
    (s) =>
      s.plu.length === perfil.longitudPlu &&
      !disponibles.some(
        (p) => p.nombre.localeCompare(s.nombre, 'es', { sensitivity: 'base' }) === 0,
      ),
  );
  const filtro = busqueda.trim().toLocaleLowerCase('es');
  const filtrar = (p) =>
    p.plu.includes(filtro) || p.nombre.toLocaleLowerCase('es').includes(filtro);
  const registrados = disponibles.filter(filtrar);
  const sugerencias = faltantes.filter(filtrar);
  const claveUsada = (plu) =>
    disponibles.some((p) => p.plu === plu || p.plu_retirados?.split(',').includes(plu));
  const propuesta = editar && sugerencias.find((s) => s.plu === seleccion);
  const producto = !propuesta && (registrados.find((p) => p.uuid === seleccion) ?? registrados[0]);
  const alta = propuesta || (editar && !producto && sugerencias[0]);
  function seleccionar(clave) {
    elegir(clave);
    cambiarError('');
    mostrarAviso('');
  }
  async function guardar(ruta, metodo, datos) {
    const registro = await consultarApi(ruta, { metodo, datos });
    if (producto) elegir(producto.uuid);
    await sincronizar();
    if (registro.plu) {
      if (!filtrar(registro)) buscar('');
      elegir(registro.uuid);
      if (ruta === '/productos') mostrarAviso('Producto registrado.');
    }
  }
  function ejecutar(accion) {
    cambiarError('');
    mostrarAviso('');
    return intentar(accion, cambiarError);
  }
  return (
    <section className="bascula-panel" aria-labelledby="titulo-bascula">
      <div className="cms-filtros-superiores">
        <h2 id="titulo-bascula">PLU y báscula</h2>
        <Campo
          titulo="Buscar producto o PLU"
          type="search"
          value={busqueda}
          disabled={ocupado}
          onChange={(e) => {
            buscar(e.target.value);
            seleccionar('');
          }}
        />
        {editar && disponibles.length > 0 && (
          <BotonDescarga
            disabled={ocupado}
            descargar={async () =>
              descargarBlob(
                await consultarApi('/productos/exportar-bascula'),
                'plu-registrados.csv',
              )
            }
          >
            Descargar lista registrada
          </BotonDescarga>
        )}
        <button type="button" className="secundario" disabled={ocupado} onClick={abrirCatalogo}>
          Abrir catálogo
        </button>
      </div>
      <div className="cms-bandeja-columnas">
        <section className="cms-bandeja-listado" aria-label="Productos y claves propuestas">
          <div className="bascula-listado">
            <p className="cms-resultado-cantidad">Productos registrados ({registrados.length})</p>
            {registrados.length ? (
              <ul className="cms-bandeja-registros">
                {registrados.map((p) => (
                  <li key={p.uuid}>
                    <button
                      type="button"
                      className="cms-bandeja-fila"
                      aria-pressed={producto?.uuid === p.uuid}
                      aria-controls="detalle-bascula"
                      disabled={ocupado}
                      onClick={() => seleccionar(p.uuid)}
                    >
                      <strong>
                        {p.plu} · {p.nombre}
                      </strong>
                      <span className="cms-bandeja-meta">
                        {estadoPrecio(p, precioVigenteBascula(catalogo.precios, p.uuid))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="cms-vacio">
                {disponibles.length
                  ? 'Sin coincidencias en el catálogo.'
                  : 'Aún no hay productos registrados.'}
              </p>
            )}
            {faltantes.length > 0 && (
              <>
                <h3>Claves propuestas para dar de alta</h3>
                <button
                  type="button"
                  className="cms-filtro-rapido"
                  onClick={() =>
                    descargarBlob(
                      new Blob(['\uFEFF', listaInicial], { type: 'text/csv;charset=utf-8' }),
                      'plu-iniciales.csv',
                    )
                  }
                >
                  <Download size={16} aria-hidden="true" />
                  Descargar claves propuestas
                </button>
                <ul className="cms-bandeja-registros">
                  {sugerencias.map((s) => {
                    const ocupada = claveUsada(s.plu);
                    const titulo = `${s.plu} · ${s.nombre}`;
                    return (
                      <li key={s.plu}>
                        {editar ? (
                          <button
                            type="button"
                            className="cms-bandeja-fila"
                            aria-pressed={alta?.plu === s.plu}
                            aria-controls="detalle-bascula"
                            disabled={ocupado}
                            onClick={() => seleccionar(s.plu)}
                          >
                            <strong>{titulo}</strong>
                            <span className="cms-bandeja-meta">
                              {ocupada ? 'Clave ocupada' : 'Registrar producto'}
                            </span>
                          </button>
                        ) : (
                          <div className="bascula-propuesta">
                            <strong>{titulo}</strong>
                            {ocupada && <span className="cms-bandeja-meta">Clave ocupada</span>}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </section>
        <section
          className="cms-bandeja-detalle"
          id="detalle-bascula"
          aria-label="Detalle y acciones de báscula"
        >
          {error && (
            <p className="cms-error" role="alert">
              {error}
            </p>
          )}
          {producto ? (
            <OpcionesProducto
              key={producto.uuid}
              {...{ vista, producto, editar, ejecutar, guardar, ocupado, aviso, mostrarAviso }}
            />
          ) : alta ? (
            <>
              <header className="cms-detalle-encabezado">
                <p>Clave propuesta · PLU {alta.plu}</p>
                <h2>Registrar {alta.nombre}</h2>
                <p>
                  {claveUsada(alta.plu)
                    ? 'Elige otro PLU para registrar este producto.'
                    : 'Registra la especie y la presentación antes de programar la báscula.'}
                </p>
              </header>
              <div className="bascula-alta">
                <FichaProducto
                  key={alta.plu}
                  sugerencia={{ ...alta, plu: claveUsada(alta.plu) ? '' : alta.plu }}
                  clasificaciones={{ ...catalogo, perfil }}
                  ocupado={ocupado}
                  ejecutar={ejecutar}
                  guardar={guardar}
                />
              </div>
            </>
          ) : (
            <p className="cms-vacio">
              {filtro
                ? 'No hay productos que coincidan con la búsqueda.'
                : 'No hay productos para comprobar.'}
            </p>
          )}
        </section>
      </div>
      <ConfiguracionBascula perfil={perfil} />
    </section>
  );
}
