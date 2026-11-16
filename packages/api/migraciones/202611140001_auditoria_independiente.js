const leerJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
// MySQL confirma DDL implícitamente; las transferencias de datos usan su propia transacción.
export const config = { transaction: false };
export async function up(knex) {
  await knex.schema.createTable('auditoria_eventos', (t) => {
    t.bigIncrements('secuencia');
    t.string('id', 80).notNullable().unique();
    t.string('usuario_id', 80).nullable();
    t.string('entidad', 80).nullable();
    t.string('recurso', 160).nullable();
    t.string('momento', 32).nullable();
    t.json('documento').notNullable();
    t.index(['momento', 'id']);
    t.index(['usuario_id', 'momento']);
    t.index(['entidad', 'momento']);
    t.index(['recurso', 'momento']);
  });
  await knex.transaction(async (tx) => {
    const fila = await tx('cms_estado').where({ id: 1 }).forUpdate().first();
    if (!fila) return;
    const estado = leerJson(fila.documento);
    const eventos = estado.auditoria ?? [];
    for (let i = 0; i < eventos.length; i += 100)
      await tx('auditoria_eventos').insert(
        eventos.slice(i, i + 100).map((e) => ({
          id: e.id,
          usuario_id: e.usuarioId ?? null,
          entidad: e.entidad ?? null,
          recurso: e.recurso ?? null,
          momento: e.momento ?? null,
          documento: JSON.stringify(e),
        })),
      );
    estado.auditoria = [];
    await tx('cms_estado')
      .where({ id: 1 })
      .update({ documento: JSON.stringify(estado) });
  });
}
export async function down(knex) {
  await knex.transaction(async (tx) => {
    const fila = await tx('cms_estado').where({ id: 1 }).forUpdate().first();
    if (!fila) return;
    const estado = leerJson(fila.documento);
    estado.auditoria = (await tx('auditoria_eventos').orderBy('secuencia')).map((e) =>
      leerJson(e.documento),
    );
    await tx('cms_estado')
      .where({ id: 1 })
      .update({ documento: JSON.stringify(estado) });
  });
  await knex.schema.dropTable('auditoria_eventos');
}
