import { useId, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, Mail, MapPin } from 'lucide-react';
import { consultarApi } from '../servicios/sesion.js';
import edificio from '../../../portal/public/optimizadas/Image2.webp';
import escudo from '../../../portal/public/optimizadas/LogoFesc2.webp';
import './acceso.css';

function Portada() {
  return (
    <div className="acceso-portada">
      <img
        className="acceso-foto"
        src={edificio}
        alt=""
        width="1024"
        height="726"
        fetchPriority="high"
        data-source="client"
        data-subject="Edificio del Módulo de Carnes y Embutidos"
      />
      <div className="acceso-institucion">
        <img src={escudo} alt="" width="48" height="58" />
        <div>
          <strong>FES Cuautitlán</strong>
          <span>UNAM</span>
        </div>
      </div>
      <div className="acceso-modulo">
        <p>Centro de Enseñanza Agropecuaria</p>
        <strong>Módulo de Carnes y Embutidos</strong>
        <span>
          <MapPin size={17} aria-hidden="true" />
          Campo 4 · Unidad Pecuaria
        </span>
      </div>
    </div>
  );
}

function FormularioAcceso({
  titulo,
  ayuda,
  estado,
  ocupado,
  enviar,
  accion,
  volver,
  portal,
  children,
}) {
  return (
    <main className="cms-acceso">
      <Portada />
      <section className="cms-login" aria-labelledby="acceso-titulo">
        <div className="acceso-marca">
          <img src="/panel/simce-192.png" width="42" height="42" alt="" />
          <strong>SIMCE</strong>
        </div>
        <h1 id="acceso-titulo">{titulo}</h1>
        <p className="acceso-ayuda">{ayuda}</p>
        {estado}
        <form
          aria-busy={ocupado}
          onSubmit={(e) => {
            e.preventDefault();
            if (!ocupado) enviar(Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          {children}
          <button className="acceso-enviar" type="submit" disabled={ocupado} aria-label={accion}>
            {accion} <ArrowRight size={19} aria-hidden="true" />
            {ocupado && <span className="cms-cargando">Procesando…</span>}
          </button>
        </form>
        <div className="acceso-pie">
          {volver && (
            <button type="button" className="acceso-enlace" disabled={ocupado} onClick={volver}>
              <ArrowLeft size={17} aria-hidden="true" /> Volver al inicio de sesión
            </button>
          )}
          {portal && (
            <a href="/">
              <ArrowLeft size={17} aria-hidden="true" /> Volver al portal público
            </a>
          )}
        </div>
      </section>
    </main>
  );
}

function Correo({ etiqueta = 'Correo' }) {
  const id = useId();
  return (
    <div className="acceso-campo">
      <label htmlFor={id}>{etiqueta}</label>
      <div className="acceso-control">
        <Mail size={19} aria-hidden="true" />
        <input
          id={id}
          name="correo"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={160}
          placeholder="Tu correo electrónico"
        />
      </div>
    </div>
  );
}

function Clave({ nombre, etiqueta, nueva = false, children }) {
  const id = useId();
  const [visible, mostrar] = useState(false);
  const Icono = visible ? EyeOff : Eye;
  const descripcion =
    nombre === 'confirmacion' ? 'confirmación de contraseña' : etiqueta.toLowerCase();
  return (
    <div className="acceso-campo">
      <label htmlFor={id}>{etiqueta}</label>
      <div className="acceso-control">
        <LockKeyhole size={19} aria-hidden="true" />
        <input
          id={id}
          name={nombre}
          type={visible ? 'text' : 'password'}
          autoComplete={nueva ? 'new-password' : 'current-password'}
          minLength={nueva ? 10 : undefined}
          maxLength={200}
          required
          autoCapitalize="none"
          spellCheck={false}
          placeholder={nueva ? 'Mínimo 10 caracteres' : 'Tu contraseña'}
        />
        <button
          type="button"
          className="acceso-visibilidad"
          aria-controls={id}
          aria-label={(visible ? 'Ocultar ' : 'Mostrar ') + descripcion}
          onClick={() => mostrar(!visible)}
        >
          <Icono size={19} aria-hidden="true" />
        </button>
      </div>
      {children}
    </div>
  );
}

export function Acceso({ recibir, ejecutar, ocupado, estado, recuperar }) {
  return (
    <FormularioAcceso
      titulo="Acceso al panel"
      portal
      ayuda="Inicia sesión con tu cuenta del CEA."
      accion="Iniciar sesión"
      {...{ estado, ocupado }}
      enviar={(datos) =>
        ejecutar(async () => recibir(await consultarApi('/auth/login', { metodo: 'POST', datos })))
      }
    >
      <Correo />
      <Clave nombre="clave" etiqueta="Contraseña">
        <button type="button" className="acceso-enlace" disabled={ocupado} onClick={recuperar}>
          Olvidé mi contraseña
        </button>
      </Clave>
    </FormularioAcceso>
  );
}

export function CambioClave({ recibir, ejecutar, ocupado, volver, estado }) {
  return (
    <FormularioAcceso
      titulo="Cambia tu contraseña inicial"
      portal
      ayuda="Elige una contraseña personal de al menos 10 caracteres."
      accion="Actualizar contraseña"
      {...{ estado, ocupado, volver }}
      enviar={(datos) =>
        ejecutar(async () => recibir(await consultarApi('/auth/clave', { metodo: 'POST', datos })))
      }
    >
      <Clave nombre="anterior" etiqueta="Contraseña inicial" />
      <Clave nombre="nueva" etiqueta="Nueva contraseña" nueva />
    </FormularioAcceso>
  );
}

export function RecuperarAcceso({ ejecutar, ocupado, estado, volver }) {
  return (
    <FormularioAcceso
      titulo="Recupera tu acceso"
      ayuda="Escribe el correo de tu cuenta. Te enviaremos un enlace válido durante 30 minutos."
      accion="Solicitar enlace"
      {...{ estado, ocupado, volver }}
      enviar={({ correo }) => ejecutar(correo)}
    >
      <Correo etiqueta="Correo de tu cuenta" />
    </FormularioAcceso>
  );
}

export function RestablecerAcceso({ ejecutar, ocupado, estado, volver }) {
  return (
    <FormularioAcceso
      titulo="Define tu nueva contraseña"
      ayuda="Usa al menos 10 caracteres. El enlace solo puede utilizarse una vez."
      accion="Guardar nueva contraseña"
      {...{ estado, ocupado, volver }}
      enviar={({ nueva, confirmacion }) => ejecutar(nueva, confirmacion)}
    >
      <Clave nombre="nueva" etiqueta="Nueva contraseña" nueva />
      <Clave nombre="confirmacion" etiqueta="Confirma la nueva contraseña" nueva />
    </FormularioAcceso>
  );
}
