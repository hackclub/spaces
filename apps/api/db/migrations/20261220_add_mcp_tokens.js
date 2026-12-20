export async function up(knex) {
  if (!(await knex.schema.hasTable('mcp_tokens'))) {
    await knex.schema.createTable('mcp_tokens', (table) => {
      table.increments('id').primary();
      table.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE').index();
      table.string('name', 100).notNullable();
      table.string('token_hash').notNullable().unique();
      table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
      table.timestamp('expires_at').notNullable();
      table.timestamp('last_used_at');
    });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('mcp_tokens');
}
