export async function up(knex) {
  if (!(await knex.schema.hasColumn('users', 'slack_id'))) {
    await knex.schema.alterTable('users', (table) => {
      table.string('slack_id', 32);
      table.string('slack_display_name', 120);
      table.text('slack_avatar_url');
      table.timestamp('slack_synced_at');
    });
  }
}

export async function down(knex) {
  if (await knex.schema.hasColumn('users', 'slack_id')) {
    await knex.schema.alterTable('users', (table) => {
      table.dropColumn('slack_id');
      table.dropColumn('slack_display_name');
      table.dropColumn('slack_avatar_url');
      table.dropColumn('slack_synced_at');
    });
  }
}
