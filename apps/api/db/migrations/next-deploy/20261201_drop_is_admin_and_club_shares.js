export async function up(knex) {
  if (await knex.schema.hasColumn('users', 'is_admin')) {
    await knex.schema.alterTable('users', (table) => table.dropColumn('is_admin'));
  }
  await knex.schema.dropTableIfExists('space_club_shares');
}

export async function down(knex) {
  if (!(await knex.schema.hasColumn('users', 'is_admin'))) {
    await knex.schema.alterTable('users', (table) => table.boolean('is_admin').defaultTo(false));
  }
  if (!(await knex.schema.hasTable('space_club_shares'))) {
    await knex.schema.createTable('space_club_shares', (table) => {
      table.increments('id').primary();
      table.integer('space_id').unsigned().references('id').inTable('spaces').onDelete('CASCADE');
      table.integer('club_id').unsigned().references('id').inTable('clubs').onDelete('CASCADE');
      table.integer('shared_by_user_id').unsigned().references('id').inTable('users').onDelete('SET NULL');
      table.string('permission').defaultTo('read');
      table.timestamp('revoked_at');
      table.timestamps(true, true);
    });
  }
}
