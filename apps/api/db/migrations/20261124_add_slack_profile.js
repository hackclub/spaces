const COLUMNS = {
  slack_id: (table) => table.string('slack_id', 32),
  slack_display_name: (table) => table.string('slack_display_name', 120),
  slack_avatar_url: (table) => table.text('slack_avatar_url'),
  slack_synced_at: (table) => table.timestamp('slack_synced_at'),
  slack_lookup_at: (table) => table.timestamp('slack_lookup_at'),
};

export async function up(knex) {
  for (const [name, add] of Object.entries(COLUMNS)) {
    if (!(await knex.schema.hasColumn('users', name))) {
      await knex.schema.alterTable('users', add);
    }
  }
}

export async function down(knex) {
  for (const name of Object.keys(COLUMNS)) {
    if (await knex.schema.hasColumn('users', name)) {
      await knex.schema.alterTable('users', (table) => table.dropColumn(name));
    }
  }
}
