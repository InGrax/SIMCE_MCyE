import { useState } from 'react';
import {
  ArrowUpRight,
  Boxes,
  ChevronRight,
  ClipboardList,
  FilePlus2,
  Inbox,
  PackagePlus,
  RefreshCw,
  Scale,
  Truck,
  Users,
} from 'lucide-react';
import { consultarApi } from '../servicios/sesion.js';
import { useConsultaPanel } from './useConsultaPanel.js';
import './inicio.css';

const consultarResumen = () => consultarApi('/cms/resumen');
const fechaHora = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const formatoMes = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', month: 'short' });
const formatoCantidad = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 });
const cantidad = (n) => formatoCantidad.format(n);
const kilos = (gramos) => cantidad(gramos / 1000) + ' kg';
const nombreMes = (mes) => formatoMes.format(new Date(mes + '-01T00:00:00Z')).replace('.', '');

function Indicador({ icono: Icono, titulo, valor, children, abrir }) {
  return (
    <button className="inicio-indicador" type="button" onClick={abrir}>
      <span>
        <Icono size={19} aria-hidden="true" />
        {titulo}
        <ArrowUpRight size={16} aria-hidden="true" />
      </span>
      <strong>{valor}</strong>
      <small>{children}</small>
    </button>
  );
}

function ActividadMensual({ meses, operacion }) {
  const [pesos, mostrarPesos] = useState(false);
  const [elegido, elegir] = useState(meses.at(-1).mes);
  const actual = meses.find((m) => m.mes === elegido) ?? meses.at(-1);
  const series = pesos
    ? [
        ['produccion', 'Producción'],
        ['salidas', 'Salidas'],
      ]
    : [
        ['consultas', 'Talleres'],
        ['intereses', 'Servicio social'],
      ];
  const unidad = pesos ? kilos : cantidad;
  const mayor = Math.max(...meses.flatMap((mes) => series.map(([clave]) => mes[clave])));
  const escala = pesos && mayor >= 4000 ? 1000 : 1;
  const paso = (Math.ceil(mayor / (4 * escala)) || 1) * escala;
  return (
    <section className="inicio-panel inicio-grafica" aria-labelledby="inicio-actividad">
      <div className="inicio-titulo">
        <h2 id="inicio-actividad">Actividad mensual</h2>
        {operacion && (
          <div role="group" aria-label="Datos de la gráfica" className="inicio-series">
            <button type="button" aria-pressed={!pesos} onClick={() => mostrarPesos(false)}>
              Solicitudes
            </button>
            <button type="button" aria-pressed={pesos} onClick={() => mostrarPesos(true)}>
              Operación
            </button>
          </div>
        )}
      </div>
      <div className="inicio-leyenda" aria-live="polite">
        <strong>
          {nombreMes(actual.mes)} {actual.mes.slice(0, 4)}
        </strong>
        {series.map(([clave, etiqueta], i) => (
          <span key={clave}>
            <i className={'inicio-color-' + i} aria-hidden="true" />
            {etiqueta} <b>{unidad(actual[clave])}</b>
          </span>
        ))}
      </div>
      <div
        className="inicio-barras"
        role="group"
        aria-label={pesos ? 'Kilogramos por mes' : 'Solicitudes recibidas por mes'}
      >
        <div aria-hidden="true" className="inicio-eje">
          {[4, 3, 2, 1, 0].map((v) => (
            <span key={v}>{cantidad((paso * v) / (pesos ? 1000 : 1))}</span>
          ))}
        </div>
        {meses.map((mes) => (
          <button
            type="button"
            key={mes.mes}
            aria-label={
              nombreMes(mes.mes) +
              ' ' +
              mes.mes.slice(0, 4) +
              ', ' +
              series.map(([clave, etiqueta]) => etiqueta + ' ' + unidad(mes[clave])).join(', ')
            }
            aria-pressed={mes === actual}
            onClick={() => elegir(mes.mes)}
          >
            <span className="inicio-par" aria-hidden="true">
              {series.map(([clave], i) => (
                <i
                  key={clave}
                  className={'inicio-color-' + i}
                  data-valor={mes[clave] > 0}
                  style={{ height: (mes[clave] * 100) / (4 * paso) + '%' }}
                />
              ))}
            </span>
            {nombreMes(mes.mes)}
          </button>
        ))}
        {!mayor && (
          <p>
            {pesos
              ? 'Sin producción ni salidas en estos seis meses.'
              : 'Sin solicitudes en estos seis meses.'}
          </p>
        )}
      </div>
    </section>
  );
}

