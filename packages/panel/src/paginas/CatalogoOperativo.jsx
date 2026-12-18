import { useCallback, useState } from 'react';
import { CalendarRange, History, PencilLine, RefreshCw } from 'lucide-react';
import { centavosDesdeDecimal, formatearDinero } from '@simce/dominio';
import { consultarApi } from '../servicios/sesion.js';
import { BandejaOperacion } from './operacion/BandejaOperacion.jsx';
import { useConsultaPanel } from './useConsultaPanel.js';
import './catalogo.css';

const tipos = [
  ['lineas', 'Líneas'],
  ['especies', 'Especies'],
  ['destinos', 'Destinos'],
];
const dinero = (precio) => `$${formatearDinero(precio.precio_kg_centavos)} MXN/kg`;

function enviar(e, ejecutar, guardar, limpiar = false) {
  e.preventDefault();
  const formulario = e.currentTarget;
  const datos = Object.fromEntries(new FormData(formulario));
  ejecutar(async () => {
    await guardar(datos);
    if (limpiar) formulario.reset();
  });
}

function Activo({ activo }) {
  return (
    <label className="cms-check">
      <input name="activo" type="checkbox" defaultChecked={activo} />
      Activo
    </label>
  );
}

function Clasificacion({ tipo, titulo, registros, ocupado, ejecutar, guardar }) {
  const [seleccion, elegir] = useState('');
  const actual = registros.find((item) => item.uuid === seleccion);
  const ruta = `/catalogos-operativos/${tipo}`;
  return (
    <div className="cms-form-gestion">
      <h3>{titulo}</h3>
      <label>
        Registro de {titulo.toLowerCase()}
        <select value={seleccion} disabled={ocupado} onChange={(e) => elegir(e.target.value)}>
          <option value="">Nuevo registro</option>
          {registros.map((item) => (
            <option key={item.uuid} value={item.uuid}>
              {item.nombre}
              {item.activo ? '' : ' (inactivo)'}
            </option>
          ))}
        </select>
      </label>
      <form
        key={actual ? `${actual.uuid}:${actual.version}` : 'nuevo'}
        onSubmit={(e) =>
          enviar(
            e,
            ejecutar,
            async ({ nombre, activo }) => {
              await guardar(
                actual ? `${ruta}/${actual.uuid}` : ruta,
                actual ? 'PATCH' : 'POST',
                actual ? { nombre, activo: activo === 'on', version: actual.version } : { nombre },
              );
            },
            !actual,
          )
        }
      >
        <label>
          Nombre
          <input name="nombre" required maxLength={120} defaultValue={actual?.nombre} />
        </label>
        {actual && <Activo activo={actual.activo} />}
        <button disabled={ocupado}>{actual ? 'Guardar cambios' : 'Agregar registro'}</button>
      </form>
    </div>
  );
}

function CampoCatalogo({ nombre, etiqueta, registros, actual }) {
  return (
    <label>
      {etiqueta}
      <select name={nombre} required defaultValue={actual ?? ''}>
        <option value="" disabled>
          Selecciona
        </option>
        {registros
          .filter((item) => item.activo || item.uuid === actual)
          .map((item) => (
            <option key={item.uuid} value={item.uuid}>
              {item.nombre}
              {item.activo ? '' : ' (inactivo)'}
            </option>
          ))}
      </select>
    </label>
  );
}

