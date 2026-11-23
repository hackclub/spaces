export async function up(knex) {
  if (!(await knex.schema.hasColumn('spaces', 'transition'))) {
    await knex.schema.alterTable('spaces', (table) => {
      table.string('transition', 16);
    });
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('spaces', 'transition')) {
    await knex.schema.alterTable('spaces', (table) => {
      table.dropColumn('transition');
    });
  }
}
