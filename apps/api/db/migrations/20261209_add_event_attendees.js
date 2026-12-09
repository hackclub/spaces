export async function up(knex) {
  if (!(await knex.schema.hasTable('event_attendees'))) {
    await knex.schema.createTable('event_attendees', (table) => {
      table.string('event_id').notNullable();
      table.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.string('event_name');
      table.timestamp('first_signed_in_at').notNullable().defaultTo(knex.fn.now());
      table.timestamp('last_signed_in_at').notNullable().defaultTo(knex.fn.now());
      table.primary(['event_id', 'user_id']);
      table.index('user_id');
    });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('event_attendees');
}
