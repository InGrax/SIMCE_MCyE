import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { crearEstadoInicial, actualizarEstado } from './contenido.js';
import { renombrarAtomico } from './archivoAtomico.js';
import { validarSesionEscritura } from './sesionEscritura.js';
import { marcarRestauracionOperativa } from '../operacion/recuperacion.js';
import { iniciarAuditoria, completarAuditoria, validarFiltrosAuditoria } from './auditoria.js';

export class AlmacenCmsArchivo {
  constructor(archivo, inicial) {
    this.archivo = archivo;
    // Una instantánea suministrada para un archivo nuevo es una restauración.
    this.inicial =
      inicial === undefined
        ? crearEstadoInicial()
        : marcarRestauracionOperativa(structuredClone(inicial));
    this.cola = Promise.resolve();
  }
  async leer() {
    try {
      return actualizarEstado(JSON.parse(await readFile(this.archivo, 'utf8')));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return actualizarEstado(structuredClone(this.inicial));
    }
  }
  cambiar(funcion) {
    const operacion = this.cola.then(async () => {
      const estado = await this.leer();
      validarSesionEscritura(estado);
      const auditoria = iniciarAuditoria(estado);
      const resultado = await funcion(estado);
      completarAuditoria(estado, auditoria);
      await mkdir(dirname(this.archivo), { recursive: true });
      const temporal = `${this.archivo}.${randomUUID()}.tmp`;
      await writeFile(temporal, JSON.stringify(estado), { mode: 0o600 });
      await renombrarAtomico(temporal, this.archivo);
      return resultado;
    });
    this.cola = operacion.catch(() => {});
    return operacion;
  }
}

export class AlmacenCmsMysql {
  constructor(db) {
    this.db = db;
  }
  async consultarAuditoria(filtros) {
    const { desde, hasta, limite, pagina } = validarFiltrosAuditoria(filtros);
    const q = this.db('auditoria_eventos').select('documento').whereNotNull('momento');
    for (const [campo, columna] of [
      ['usuario', 'usuario_id'],
      ['entidad', 'entidad'],
      ['recurso', 'recurso'],
    ])
      if (filtros[campo]) q.where(columna, filtros[campo]);
    if (Number.isFinite(desde)) q.where('momento', '>=', new Date(desde).toISOString());
    if (Number.isFinite(hasta)) q.where('momento', '<=', new Date(hasta).toISOString());
    return (
      await q
        .orderBy([
          { column: 'momento', order: 'desc' },
          { column: 'id', order: 'desc' },
        ])
        .limit(limite)
        .offset((pagina - 1) * limite)
    ).map((e) => (typeof e.documento === 'string' ? JSON.parse(e.documento) : e.documento));
  }
  async iniciar() {
    await this.db('cms_estado')
      .insert({ id: 1, documento: JSON.stringify(crearEstadoInicial()) })
      .onConflict('id')
      .ignore();
  }
  async leer({ sinAuditoria = false } = {}) {
    return this.db.transaction(async (tx) => {
      const fila = await tx('cms_estado').where({ id: 1 }).first();
      if (!fila) throw new Error('Inicializa el gestor antes de utilizarlo.');
      const estado = actualizarEstado(
        typeof fila.documento === 'string' ? JSON.parse(fila.documento) : fila.documento,
      );
      if (!sinAuditoria)
        estado.auditoria = (await tx('auditoria_eventos').orderBy('secuencia')).map((e) =>
          typeof e.documento === 'string' ? JSON.parse(e.documento) : e.documento,
        );
      return estado;
    });
  }
  cambiar(funcion, { auditoriaCompleta = false } = {}) {
    return this.db.transaction(async (trx) => {
      const fila = await trx('cms_estado').where({ id: 1 }).forUpdate().first();
      const estado = actualizarEstado(
        typeof fila.documento === 'string' ? JSON.parse(fila.documento) : fila.documento,
      );
      validarSesionEscritura(estado);
      const consulta = trx('auditoria_eventos').orderBy('secuencia', 'desc');
      if (!auditoriaCompleta) consulta.limit(200);
      estado.auditoria = (await consulta)
        .reverse()
        .map((e) => (typeof e.documento === 'string' ? JSON.parse(e.documento) : e.documento));
      const auditoria = iniciarAuditoria(estado);
      const resultado = await funcion(estado, trx);
      completarAuditoria(estado, auditoria);
      const nuevos = estado.auditoria.slice(auditoria.eventos.length);
      for (let i = 0; i < nuevos.length; i += 100)
        await trx('auditoria_eventos').insert(
          nuevos.slice(i, i + 100).map((e) => ({
            id: e.id,
            usuario_id: e.usuarioId ?? null,
            entidad: e.entidad ?? null,
            recurso: e.recurso ?? null,
            momento: e.momento ?? null,
            documento: JSON.stringify(e),
          })),
        );
      await trx('cms_estado')
        .where({ id: 1 })
        .update({
          documento: JSON.stringify({ ...estado, auditoria: [] }),
          actualizado_en: trx.fn.now(),
        });
      return resultado;
    });
  }
}
