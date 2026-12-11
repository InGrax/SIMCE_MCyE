import { useRef, useState } from 'react';
import {
  calcularRenglon,
  centavosDesdeDecimal,
  gramosDesdeDecimal,
  identificarEtiqueta,
  prepararEscaneoContinuo,
} from '@simce/dominio';
import { Camara } from './Camara.jsx';
import { Campo, FormularioOperacion, kg, Motivo, mxn, opciones, Selector } from './controles.jsx';

function FuentePrecio() {
  const [fuente, cambiarFuente] = useState('');
  return (
    <>
      <Selector
        titulo="¿Dónde verificaste el precio?"
        nombre={fuente === 'otra' ? undefined : 'fuentePrecio'}
        value={fuente}
        required
        valores={[
          ['Etiqueta del producto', 'Etiqueta del producto'],
          ['Registro de etiquetado', 'Registro de etiquetado'],
          ['otra', 'Otra fuente'],
        ]}
        onChange={(e) => cambiarFuente(e.target.value)}
      />
      {fuente === 'otra' && (
        <Campo titulo="Especifica la fuente" nombre="fuentePrecio" required maxLength={160} />
      )}
    </>
  );
}

export function Captura({ remision, vista, registrar, ocupado, usuario }) {
  const [metodo, cambiarMetodo] = useState(() =>
    matchMedia('(max-width: 760px)').matches ? 'inicio' : 'codigo',
  );
  const [codigo, cambiarCodigo] = useState('');
  const [producto, cambiarProducto] = useState('');
  const [precio, cambiarPrecio] = useState('');
  const [lectura, cambiarLectura] = useState(null);
  const [error, cambiarError] = useState('');
  const [mensajeLectura, cambiarMensajeLectura] = useState('');
  const [pendienteId, elegirPendiente] = useState('');
  const [ultimoId, guardarUltimoId] = useState('');
  const leyendo = useRef(false);
  const primerControl = useRef(null);
  const tituloLectura = useRef(null);
  const manual = metodo === 'manual';
  const { catalogo, perfil } = vista;
  const vigente = catalogo.productos.find((p) => p.uuid === producto);
  const precios = catalogo.precios
    .filter((p) => p.producto_uuid === producto)
    .toSorted((a, b) => b.vigente_desde.localeCompare(a.vigente_desde));
  const repetida = Boolean(
    codigo.trim() && remision.renglones.some((r) => r.codigo === codigo.trim()),
  );

  function elegir(metodoNuevo) {
    if (lectura) cambiarCodigo('');
    cambiarMetodo(metodoNuevo);
    elegirPendiente('');
    cambiarProducto('');
    cambiarPrecio('');
    cambiarLectura(null);
    cambiarError('');
    cambiarMensajeLectura('');
    requestAnimationFrame(() => primerControl.current?.focus());
  }

  function revisar(etiqueta) {
    elegir('manual');
    elegirPendiente(etiqueta.uuid);
    cambiarCodigo(etiqueta.codigo);
    try {
      const leida = identificarEtiqueta(etiqueta.codigo, catalogo, perfil);
      cambiarMetodo('revision');
      cambiarProducto(leida.producto.uuid);
      cambiarLectura(leida);
      requestAnimationFrame(() => tituloLectura.current?.focus());
    } catch {
      // Las etiquetas genéricas requieren elegir el producto.
    }
  }

  async function identificar(valor, pendiente = null) {
    if (ocupado || leyendo.current) return false;
    leyendo.current = true;
    try {
      return await procesarLectura(valor, pendiente);
    } finally {
      leyendo.current = false;
    }
  }

  async function procesarLectura(valor, pendiente) {
    cambiarMensajeLectura('');
    cambiarError('');
    let payload;
    let renglon;
    try {
      payload = {
        ...prepararEscaneoContinuo(valor, catalogo, perfil),
        confirmarRepeticion: Boolean(pendiente),
        ...(pendiente ? { etiquetaUuid: pendiente.uuid } : {}),
        renglonUuid: crypto.randomUUID(),
        partidaUuid: crypto.randomUUID(),
      };
      renglon = calcularRenglon(
        vista,
        payload,
        { usuario, perfil, momento: new Date().toISOString() },
        remision.renglones,
      );
    } catch (e) {
      if (pendiente || e.name !== 'ErrorDominio') {
        cambiarError(e.message);
        return false;
      }
      const guardado = await registrar(
        'APARTAR_ETIQUETA',
        () => ({
          etiquetaUuid: crypto.randomUUID(),
          codigo: valor.trim(),
          motivo: e.message,
        }),
        remision,
        cambiarError,
      );
      if (guardado) {
        cambiarCodigo('');
        cambiarMensajeLectura(
          `Etiqueta por revisar · ${valor.trim()}. Puedes escanear la siguiente pieza.`,
        );
      }
      return Boolean(guardado);
    }
    const guardado = await registrar('AGREGAR_RENGLON', () => payload, remision, cambiarError);
    if (guardado) {
      cambiarCodigo('');
      cambiarMensajeLectura(
        `Agregado · ${renglon.productoNombre} · ${kg(renglon.gramos)} · ${mxn(renglon.centavos)}`,
      );
      guardarUltimoId(renglon.uuid);
    }
    return Boolean(guardado);
  }

  async function capturar(datos) {
    cambiarError('');
    const guardado = await registrar(
      'AGREGAR_RENGLON',
      () => ({
        origen: manual ? 'MANUAL' : 'ESCANEO',
        codigo: codigo.trim(),
        productoUuid: producto,
        precioUuid: precio,
        ...(vigente ? { versionProducto: vigente.version } : {}),
        versionPerfil: perfil.version,
        fuentePrecio: datos.fuentePrecio ?? '',
        motivoRevision: datos.motivoRevision ?? '',
        confirmarRepeticion: datos.repeticion === 'on',
        ...(manual && datos.peso ? { gramos: gramosDesdeDecimal(datos.peso) } : {}),
        ...(manual && datos.importe ? { centavos: centavosDesdeDecimal(datos.importe) } : {}),
        renglonUuid: crypto.randomUUID(),
        ...(pendienteId ? { etiquetaUuid: pendienteId } : {}),
        partidaUuid: crypto.randomUUID(),
      }),
      remision,
      cambiarError,
    );
    if (guardado) {
      elegir(pendienteId ? 'inicio' : metodo);
      cambiarCodigo('');
      cambiarMensajeLectura(`Agregado · ${vigente.nombre}`);
    }
    return guardado;
  }

  return (
    <section className="operacion-captura" aria-labelledby="titulo-captura">
      <header className="captura-cabecera">
        <h3 id="titulo-captura">Agregar producto</h3>
        {metodo !== 'inicio' && (metodo !== 'camara' || lectura) && (
          <button
            className="secundario"
            type="button"
            disabled={ocupado}
            onClick={() => elegir('inicio')}
          >
            {lectura ? 'Cambiar etiqueta' : 'Cambiar método'}
          </button>
        )}
      </header>
      {mensajeLectura && (
        <p className="captura-confirmacion" role="status">
          {mensajeLectura}
        </p>
      )}
      {metodo === 'inicio' && (
        <div className="captura-metodos">
          <button
            type="button"
            className="captura-abrir"
            ref={primerControl}
            disabled={ocupado}
            onClick={() => elegir('camara')}
          >
            <svg
              aria-hidden="true"
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M3 8h4l2-3h6l2 3h4v12H3z" strokeLinejoin="round" />
              <circle cx="12" cy="13.5" r="3.2" />
            </svg>
            Leer con cámara
          </button>
          <button className="secundario" type="button" onClick={() => elegir('codigo')}>
            Ingresar código
          </button>
          <button className="secundario" type="button" onClick={() => elegir('manual')}>
            Captura manual
          </button>
        </div>
      )}
      {metodo === 'camara' && !lectura && (
        <>
          <Camara
            alLeer={identificar}
            cerrar={() => elegir('inicio')}
            usarCodigo={() => elegir('codigo')}
          />
          <p>{remision.renglones.length} piezas en la remisión</p>
          {error && (
            <p className="cms-error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
      {ultimoId && remision.renglones.at(-1)?.uuid === ultimoId && (
        <button
          type="button"
          className="secundario"
          disabled={ocupado}
          onClick={() =>
            registrar(
              'QUITAR_RENGLON',
              () => ({ renglonUuid: ultimoId }),
              remision,
              cambiarError,
            ).then((ok) => {
              if (ok) {
                guardarUltimoId('');
                cambiarMensajeLectura('');
              }
            })
          }
        >
          Deshacer última lectura
        </button>
      )}
      {Boolean(remision.etiquetasPendientes?.length) && (
        <section aria-label="Etiquetas por revisar">
          <h4>Por revisar · {remision.etiquetasPendientes.length}</h4>
          <ul className="operacion-lista">
            {remision.etiquetasPendientes.map((etiqueta) => (
              <li key={etiqueta.uuid}>
                <strong>{etiqueta.codigo}</strong>
                <span>{etiqueta.motivo}</span>
                <div className="operacion-acciones">
                  {remision.renglones.some((r) => r.codigo === etiqueta.codigo) && (
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => identificar(etiqueta.codigo, etiqueta)}
                    >
                      Contar otra pieza
                    </button>
                  )}
                  <button
                    type="button"
                    className="secundario"
                    disabled={ocupado}
                    onClick={() => revisar(etiqueta)}
                  >
                    Revisar etiqueta
                  </button>
                  <button
                    type="button"
                    className="secundario"
                    disabled={ocupado}
                    onClick={async () => {
                      const ok = await registrar(
                        'DESCARTAR_ETIQUETA',
                        () => ({ etiquetaUuid: etiqueta.uuid }),
                        remision,
                        cambiarError,
                      );
                      if (ok && pendienteId === etiqueta.uuid) elegir('inicio');
                    }}
                  >
                    Omitir lectura
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {metodo === 'codigo' && !lectura && (
        <form
          className="captura-codigo"
          onSubmit={(e) => {
            e.preventDefault();
            identificar(codigo);
          }}
        >
          <Campo
            titulo="Código EAN-13"
            ref={primerControl}
            inputMode="numeric"
            value={codigo}
            required
            maxLength={80}
            placeholder="Escanea o escribe los 13 dígitos"
            onChange={(e) => {
              cambiarCodigo(e.target.value);
              cambiarError('');
              cambiarMensajeLectura('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Tab' && !e.shiftKey && !error && /^\d{13}$/.test(codigo.trim())) {
                e.preventDefault();
                identificar(codigo);
              }
            }}
          />
          {error && (
            <p className="cms-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={ocupado || !codigo.trim()}>
            Registrar lectura
          </button>
          {error && (
            <button className="secundario" type="button" onClick={() => elegir('manual')}>
              Captura manual
            </button>
          )}
        </form>
      )}
      {(manual || lectura) && (
        <FormularioOperacion
          ocupado={ocupado}
          boton="Agregar a la remisión"
          accion={capturar}
          limpiar
        >
          {lectura && (
            <div className="captura-lectura">
              <h4 tabIndex={-1} ref={tituloLectura}>
                {lectura.producto.nombre}
              </h4>
              <p>{mxn(lectura.importeCentavos)} en la etiqueta</p>
              <small>EAN {codigo.trim()}</small>
            </div>
          )}
          {manual && (
            <>
              <Selector
                titulo="Producto de la captura"
                ref={primerControl}
                valores={opciones(catalogo.productos, { soloActivos: true })}
                required
                value={producto}
                onChange={(e) => {
                  cambiarProducto(e.target.value);
                  cambiarPrecio('');
                  cambiarMensajeLectura('');
                }}
              />
              <Campo
                titulo="Código leído (opcional)"
                readOnly={Boolean(pendienteId)}
                inputMode="numeric"
                value={codigo}
                maxLength={80}
                onChange={(e) => cambiarCodigo(e.target.value)}
              />
            </>
          )}
          {producto && (
            <Selector
              titulo="Precio de etiquetado por kg"
              value={precio}
              required={!manual}
              onChange={(e) => cambiarPrecio(e.target.value)}
              valores={precios.map((p) => [
                p.uuid,
                `${mxn(p.precio_kg_centavos)} · desde ${p.vigente_desde}`,
              ])}
              vacio={manual ? 'Pendiente de verificar' : 'Selecciona el precio verificado'}
            />
          )}
          {precio && <FuentePrecio key={precio} />}
          {manual && (
            <div className="operacion-campos">
              <Campo
                titulo="Peso capturado (kg)"
                nombre="peso"
                inputMode="decimal"
                required={!precio}
              />
              <Campo
                titulo="Importe capturado (MXN)"
                nombre="importe"
                inputMode="decimal"
                required={!precio}
              />
            </div>
          )}
          {manual && !precio && (
            <p>
              Puedes guardar el peso e importe en el borrador. Verifica el precio antes del cierre.
            </p>
          )}
          {repetida && (
            <label className="cms-check">
              <input type="checkbox" name="repeticion" required /> Confirmo que este código
              corresponde a otra pieza.
            </label>
          )}
          {precio && (
            <details className="cms-medios">
              <summary>Justificar una diferencia de peso e importe</summary>
              <Motivo nombre="motivoRevision" requerido={false} />
            </details>
          )}
          {error && (
            <p className="cms-error" role="alert">
              {error}
            </p>
          )}
        </FormularioOperacion>
      )}
    </section>
  );
}
