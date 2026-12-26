export async function up(knex) {
  if (!(await knex.schema.hasTable('event_holds'))) {
    await knex.schema.createTable('event_holds', (table) => {
      table.increments('id').primary();
      table.string('event_id').notNullable().index();
      table.string('token_hash').notNullable().unique();
      table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('event_holds');
}
