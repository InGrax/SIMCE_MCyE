# Estado de Fase 2

Inicio técnico: 6 de noviembre de 2026, por instrucción del usuario. Alcance de referencia: §15.1 y requisitos M de RF-3 en `Especificacion_SIMCE_MCyE_v0.2.docx`. El contenido está aceptado según comunicación del usuario, quien también autoriza el aviso y los roles. El aviso se integra al portal y a la revisión local. El usuario difiere el despliegue a producción hasta completar el proyecto.

## Avance implementado

| Requisito        | Implementación                                                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RF-3.1           | Taller del gestor con título, descripción, fechas, requisitos y costo indicativo; configuración adicional de temario, sede, cupo y periodo de inscripción.              |
| RF-3.2           | Publicación en el portal y formulario conectado. Sin aviso autorizado, conserva la consulta informativa y el contacto.                                                  |
| RF-3.3           | Apertura inclusiva y cierre exclusivo según el reloj del servidor. Cupo verificado dentro de la misma transacción que registra la inscripción.                          |
| RF-3.4           | Nombre, correo, teléfono, procedencia y, para comunidad interna, licenciatura y número de cuenta. Consentimiento afirmativo con versión y momento conservados.          |
| RF-3.5           | Un registro por taller y correo normalizado, incluso si está cancelado. La reinscripción requiere reactivación autorizada.                                              |
| RF-3.6           | Confirmación pública con folio persistido, sin cuenta de visitante.                                                                                                     |
| RF-3.8           | Consulta y exportación CSV/PDF exclusivamente por responsable o administrador, con auditoría y respuesta sin caché.                                                     |
| RF-3.9, avance S | Cancelación, reactivación con consentimiento vigente y registro de asistencia, con versión e historial. La cancelación libera plaza; la asistencia continúa ocupándola. |

La publicación y el estado operativo son independientes. Cancelar un taller cancela sus inscripciones confirmadas, conserva las asistencias ya registradas e impide republicarlo o reactivar participantes. Un taller concluido conserva sus datos y no puede cancelarse. Los cambios de fechas requieren motivo; el cupo no se reduce por debajo de la ocupación.

## Persistencia y alcance técnico

Se incorpora por petición del usuario el [recorrido de consultas y respuestas dentro de la web](consultas-web.md): formulario por taller, folio y enlace privado, atención por responsable/admin y lectura de la respuesta desde el sitio. El acceso se guarda en el navegador, aparece en «Mis consultas de talleres» al regresar y se prepara una copia por correo con botón de recuperación. Las tarjetas de servicio social también llevan a su formulario y preseleccionan el programa. La versión vigente del aviso pasa a v3 y se conservan intactas las páginas v1 y v2.

Las inscripciones y la configuración operativa se incorporan al estado persistente del gestor. Los datos existentes se adaptan al leerlos sin sustituir cuentas ni contenido. No se necesita una migración SQL adicional: MySQL conserva el documento de `cms_estado` y usa su bloqueo `FOR UPDATE` para serializar altas, cambios y cancelaciones. Este bloqueo abarca el gestor completo; es correcto para el volumen inicial y debe revisarse antes de ampliar considerablemente la carga.

El modo de archivos conserva el límite de una sola instancia del servidor. El límite de cinco intentos públicos por IP y hora vive en memoria del proceso; una instalación con varias instancias necesitará coordinarlo. Las inscripciones no se replican a IndexedDB ni se incluyen en la operación sin conexión. Los endpoints públicos no entregan participantes ni historiales.

La disponibilidad se consulta al abrir el formulario y se verifica nuevamente al enviar. El HTML publicado conserva la información del taller; los cambios de cupo o periodo y de estado regeneran ese HTML. La ocupación puede cambiar sin recompilar ni publicar de nuevo.

## Validación

`npm run check` ejecuta análisis estático, formato, revisión del repositorio y pruebas. `npm run build` compila los tres productos. `npm run check:fase2` comprueba un ciclo real de navegador con datos sintéticos aislados: creación y publicación desde el gestor, inscripción interna con folio, duplicado, cupo agotado, consulta privada, descargas CSV/PDF, cancelación y reapertura, y ausencia de formulario sin aviso. También revisa desbordamiento entre 320 y 1440 px y axe en escritorio y móvil. Las evidencias se guardan en `artifacts/fase-2/`, excluido de Git, y la comprobación está incorporada al pipeline.

`npm run check:mysql-local -- --solo-integracion` prueba dos repositorios concurrentes compitiendo por una plaza y la conservación del historial al cancelar y reactivar. La integración general omite estas pruebas si no se configura MySQL; esa omisión no equivale a validarlas.

Resultado local del 6 de noviembre: 64 pruebas aprobadas en la verificación general, tres pruebas de integración MySQL aprobadas por separado, compilación correcta y cuatro flujos de navegador con cuatro revisiones axe sin incidencias graves o críticas. La regresión de Fase 1 pasó sus flujos y nueve revisiones de accesibilidad; Lighthouse móvil local registró LCP de 1984 ms, rendimiento de 97/100 y accesibilidad de 100/100. Se inspeccionaron el PDF descargado y un caso de cuatro páginas con nombres y correos largos, sin recortes ni solapamientos. Estas comprobaciones locales no sustituyen la aceptación institucional.

Actualización tras la autorización del aviso: 66 pruebas generales aprobadas, compilación correcta y cinco flujos de navegador con seis revisiones axe sin incidencias graves o críticas, incluidas la página del aviso en escritorio/móvil y su enlace desde la casilla de consentimiento. Se verificó la consulta sin JavaScript. La regresión de Fase 1 conserva sus flujos y nueve revisiones de accesibilidad aprobados; Lighthouse local registró LCP de 2054 ms, rendimiento de 96/100 y accesibilidad de 100/100. El servidor local utiliza el aviso autorizado para ambos formularios y el administrador de pruebas exige cambio inicial de contraseña.

