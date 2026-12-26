export async function up(knex) {
  await knex.schema.alterTable('users', (table) => {
    table.timestamp('hackatime_unlinked_at');
  });
}

export async function down(knex) {
  await knex.schema.alterTable('users', (table) => {
    table.dropColumn('hackatime_unlinked_at');
  });
}
