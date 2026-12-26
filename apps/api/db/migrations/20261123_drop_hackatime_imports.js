export async function up(knex) {
  await knex.schema.dropTableIfExists('hackatime_imports');
}

export async function down(knex) {
  if (await knex.schema.hasTable('hackatime_imports')) return;
  await knex.schema.createTable('hackatime_imports', (table) => {
    table.integer('user_id').unsigned().primary().references('id').inTable('users').onDelete('CASCADE');
    table.string('status').notNullable().defaultTo('pending').index();
    table.text('error');
    table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
  });
}
