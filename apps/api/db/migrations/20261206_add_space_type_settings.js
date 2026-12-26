export async function up(knex) {
  if (!(await knex.schema.hasTable('space_type_settings'))) {
    await knex.schema.createTable('space_type_settings', (table) => {
      table.string('type').primary();
      table.boolean('beta').notNullable();
      table.integer('updated_by').unsigned().references('id').inTable('users').onDelete('SET NULL');
      table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('space_type_settings');
}
