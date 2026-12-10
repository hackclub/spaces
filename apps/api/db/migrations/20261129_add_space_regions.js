export async function up(knex) {
  if (!(await knex.schema.hasColumn('spaces', 'region'))) {
    await knex.schema.alterTable('spaces', (table) => table.string('region', 8).notNullable().defaultTo('arn1'));
  }

  if (!(await knex.schema.hasTable('space_type_templates'))) {
    await knex.schema.createTable('space_type_templates', (table) => {
      table.string('type').notNullable();
      table.string('region', 8).notNullable();
      table.string('source').notNullable();
      table.string('snapshot_id').notNullable();
      table.bigInteger('size_bytes');
      table.string('version');
      table.timestamp('built_at').notNullable().defaultTo(knex.fn.now());
      table.primary(['type', 'region']);
    });

    if (await knex.schema.hasTable('space_templates')) {
      await knex.raw(
        `insert into space_type_templates (type, region, source, snapshot_id, size_bytes, version, built_at)
         select type, 'arn1', source, snapshot_id, size_bytes, version, built_at from space_templates`,
      );
    }
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('space_type_templates');
  if (await knex.schema.hasColumn('spaces', 'region')) {
    await knex.schema.alterTable('spaces', (table) => table.dropColumn('region'));
  }
}
