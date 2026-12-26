export async function up(knex) {
  if (await knex.schema.hasColumn('users', 'password_hash')) {
    await knex.schema.alterTable('users', (table) => table.dropColumn('password_hash'));
  }
}

export async function down(knex) {
  if (!(await knex.schema.hasColumn('users', 'password_hash'))) {
    await knex.schema.alterTable('users', (table) => table.string('password_hash'));
  }
}