Tras incorporar las consultas web: 71 pruebas generales y cuatro de integración MySQL aprobadas por separado, compilación correcta, siete flujos de navegador y nueve revisiones axe sin incidencias graves o críticas. El recorrido verifica envío, respuesta desde el panel, lectura mediante enlace privado y selección del programa de servicio social.

Tras añadir acceso guardado y copia por correo: 78 pruebas generales y cuatro de integración MySQL aprobadas por separado, compilación correcta, diez flujos de navegador y once revisiones axe sin incidencias graves o críticas. Se verifican regreso al sitio, recuperación desde la copia local en otro navegador y tras borrar los datos, retirada del acceso local y almacenamiento bloqueado. También se prueban rechazo del proveedor de correo, HTML escapado, origen configurado y ausencia de claves en el estado y la auditoría del servidor. Las copias siguen usando el buzón local; estos resultados no acreditan entrega SMTP real.

Corrección posterior del arranque local: `npm run dev` carga automáticamente `.env`, conserva la prioridad de variables del proceso e informa del modo de correo sin imprimir credenciales. Se aprobaron 81 pruebas generales y la compilación. Se verificaron conexión TLS y autenticación del SMTP configurado por el usuario, sin enviar mensajes de prueba. La instancia local se reinició en el puerto 3080 con SMTP y el aviso v3; las cuentas, contenido, inscripciones, intereses y consultas se conservaron. La recepción de la copia en una bandeja real queda por comprobar al enviar una consulta nueva.

Actualización de seguimiento de participantes: una consulta CT por correo y taller, conversación en el mismo folio, acceso privado de inscripciones INS con copia por correo y almacenamiento local, cancelación y reactivación propias con versión y motivo, e historial con asistencia registrada por el personal. «Solicitudes y participantes» reúne las tres categorías en el panel de responsable/admin con búsqueda y filtro. El aviso vigente es v4; se conservan intactas las páginas anteriores. Se aprobaron 88 pruebas generales, cinco de integración MySQL por separado, compilación y trece flujos de navegador con quince revisiones axe sin incidencias graves o críticas. La regresión de Fase 1 conserva sus trece flujos y nueve controles de accesibilidad; Lighthouse local registró LCP de 2060 ms, rendimiento 96/100 y accesibilidad 100/100. Se conservan los folios históricos, incluidas las consultas repetidas creadas antes del bloqueo. Consulte [la guía de seguimiento](seguimiento-participantes.md).

Mensajes de conexión: los formularios y el panel muestran un aviso en español cuando falla la comunicación, conservan los datos del formulario y mantienen los mensajes concretos del servidor para duplicados. El servidor local se restableció después de comprobar que el puerto 3080 no respondía. La verificación general alcanza 90 pruebas y el recorrido de Fase 2 añade la desconexión simulada y el reintento, con catorce flujos y quince controles de accesibilidad.

Actualización de atención: el [panel reorganizado](atencion-solicitudes.md) separa Solicitudes, Participantes, Talleres, Contenido y Bitácora. Solicitudes tiene lista filtrable y detalle, cancelación y reapertura con motivo. Servicio social tiene folio SS, mensajes y respuestas privadas, almacenamiento en navegador y respaldo por correo. Los registros anteriores conservan sus datos y permiten enviar su primer enlace desde el panel. Aviso vigente v5. Se aprobaron 94 pruebas generales, cinco de MySQL, la compilación, dieciséis flujos de Fase 2 y dieciséis controles de accesibilidad sin incidencias graves o críticas. La regresión de Fase 1 aprobó sus trece flujos y nueve revisiones de accesibilidad. El correo se verificó con el buzón local de pruebas, sin enviar mensajes a solicitantes reales.

El 7 de noviembre de 2026, el usuario reporta que se probó la publicación en local y confirma el funcionamiento en teléfono y de los correos. El [registro de publicación](../fase-1/registro-publicacion-responsable.md) distingue el resultado comunicado de la evidencia del ensayo. Las comprobaciones en el alojamiento institucional quedan pendientes.

En el cierre de la revisión local, el usuario confirma el funcionamiento de «Aceptar», «Rechazar» y el correo de contestación de las solicitudes. La compilación aprobó junto con 97 pruebas generales, cinco pruebas de integración MySQL, 18 recorridos de Fase 2 y 18 controles de accesibilidad. El despliegue a producción queda para cuando se complete el proyecto.

## Pendientes para aceptar la fase

- DE-06 queda autorizado por el usuario para la versión `simce-2026-11-06-v1`, disponible en `/privacidad/simce-2026-11-06-v1.html`. La consulta del aviso y su enlace desde el formulario se verifican localmente; el origen institucional HTTPS depende del alojamiento.
- Ejecutar el ciclo desde un dispositivo externo cuando se disponga del alojamiento institucional. Las nuevas convocatorias se revisarán al publicarlas.
- Implementar y verificar la depuración correspondiente a los plazos del aviso autorizado, junto con el tratamiento de exportaciones y respaldos y los instrumentos archivísticos aplicables, antes de operar con datos reales.
- Continuar RF-3.7 con notificaciones de cambios de estado operativo. Las decisiones y respuestas de solicitudes de taller y servicio social generan su correo de contestación. Queda por decidir si se incluye RF-3.10 (lista de espera).

El alcance implementado queda validado en local. La operación se explica en [la guía de talleres e inscripciones](talleres-inscripciones.md).