export function FichaProducto({
  producto,
  sugerencia,
  clasificaciones,
  ocupado,
  ejecutar,
  guardar,
}) {
  const longitudPlu = clasificaciones.perfil?.longitudPlu ?? 6;
  const faltanCatalogos =
    !producto &&
    !['lineas', 'especies'].every((tipo) => clasificaciones[tipo].some((item) => item.activo));
  if (faltanCatalogos)
    return <p>Agrega una línea y una especie activas para dar de alta productos.</p>;
  return (
    <form
      className="cms-form-gestion"
      onSubmit={(e) =>
        enviar(
          e,
          ejecutar,
          ({ activo, ...datos }) =>
            guardar(
              producto ? `/productos/${producto.uuid}` : '/productos',
              producto ? 'PATCH' : 'POST',
              producto ? { ...datos, activo: activo === 'on', version: producto.version } : datos,
            ),
          !producto,
        )
      }
    >
      <label>
        Nombre del producto
        <input
          name="nombre"
          required
          maxLength={120}
          defaultValue={producto?.nombre ?? sugerencia?.nombre}
        />
      </label>
      <CampoCatalogo
        nombre="linea_uuid"
        etiqueta="Línea"
        registros={clasificaciones.lineas}
        actual={producto?.linea_uuid}
      />
      <CampoCatalogo
        nombre="especie_uuid"
        etiqueta="Especie"
        registros={clasificaciones.especies}
        actual={producto?.especie_uuid}
      />
      <label>
        Presentación
        <input name="presentacion" required maxLength={80} defaultValue={producto?.presentacion} />
      </label>
      {!producto && (
        <label>
          PLU ({longitudPlu} dígitos)
          <input
            name="plu"
            defaultValue={sugerencia?.plu}
            required
            inputMode="numeric"
            pattern={`[0-9]{${longitudPlu}}`}
            maxLength={longitudPlu}
          />
        </label>
      )}
      {producto ? (
        <div className="catalogo-controles">
          <Activo activo={producto.activo} />
          <button disabled={ocupado}>Guardar producto</button>
        </div>
      ) : (
        <button disabled={ocupado}>Registrar producto</button>
      )}
    </form>
  );
}

export function FormularioPrecio({ fecha, historial, ocupado, ejecutar, guardar }) {
  const [fechaElegida, elegirFecha] = useState(null);
  const ocupadas = new Set(historial.map((p) => p.vigente_desde));
  let disponible = fecha;
  while (ocupadas.has(disponible)) {
    const dia = new Date(disponible + 'T00:00:00Z');
    dia.setUTCDate(dia.getUTCDate() + 1);
    disponible = dia.toISOString().slice(0, 10);
  }
  const inicio = fechaElegida ?? disponible;
  const duplicada = ocupadas.has(inicio);
  const retroactivo = inicio && inicio < fecha;
  return (
    <form
      className="cms-form-gestion"
      onSubmit={(e) =>
        enviar(
          e,
          ejecutar,
          async (datos) => {
            await guardar({
              precio_kg_centavos: centavosDesdeDecimal(datos.precio.replace(',', '.')),
              vigente_desde: inicio,
              motivo: datos.motivo,
              revision_documentos: datos.revision === 'on',
            });
            elegirFecha(null);
          },
          true,
        )
      }
    >
      <div className="operacion-campos">
        <label>
          Precio por kilogramo (MXN)
          <input
            name="precio"
            required
            inputMode="decimal"
            placeholder="0.00"
            pattern="[0-9]{1,8}([.,][0-9]{1,2})?"
            onChange={() => elegirFecha(inicio)}
          />
        </label>
        <label>
          Vigente desde
          <input
            type="date"
            required
            min="1000-01-01"
            max="9999-12-31"
            value={inicio}
            onChange={(e) => elegirFecha(e.target.value)}
          />
        </label>
      </div>
      {duplicada ? (
        <p role="alert">Ya hay un precio con esa fecha de inicio. Elige otra fecha.</p>
      ) : retroactivo ? (
        <>
          <label>
            Motivo del precio retroactivo
            <textarea name="motivo" required maxLength={500} />
          </label>
          <label className="cms-check">
            <input type="checkbox" name="revision" required />
            Revisé los documentos afectados.
          </label>
        </>
      ) : inicio > fecha && ocupadas.has(fecha) ? (
        <p>Hoy ya se registró un precio. El nuevo se aplicará desde la fecha elegida.</p>
      ) : null}
      <button disabled={ocupado || duplicada}>Guardar precio</button>
    </form>
  );
}

