export async function up(knex) {
  if (!(await knex.schema.hasColumn('spaces', 'stored_bytes'))) {
    await knex.schema.alterTable('spaces', (table) => {
      table.bigInteger('stored_bytes');
    });
  }
  if (!(await knex.schema.hasColumn('users', 'max_storage_gb'))) {
    await knex.schema.alterTable('users', (table) => {
      table.integer('max_storage_gb').notNullable().defaultTo(30);
    });
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('users', 'max_storage_gb')) {
    await knex.schema.alterTable('users', (table) => {
      table.dropColumn('max_storage_gb');
    });
  }
  if (await knex.schema.hasColumn('spaces', 'stored_bytes')) {
    await knex.schema.alterTable('spaces', (table) => {
      table.dropColumn('stored_bytes');
    });
  }
}
