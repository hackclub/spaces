export async function up(knex) {
  if (!(await knex.schema.hasColumn('users', 'theme'))) {
    await knex.schema.alterTable('users', (table) => table.string('theme', 32));
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('users', 'theme')) {
    await knex.schema.alterTable('users', (table) => table.dropColumn('theme'));
  }
}
