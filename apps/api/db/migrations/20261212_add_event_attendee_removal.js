export async function up(knex) {
  if (!(await knex.schema.hasColumn('event_attendees', 'removed_at'))) {
    await knex.schema.alterTable('event_attendees', (table) => {
      table.timestamp('removed_at');
    });
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('event_attendees', 'removed_at')) {
    await knex.schema.alterTable('event_attendees', (table) => {
      table.dropColumn('removed_at');
    });
  }
}
