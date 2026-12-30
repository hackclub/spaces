export async function up(knex) {
  await knex.schema.alterTable('space_measurements', (table) => {
    table.jsonb('steps');
  });
}

export async function down(knex) {
  await knex.schema.alterTable('space_measurements', (table) => {
    table.dropColumn('steps');
  });
}
