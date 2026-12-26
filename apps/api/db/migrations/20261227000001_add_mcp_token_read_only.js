export async function up(knex) {
  await knex.schema.alterTable('mcp_tokens', (table) => {
    table.boolean('read_only').notNullable().defaultTo(false);
  });
}

export async function down(knex) {
  await knex.schema.alterTable('mcp_tokens', (table) => {
    table.dropColumn('read_only');
  });
}
