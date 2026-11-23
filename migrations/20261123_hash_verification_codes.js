export async function up(knex) {
  if (!(await knex.schema.hasColumn('verification_codes', 'code_hash'))) {
    await knex.schema.alterTable('verification_codes', (table) => {
      table.string('code_hash', 64);
    });
  }
  await knex.schema.alterTable('verification_codes', (table) => {
    table.string('airtable_record_id').nullable().alter();
  });
}

export async function down(knex) {
  await knex('verification_codes').whereNull('airtable_record_id').delete();
  await knex.schema.alterTable('verification_codes', (table) => {
    table.string('airtable_record_id').notNullable().alter();
    table.dropColumn('code_hash');
  });
}
