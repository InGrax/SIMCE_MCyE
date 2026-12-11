export async function up(knex) {
  await knex.schema.alterTable('productos_operativos', (tabla) => {
    tabla.uuid('precio_bascula_uuid').nullable();
    tabla.text('plu_retirados').nullable();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('productos_operativos', (tabla) => {
    tabla.dropColumns('precio_bascula_uuid', 'plu_retirados');
  });
}
