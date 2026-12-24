export async function up(knex) {
  if (!(await knex.schema.hasTable('app_settings'))) {
    await knex.schema.createTable('app_settings', (table) => {
      table.string('key').primary();
      table.jsonb('value').notNullable();
      table.integer('updated_by').unsigned().references('id').inTable('users').onDelete('SET NULL');
      table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('app_settings');
}
