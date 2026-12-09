export async function up(knex) {
  if (!(await knex.schema.hasTable('event_access_endings'))) {
    await knex.schema.createTable('event_access_endings', (table) => {
      table.integer('user_id').unsigned().primary().references('id').inTable('users').onDelete('CASCADE');
      table.string('event_name');
      table.timestamp('ended_at').notNullable();
      table.timestamp('delete_after').notNullable();
      table.timestamp('spaces_stopped_at');
      table.timestamp('notice_sent_at');
      table.string('notice_record_id');
      table.string('claim_token_hash').unique();
      table.timestamp('claim_expires_at');
      table.timestamp('claimed_at');
      table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
      table.index('delete_after');
    });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('event_access_endings');
}
