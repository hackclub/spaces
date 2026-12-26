export async function up(knex) {
  if (!(await knex.schema.hasColumn('spaces', 'ticket_login'))) {
    await knex.schema.alterTable('spaces', (table) => table.boolean('ticket_login').notNullable().defaultTo(false));
  }
  if (await knex.schema.hasTable('space_club_shares')) {
    await knex('space_club_shares').whereNull('revoked_at').update({ revoked_at: knex.fn.now() });
  }
}

export async function down(knex) {
  await knex.schema.alterTable('spaces', (table) => table.dropColumn('ticket_login'));
}
