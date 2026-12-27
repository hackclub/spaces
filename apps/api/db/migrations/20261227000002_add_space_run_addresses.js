export async function up(knex) {
  await knex.schema.alterTable('space_runs', (table) => {
    table.dropForeign('space_id');
    table.string('hostname');
    table.string('sandbox_name');
    table.index('hostname');
  });

  await knex.schema.createTable('deleted_spaces', (table) => {
    table.integer('space_id').primary();
    table.integer('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.string('type');
    table.string('name');
    table.string('sandbox_name');
    table.timestamp('created_at');
    table.timestamp('deleted_at').notNullable().defaultTo(knex.fn.now());
    table.index('user_id');
  });

  await knex.raw(`
    update space_runs
    set hostname = lower(substring(spaces.access_url from '^https?://(?:[^/@]*@)?([^/:?#]+)')),
        sandbox_name = spaces.sandbox_name
    from spaces
    where spaces.id = space_runs.space_id
      and spaces.access_url is not null
      and space_runs.id = (select max(latest.id) from space_runs latest where latest.space_id = spaces.id)
  `);
}

export async function down(knex) {
  await knex.schema.dropTable('deleted_spaces');
  await knex('space_runs').whereNotIn('space_id', knex('spaces').select('id')).update({ space_id: null });
  await knex.schema.alterTable('space_runs', (table) => {
    table.dropColumns('hostname', 'sandbox_name');
    table.foreign('space_id').references('id').inTable('spaces').onDelete('SET NULL');
  });
}
