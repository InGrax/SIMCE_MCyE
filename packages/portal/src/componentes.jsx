export function Imagen({ archivo, alt = '', className = '', nodo, ...props }) {
  if (!archivo) return null;
  const fuente =
    /\.png$/i.test(archivo ?? '') && !archivo.startsWith('/')
      ? `/optimizadas/${archivo.replace(/\.png$/i, '.webp')}`
      : archivo?.startsWith('/') || archivo?.startsWith('data:image/')
        ? archivo
        : `/figma/${archivo}`;
  return (
    <img
      src={fuente}
      alt={alt}
      className={className}
      data-node-id={nodo}
      decoding="async"
      fetchPriority={props.loading === 'lazy' ? 'low' : undefined}
      {...props}
    />
  );
}

export function Marca({ pie = false }) {
  return (
    <a
      className={`marca${pie ? ' marca-pie' : ''}`}
      href="#inicio"
      aria-label="Carnes y Embutidos, ir al inicio"
    >
      <span className="marca-icono">
        <Imagen archivo="Ellipse4.svg" nodo={pie ? '47:740' : '5:88'} />
        <Imagen archivo="LogoCea1.png" className="marca-logo" nodo={pie ? '47:741' : '47:735'} />
      </span>
      <span>
        Carnes y Embutidos<small>CEA - Unidad Pecuaria</small>
      </span>
    </a>
  );
}

export function Etiqueta({ children, centrada = false }) {
  return <p className={`etiqueta${centrada ? ' etiqueta-centrada' : ''}`}>{children}</p>;
}

export function Flecha({ correo = false }) {
  return (
    <Imagen
      archivo={correo ? 'Frame8.svg' : 'ConoceLasAreas.svg'}
      className={correo ? 'flecha-correo' : 'flecha'}
    />
  );
}

export function Separador({ archivo = 'PapelRasgadoHorizontalFigma2.svg', className = '', nodo }) {
  return (
    <div className={`separador ${className}`} aria-hidden="true" data-node-id={nodo}>
      <Imagen archivo={archivo} />
    </div>
  );
}

const decoraciones = {
  hero: [
    ['hero-decoration.png', 'hero-decoracion', '47:577'],
    ['Shadown.svg', 'hero-sombra', '47:579'],
    ['Cilantro1.png', 'hero-cilantro-1', '47:583', 14],
    ['Cilantro1.png', 'hero-cilantro-2', '47:584', -20],
    ['Cilantro1.png', 'hero-cilantro-3', '47:585', 9],
    ['Romero2600X6001.png', 'hero-romero', '47:608', 28],
  ],
  modulo: [
    ['Cilantro1.png', 'modulo-cilantro-1', '5:314'],
    ['Cilantro1.png', 'modulo-cilantro-2', '5:316'],
    ['Romero1600X6001.png', 'modulo-romero', '5:320'],
  ],
  areas: [
    ['PngtreeRibsRoastsBeefCutsPngImage117134921.png', 'areas-carne', '5:326'],
    ['Romero2600X6001.png', 'areas-romero', '5:324'],
    ['Up.svg', 'areas-luz-1', '5:260'],
    ['Up1.svg', 'areas-luz-2', '5:280'],
  ],
  practicas: [
    ['Up2.svg', 'practicas-luz-1', '46:276'],
    ['Up3.svg', 'practicas-luz-2', '7:6'],
  ],
  actividades: [['Romero2600X6001.png', 'actividades-romero', '46:280']],
  productos: [
    ['Ellipse9.svg', 'productos-luz-1', '47:433'],
    ['Ellipse10.svg', 'productos-luz-2', '47:434'],
  ],
  social: [
    ['Ellipse11.svg', 'social-luz-1', '47:436'],
    ['Ellipse12.svg', 'social-luz-2', '47:471'],
  ],
  pie: [['Ellipse14.svg', 'pie-luz', '47:781']],
};

export function Decoraciones({ grupo, children }) {
  return (
    <div className={`decoraciones decoraciones-${grupo}`} aria-hidden="true">
      {decoraciones[grupo].map(([archivo, clase, nodo, recorrido]) =>
        archivo === 'Shadown.svg' ? (
          <span key={clase} className={`decoracion ${clase}`} data-node-id={nodo} />
        ) : (
          <Imagen
            key={clase}
            archivo={archivo}
            className={clase}
            nodo={nodo}
            data-parallax={recorrido}
            loading="lazy"
          />
        ),
      )}
      {children}
    </div>
  );
}
