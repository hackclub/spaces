export async function up(knex) {
  if (!(await knex.schema.hasColumn('spaces', 'github_sign_in'))) {
    await knex.schema.alterTable('spaces', (table) => {
      table.boolean('github_sign_in').notNullable().defaultTo(false);
    });
    await knex('spaces').update({ github_sign_in: true });
    await knex('users').whereNotNull('github_token').update({ github_token: null });
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('spaces', 'github_sign_in')) {
    await knex.schema.alterTable('spaces', (table) => {
      table.dropColumn('github_sign_in');
    });
  }
}
