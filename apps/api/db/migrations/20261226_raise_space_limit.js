export async function up(knex) {
  await knex.schema.alterTable('users', (table) => {
    table.integer('max_spaces').notNullable().defaultTo(10).alter();
  });
  await knex('users').where('max_spaces', 3).update({ max_spaces: 10 });
}

export async function down(knex) {
  await knex.schema.alterTable('users', (table) => {
    table.integer('max_spaces').notNullable().defaultTo(3).alter();
  });
}
