export async function up(knex) {
  await knex('users').whereNotNull('github_token').update({ github_token: null });
}

export async function down() {}
