export async function up(knex) {
  await knex('users').where('max_spaces', '<', 10).update({ max_spaces: 10 });
}

export async function down() {}
