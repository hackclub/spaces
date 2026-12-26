export async function up(knex) {
  if (!(await knex.schema.hasTable('space_measurements'))) {
    await knex.schema.createTable('space_measurements', (table) => {
      table.increments('id').primary();
      table.string('kind', 16).notNullable();
      table.string('type').notNullable();
      table.string('region', 16).notNullable();
      table.string('country', 2);
      table.integer('value_ms').notNullable();
      table.boolean('ok');
      table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
      table.index(['kind', 'created_at']);
    });
  }
  if (!(await knex.schema.hasColumn('space_runs', 'country'))) {
    await knex.schema.alterTable('space_runs', (table) => {
      table.string('country', 2);
    });
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('space_runs', 'country')) {
    await knex.schema.alterTable('space_runs', (table) => {
      table.dropColumn('country');
    });
  }
  await knex.schema.dropTableIfExists('space_measurements');
}
