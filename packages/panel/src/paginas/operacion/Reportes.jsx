import { useState } from 'react';
import { hoyOperativo } from '@simce/dominio';
import { consultarApi } from '../../servicios/sesion.js';
import { BotonDescarga } from '../BotonDescarga.jsx';
import { useConsultaPanel } from '../useConsultaPanel.js';
import { BandejaOperacion } from './BandejaOperacion.jsx';
import { Campo, descargarBlob, FormularioOperacion, Selector } from './controles.jsx';

const tipos = [
  ['produccion', 'Producción'],
  ['salidas', 'Salidas'],
  ['existencias', 'Existencias a la fecha'],
  ['canceladas', 'Remisiones canceladas'],
  ['mermas', 'Mermas por motivo'],
];
const grupos = {
  produccion: [
    ['producto', 'Producto'],
    ['linea', 'Línea'],
    ['especie', 'Especie'],
    ['area', 'Área'],
  ],
  salidas: [
    ['destino', 'Destino'],
    ['producto', 'Producto'],
    ['linea', 'Línea'],
  ],
};

const ruta = (tipo, parametros) => `/reportes/${tipo}?${new URLSearchParams(parametros)}`;
const consultar = (tipo, filtros) => consultarApi(ruta(tipo, filtros));

export function Reportes({ ocupado }) {
  const [tipo, cambiarTipo] = useState('produccion');
  const {
    datos: reporte,
    actualizar,
    reiniciar,
    error,
    cargando,
  } = useConsultaPanel(consultar, { alMontar: false });
  const [cerrado, cerrar] = useState(null);
  const hoy = hoyOperativo();
  const gruposReporte = grupos[tipo];
  async function exportar(formato) {
    const parametros = { hasta: reporte.hasta, formato };
    if (reporte.desde) parametros.desde = reporte.desde;
    if (reporte.agrupar) parametros.agrupar = reporte.agrupar;
    const archivo = await consultarApi(ruta(reporte.tipo, parametros));
    descargarBlob(archivo, `simce-${reporte.tipo}-${reporte.hasta}.${formato}`);
  }
  return (
    <BandejaOperacion
      mostrarDetalle={Boolean(reporte && reporte !== cerrado)}
      claveDetalle={reporte?.tipo}
      volver={() => cerrar(reporte)}
      textoVolver="Volver a filtros"
      ocupado={ocupado}
      barra={
        <>
          <h2>Reportes operativos</h2>
          <p className="cms-nota-filtros">
            Los reportes usan registros confirmados por el servidor. Sincroniza primero si tienes
            operaciones pendientes.
          </p>
          {error && (
            <p className="cms-error" role="alert">
              {error}
            </p>
          )}
          <FormularioOperacion
            accion={(filtros) => actualizar(tipo, filtros)}
            cargando={cargando}
            ocupado={ocupado}
            boton="Consultar reporte"
          >
            <Selector
              titulo="Tipo de reporte"
              valores={tipos}
              vacio={null}
              value={tipo}
              onChange={(e) => {
                cambiarTipo(e.target.value);
                reiniciar();
              }}
            />
            {tipo !== 'existencias' && (
              <Campo
                titulo="Desde"
                nombre="desde"
                type="date"
                defaultValue={`${hoy.slice(0, 7)}-01`}
                required
              />
            )}
            <Campo
              titulo={tipo === 'existencias' ? 'Fecha de existencia' : 'Hasta'}
              nombre="hasta"
              type="date"
              defaultValue={hoy}
              required
            />
            {gruposReporte && (
              <Selector
                key={tipo}
                titulo="Agrupar por"
                nombre="agrupar"
                valores={gruposReporte}
                vacio={null}
              />
            )}
          </FormularioOperacion>
        </>
      }
      detalle={
        reporte ? (
          <div>
            <header className="cms-detalle-encabezado">
              <h2>{reporte.titulo}</h2>
              <p>
                {reporte.desde ? `${reporte.desde} al ${reporte.hasta}` : `Al ${reporte.hasta}`} ·{' '}
                {reporte.filas.length} registros
              </p>
            </header>
            <div className="operacion-acciones">
              {['csv', 'pdf'].map((formato) => (
                <BotonDescarga key={formato} disabled={ocupado} descargar={() => exportar(formato)}>
                  Descargar reporte {formato.toUpperCase()}
                </BotonDescarga>
              ))}
            </div>
            {reporte.filas.length ? (
              <div
                className="operacion-tabla"
                tabIndex={0}
                role="region"
                aria-label={`Resultados de ${reporte.titulo}`}
              >
                <table>
                  <thead>
                    <tr>
                      {reporte.columnas.map((columna) => (
                        <th key={columna} scope="col">
                          {columna}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {reporte.filas.map((fila, i) => (
                      <tr key={i}>
                        {fila.map((celda, j) => (
                          <td key={reporte.columnas[j]}>{celda}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  {reporte.totales && (
                    <tfoot>
                      <tr>
                        {reporte.totales.map((celda, j) => (
                          <td key={reporte.columnas[j]}>{celda}</td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            ) : (
              <p>Sin registros para los filtros elegidos.</p>
            )}
          </div>
        ) : (
          <div className="cms-vacio cms-detalle-vacio">
            <strong>Consulta un reporte</strong>
            <p>Los resultados y las descargas aparecen en este espacio.</p>
          </div>
        )
      }
    />
  );
}
