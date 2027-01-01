export async function up(knex) {
  await knex.schema.createTable('user_notes', (table) => {
    table.increments('id');
    table.integer('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.integer('space_id');
    table.integer('author_id').references('id').inTable('users').onDelete('SET NULL');
    table.text('text').notNullable();
    table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    table.index(['user_id', 'id']);
  });
}

export async function down(knex) {
  await knex.schema.dropTable('user_notes');
}
