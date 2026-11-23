export async function up(knex) {
  if (await knex.schema.hasColumn('users', 'authorization')) {
    await knex.schema.alterTable('users', (table) => table.dropColumn('authorization'));
  }
  if (await knex.schema.hasColumn('spaces', 'volume_path')) {
    await knex.schema.alterTable('spaces', (table) => table.dropColumn('volume_path'));
  }
  await knex.schema.dropTableIfExists('playground_visits');
}

export async function down(knex) {
  if (!(await knex.schema.hasTable('playground_visits'))) {
    await knex.schema.createTable('playground_visits', (table) => {
      table.increments('id').primary();
      table.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE').index();
      table.string('tool');
      table.timestamp('created_at').notNullable().defaultTo(knex.fn.now()).index();
    });
  }
  if (!(await knex.schema.hasColumn('spaces', 'volume_path'))) {
    await knex.schema.alterTable('spaces', (table) => table.string('volume_path'));
  }
  if (!(await knex.schema.hasColumn('users', 'authorization'))) {
    await knex.schema.alterTable('users', (table) => table.string('authorization'));
  }
}