function DetalleProducto({
  producto,
  clasificaciones,
  administra,
  fecha,
  ocupado,
  ejecutar,
  guardar,
}) {
  const consultarHistorial = useCallback(
    () => consultarApi(`/productos/${producto.uuid}/precios`),
    [producto],
  );
  const { datos: historial, error, cargando, actualizar } = useConsultaPanel(consultarHistorial);
  return (
    <section className="catalogo-producto" aria-labelledby="titulo-producto-operativo">
      <header className="cms-detalle-encabezado">
        <p className="cms-detalle-folio">
          <span className="cms-folio">PLU {producto.plu}</span>
          <span className="catalogo-estado" data-activo={producto.activo}>
            {producto.activo ? 'Activo' : 'Inactivo'}
          </span>
        </p>
        <h2 id="titulo-producto-operativo">{producto.nombre}</h2>
        <p>
          {producto.presentacion} · Unidad kg ·{' '}
          {clasificaciones.lineas.find((item) => item.uuid === producto.linea_uuid)?.nombre}
          {' · '}
          {clasificaciones.especies.find((item) => item.uuid === producto.especie_uuid)?.nombre}
        </p>
      </header>
      {administra && (
        <div className="catalogo-edicion">
          <section className="catalogo-ficha" aria-labelledby="titulo-editar-producto">
            <h3 id="titulo-editar-producto">
              <PencilLine size={18} aria-hidden="true" />
              Editar producto
            </h3>
            <FichaProducto
              key={producto.version}
              {...{ producto, clasificaciones, ocupado, ejecutar, guardar }}
            />
          </section>
          <section
            className="catalogo-precio"
            aria-labelledby="titulo-vigencia"
            aria-busy={!historial && cargando}
          >
            <h3 id="titulo-vigencia">
              <CalendarRange size={18} aria-hidden="true" />
              Registrar vigencia de precio
            </h3>
            <p className="catalogo-precio-actual">
              Precio vigente
              <strong>{producto.precio ? dinero(producto.precio) : 'Sin registrar'}</strong>
            </p>
            <FormularioPrecio
              {...{ fecha, ejecutar }}
              ocupado={ocupado || !historial || Boolean(error)}
              historial={historial ?? (producto.precio ? [producto.precio] : [])}
              guardar={(datos) => guardar(`/productos/${producto.uuid}/precios`, 'POST', datos)}
            />
          </section>
        </div>
      )}
      <section
        className="catalogo-historial"
        aria-labelledby="titulo-historial"
        aria-busy={cargando}
      >
        <h3 id="titulo-historial">
          <History size={18} aria-hidden="true" />
          Historial de precios
        </h3>
        {error ? (
          <>
            <p className="cms-error" role="alert">
              {error}
            </p>
            <button type="button" className="secundario" onClick={() => actualizar()}>
              Reintentar consulta de precios
            </button>
          </>
        ) : historial === null ? (
          <p className="cms-cargando" role="status">
            Cargando historial…
          </p>
        ) : historial.length === 0 ? (
          <p>Aún no hay precios registrados.</p>
        ) : (
          <ul>
            {historial.toReversed().map((precio) => (
              <li key={precio.uuid}>
                <strong>{dinero(precio)}</strong>
                <span>
                  Desde <time dateTime={precio.vigente_desde}>{precio.vigente_desde}</time>
                  {precio.vigente_hasta && ` hasta ${precio.vigente_hasta}`}
                </span>
                {producto.precio?.uuid === precio.uuid && (
                  <strong className="cms-actualizado">Vigente</strong>
                )}
                {precio.motivo && <p>{precio.motivo}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

async function consultarCatalogo() {
  const [clasificaciones, productos] = await Promise.all([
    consultarApi('/catalogos-operativos'),
    consultarApi('/productos'),
  ]);
  return { clasificaciones, ...productos };
}

export function CatalogoOperativo({ administra, ocupado, ejecutar, avisar, acciones }) {
  const {
    datos: catalogo,
    error,
    cargando,
    actualizar,
    cargar,
  } = useConsultaPanel(consultarCatalogo);
  const [filtro, cambiarFiltro] = useState('');
  const [seleccion, elegir] = useState(null);
  const [herramienta, cambiarHerramienta] = useState(null);
  const [detalleMovil, mostrarDetalle] = useState(false);
  const busqueda = filtro.trim().toLocaleLowerCase('es-MX');
  const coincide = (item) =>
    item.plu.includes(busqueda) || item.nombre.toLocaleLowerCase('es-MX').includes(busqueda);
  const resultados = catalogo?.productos.filter(coincide);
  const producto = resultados?.find((item) => item.uuid === seleccion) ?? resultados?.[0];
  async function guardar(ruta, metodo, datos) {
    const guardado = await consultarApi(ruta, { metodo, datos });
    if (!herramienta && producto) {
      elegir(producto.uuid);
      if (metodo === 'PATCH' && !coincide(guardado)) cambiarFiltro('');
    }
    avisar('Cambios guardados en el catálogo operativo.');
    await cargar();
  }
  function volver() {
    cambiarHerramienta(null);
    mostrarDetalle(false);
  }
  function abrirHerramienta(destino) {
    cambiarHerramienta(destino);
    mostrarDetalle(true);
  }
  return (
    <section className="catalogo-operativo" aria-label="Catálogo operativo" aria-busy={cargando}>
      <div className="cms-bandeja-barra">
        {acciones}
        <button
          type="button"
          className="secundario"
          disabled={ocupado}
          onClick={() => actualizar()}
        >
          <RefreshCw size={17} aria-hidden="true" />
          Actualizar catálogo
        </button>
      </div>
      {error && (
        <p className="cms-bandeja-detalle" role="alert">
          {error}
        </p>
      )}
      {!catalogo ? (
        !error && (
          <p className="cms-vacio cms-cargando" role="status">
            Cargando catálogo…
          </p>
        )
      ) : (
        <BandejaOperacion
          tituloLista="Productos del catálogo operativo"
          claveDetalle={herramienta ?? producto?.uuid}
          mostrarDetalle={detalleMovil && Boolean(herramienta || producto)}
          volver={volver}
          textoVolver="Volver a productos"
          ocupado={ocupado}
          barra={
            <>
              <h2>Catálogo operativo</h2>
              <label>
                Buscar por nombre o PLU
                <input
                  type="search"
                  value={filtro}
                  disabled={ocupado}
                  onChange={(e) => {
                    cambiarFiltro(e.target.value);
                    elegir(null);
                  }}
                />
              </label>
              {administra && (
                <>
                  <button type="button" disabled={ocupado} onClick={() => abrirHerramienta('alta')}>
                    Dar de alta un producto
                  </button>
                  <button
                    type="button"
                    className="secundario"
                    disabled={ocupado}
                    onClick={() => abrirHerramienta('clasificaciones')}
                  >
                    Líneas, especies y destinos
                  </button>
                </>
              )}
            </>
          }
          listado={
            <>
              <p className="cms-resultado-cantidad">
                {resultados.length} {resultados.length === 1 ? 'producto' : 'productos'}
              </p>
              {!resultados.length ? (
                <p className="cms-vacio">No se encontraron productos.</p>
              ) : (
                <ul className="cms-bandeja-registros">
                  {resultados.map((item) => (
                    <li key={item.uuid}>
                      <button
                        type="button"
                        className="cms-bandeja-fila"
                        disabled={ocupado}
                        aria-pressed={!herramienta && producto?.uuid === item.uuid}
                        onClick={() => {
                          elegir(item.uuid);
                          cambiarHerramienta(null);
                          mostrarDetalle(true);
                        }}
                      >
                        <strong>{item.nombre}</strong>
                        <span className="cms-bandeja-meta">
                          PLU {item.plu} · {item.activo ? 'Activo' : 'Inactivo'}
                        </span>
                        {item.precio ? (
                          <span className="cms-bandeja-asunto">{dinero(item.precio)}</span>
                        ) : (
                          item.activo && <span>Sin precio vigente</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          }
          detalle={
            herramienta ? (
              <>
                <header className="cms-detalle-encabezado">
                  <h2>
                    {herramienta === 'alta'
                      ? 'Dar de alta un producto'
                      : 'Líneas, especies y destinos'}
                  </h2>
                  <p>
                    {herramienta === 'alta'
                      ? 'Registra la ficha operativa y su clave PLU.'
                      : 'Gestiona las clasificaciones y los destinos de envío.'}
                  </p>
                </header>
                {herramienta === 'alta' ? (
                  <FichaProducto
                    clasificaciones={catalogo.clasificaciones}
                    {...{ ocupado, ejecutar, guardar }}
                  />
                ) : (
                  tipos.map(([tipo, titulo]) => (
                    <Clasificacion
                      key={tipo}
                      registros={catalogo.clasificaciones[tipo]}
                      {...{ tipo, titulo, ocupado, ejecutar, guardar }}
                    />
                  ))
                )}
                <button
                  type="button"
                  className="secundario operacion-cancelar-formulario"
                  disabled={ocupado}
                  onClick={volver}
                >
                  Cerrar formulario
                </button>
              </>
            ) : producto ? (
              <DetalleProducto
                key={producto.uuid}
                clasificaciones={catalogo.clasificaciones}
                fecha={catalogo.fecha}
                {...{ producto, administra, ocupado, ejecutar, guardar }}
              />
            ) : (
              <div className="cms-vacio cms-detalle-vacio">
                <strong>Selecciona un producto</strong>
                <p>Consulta y actualiza sus datos y el historial de precios.</p>
              </div>
            )
          }
        />
      )}
    </section>
  );
}
