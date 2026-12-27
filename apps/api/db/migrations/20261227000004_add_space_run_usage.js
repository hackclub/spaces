export async function up(knex) {
  await knex.schema.alterTable('space_runs', (table) => {
    table.bigInteger('cpu_ms');
    table.bigInteger('sent_bytes');
    table.bigInteger('received_bytes');
    table.timestamp('checked_at');
    table.integer('checked_by').references('id').inTable('users').onDelete('SET NULL');
  });
}

export async function down(knex) {
  await knex.schema.alterTable('space_runs', (table) => {
    table.dropColumns('cpu_ms', 'sent_bytes', 'received_bytes', 'checked_at', 'checked_by');
  });
}
