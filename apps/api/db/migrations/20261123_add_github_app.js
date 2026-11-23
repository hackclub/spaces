export async function up(knex) {
  if (!(await knex.schema.hasColumn('users', 'github_refresh_token'))) {
    await knex.schema.alterTable('users', (table) => {
      table.text('github_refresh_token');
      table.timestamp('github_token_expires_at');
      table.timestamp('github_refresh_token_expires_at');
    });
    await knex('users').whereNotNull('github_token').update({ github_token: null });
  }
  if (!(await knex.schema.hasColumn('spaces', 'github_sign_in'))) {
    await knex.schema.alterTable('spaces', (table) => {
      table.boolean('github_sign_in').notNullable().defaultTo(false);
      table.timestamp('github_token_expires_at');
    });
    await knex('spaces').update({ github_sign_in: true });
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('spaces', 'github_sign_in')) {
    await knex.schema.alterTable('spaces', (table) => {
      table.dropColumn('github_sign_in');
      table.dropColumn('github_token_expires_at');
    });
  }
  if (await knex.schema.hasColumn('users', 'github_refresh_token')) {
    await knex.schema.alterTable('users', (table) => {
      table.dropColumn('github_refresh_token');
      table.dropColumn('github_token_expires_at');
      table.dropColumn('github_refresh_token_expires_at');
    });
  }
}
