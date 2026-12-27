export async function up(knex) {
  await knex.schema.alterTable('users', (table) => {
    table.timestamp('suspended_at');
    table.text('suspended_reason');
    table.integer('suspended_by').references('id').inTable('users').onDelete('SET NULL');
  });

  await knex.schema.createTable('blocked_sign_ins', (table) => {
    table.increments('id').primary();
    table.integer('user_id').unique().references('id').inTable('users').onDelete('SET NULL');
    table.string('label');
    table.string('hackclub_id').index();
    table.string('email_hash', 64).notNullable().index();
    table.text('reason');
    table.integer('blocked_by').references('id').inTable('users').onDelete('SET NULL');
    table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
  });
}

export async function down(knex) {
  await knex.schema.dropTable('blocked_sign_ins');
  await knex.schema.alterTable('users', (table) => {
    table.dropColumns('suspended_at', 'suspended_reason', 'suspended_by');
  });
}
