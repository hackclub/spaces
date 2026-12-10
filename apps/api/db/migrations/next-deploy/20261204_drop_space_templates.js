export async function up(knex) {
  await knex.schema.dropTableIfExists('space_templates');
}

export async function down(knex) {
  if (!(await knex.schema.hasTable('space_templates'))) {
    await knex.schema.createTable('space_templates', (table) => {
      table.string('type').primary();
      table.string('source').notNullable();
      table.string('snapshot_id').notNullable();
      table.bigInteger('size_bytes');
      table.string('version');
      table.timestamp('built_at').notNullable().defaultTo(knex.fn.now());
    });
  }
}