function Atencion({ solicitudes, abrir }) {
  const { consultas, intereses, atendidas, canceladas } = solicitudes;
  const pendientes = consultas + intereses;
  const total = pendientes + atendidas + canceladas;
  const porcentaje = (n) => (total ? (100 * n) / total + '%' : '0%');
  return (
    <section className="inicio-panel inicio-atencion" aria-labelledby="inicio-atencion">
      <h2 id="inicio-atencion">Estado de solicitudes</h2>
      <div className="inicio-reparto">
        <div
          className="inicio-circulo"
          style={{
            '--pendientes': porcentaje(pendientes),
            '--gestionadas': porcentaje(pendientes + atendidas),
          }}
        >
          <strong>{cantidad(total)}</strong>
          <span>En total</span>
        </div>
        <dl>
          {[
            ['Pendientes', pendientes],
            ['Atendidas', atendidas],
            ['Canceladas', canceladas],
          ].map(([nombre, n], i) => (
            <div key={nombre}>
              <dt>
                <i className={'inicio-color-' + i} aria-hidden="true" />
                {nombre}
              </dt>
              <dd>{cantidad(n)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <h3>Pendientes por atender</h3>
      {[
        ['consultas', 'Consultas de talleres'],
        ['intereses', 'Servicio social'],
      ].map(([clave, titulo]) => (
        <button key={clave} type="button" className="inicio-pendiente" onClick={() => abrir(clave)}>
          {titulo}
          <strong>{cantidad(solicitudes[clave])}</strong>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      ))}
    </section>
  );
}

export function InicioPanel({ navegar }) {
  const { datos, actualizar, cargando, error } = useConsultaPanel(consultarResumen);
  const abrirOperacion = (seccion, crear = false) => navegar('operacion', { seccion, crear });
  const pendientes = (categoria) => navegar('solicitudes', { categoria, estado: 'pendiente' });
  const { solicitudes, operacion, meses, talleresPublicados } = datos ?? {};
  const mes = meses?.at(-1);
  return (
    <div className="cms-inicio" aria-busy={cargando}>
      <div className="inicio-atajos" role="group" aria-label="Acciones rápidas">
        <button type="button" onClick={() => abrirOperacion('remisiones', true)}>
          <FilePlus2 size={18} aria-hidden="true" />
          Nueva remisión
        </button>
        <button
          type="button"
          className="secundario"
          onClick={() => abrirOperacion('inventario', true)}
        >
          <PackagePlus size={18} aria-hidden="true" />
          Registrar lote
        </button>
        <button type="button" className="secundario" onClick={() => abrirOperacion('catalogo')}>
          <ClipboardList size={18} aria-hidden="true" />
          Catálogo
        </button>
        <button type="button" className="secundario" onClick={() => abrirOperacion('bascula')}>
          <Scale size={18} aria-hidden="true" />
          PLU y báscula
        </button>
        <button
          type="button"
          className="inicio-actualizar"
          aria-disabled={cargando}
          onClick={() => !cargando && actualizar()}
        >
          <RefreshCw size={17} aria-hidden="true" />
          Actualizar
        </button>
      </div>
      {error && (
        <p className="cms-error" role="alert">
          {error} {datos && 'Se conserva el último resumen disponible.'}
        </p>
      )}
      {!datos && cargando && (
        <p role="status" className="cms-cargando">
          Consultando el resumen del departamento…
        </p>
      )}
      {datos && (
        <>
          <div
            className="inicio-indicadores"
            role="group"
            aria-label="Indicadores del departamento"
          >
            <Indicador
              titulo="Por atender"
              icono={Inbox}
              valor={cantidad(solicitudes.consultas + solicitudes.intereses)}
              abrir={() =>
                pendientes(
                  solicitudes.consultas || !solicitudes.intereses ? 'consultas' : 'intereses',
                )
              }
            >
              {cantidad(solicitudes.consultas)} de talleres · {cantidad(solicitudes.intereses)} de
              servicio social
            </Indicador>
            <Indicador
              titulo="Inscripciones"
              icono={Users}
              valor={cantidad(datos.inscripciones)}
              abrir={() => navegar('participantes')}
            >
              {cantidad(talleresPublicados)}{' '}
              {talleresPublicados === 1 ? 'taller publicado' : 'talleres publicados'}
            </Indicador>
            {operacion && (
              <>
                <Indicador
                  titulo="Existencias"
                  icono={Boxes}
                  valor={kilos(operacion.existencias)}
                  abrir={() => abrirOperacion('inventario')}
                >
                  {cantidad(operacion.productosActivos)}{' '}
                  {operacion.productosActivos === 1 ? 'producto activo' : 'productos activos'}
                </Indicador>
                <Indicador
                  titulo="Remisiones"
                  icono={Truck}
                  valor={cantidad(operacion.remisiones)}
                  abrir={() => abrirOperacion('remisiones')}
                >
                  Cerradas este mes
                </Indicador>
              </>
            )}
          </div>
          <div className="inicio-graficas">
            <ActividadMensual meses={meses} operacion={operacion} />
            <Atencion solicitudes={solicitudes} abrir={pendientes} />
          </div>
          {operacion && (
            <section className="inicio-panel inicio-operacion" aria-labelledby="inicio-mes">
              <h2 id="inicio-mes">Operación del mes</h2>
              <dl>
                {[
                  ['Producción', mes.produccion],
                  ['Salidas', mes.salidas],
                  ['Merma', operacion.merma],
                ].map(([titulo, gramos]) => (
                  <div key={titulo}>
                    <dt>{titulo}</dt>
                    <dd>{kilos(gramos)}</dd>
                  </div>
                ))}
              </dl>
              <button
                className="secundario"
                type="button"
                onClick={() => abrirOperacion('reportes')}
              >
                Ver reportes <ArrowUpRight size={17} aria-hidden="true" />
              </button>
            </section>
          )}
          <p className="inicio-fecha" role="status">
            Datos del servidor ·{' '}
            <time dateTime={datos.actualizadoEn}>
              {fechaHora.format(new Date(datos.actualizadoEn))}
            </time>{' '}
            (CDMX)
          </p>
        </>
      )}
    </div>
  );
}
