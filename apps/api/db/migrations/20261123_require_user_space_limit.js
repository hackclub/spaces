export async function up(knex) {
  await knex('users').whereNull('max_spaces').update({ max_spaces: 3 });
  await knex.schema.alterTable('users', (table) => {
    table.integer('max_spaces').notNullable().defaultTo(3).alter();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('users', (table) => {
    table.integer('max_spaces').nullable().defaultTo(3).alter();
  });
}
