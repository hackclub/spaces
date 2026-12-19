export async function up(knex) {
  if (!(await knex.schema.hasColumn('spaces', 'drive_name'))) {
    await knex.schema.alterTable('spaces', (table) => {
      table.string('drive_name');
    });
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('spaces', 'drive_name')) {
    await knex.schema.alterTable('spaces', (table) => {
      table.dropColumn('drive_name');
    });
  }
}
