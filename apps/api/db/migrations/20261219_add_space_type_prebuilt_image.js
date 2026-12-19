export async function up(knex) {
  if (!(await knex.schema.hasColumn('space_type_settings', 'prebuilt_image'))) {
    await knex.schema.alterTable('space_type_settings', (table) => {
      table.boolean('prebuilt_image');
    });
  }
  await knex.schema.alterTable('space_type_settings', (table) => {
    table.boolean('beta').nullable().alter();
  });
}

export async function down(knex) {
  await knex('space_type_settings').whereNull('beta').delete();
  await knex.schema.alterTable('space_type_settings', (table) => {
    table.boolean('beta').notNullable().alter();
  });
  if (await knex.schema.hasColumn('space_type_settings', 'prebuilt_image')) {
    await knex.schema.alterTable('space_type_settings', (table) => {
      table.dropColumn('prebuilt_image');
    });
  }
}
