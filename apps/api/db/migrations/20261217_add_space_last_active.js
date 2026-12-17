export async function up(knex) {
  if (!(await knex.schema.hasColumn('spaces', 'last_active_at'))) {
    await knex.schema.alterTable('spaces', (table) => {
      table.timestamp('last_active_at');
    });
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('spaces', 'last_active_at')) {
    await knex.schema.alterTable('spaces', (table) => {
      table.dropColumn('last_active_at');
    });
  }
}
