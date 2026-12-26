export async function up(knex) {
  if (!(await knex.schema.hasColumn('spaces', 'update_ready_at'))) {
    await knex.schema.alterTable('spaces', (table) => {
      table.timestamp('update_ready_at');
    });
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('spaces', 'update_ready_at')) {
    await knex.schema.alterTable('spaces', (table) => {
      table.dropColumn('update_ready_at');
    });
  }
}
