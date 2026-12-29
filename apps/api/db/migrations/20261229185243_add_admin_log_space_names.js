export async function up(knex) {
  await knex.schema.alterTable('admin_actions', (table) => {
    table.dropForeign('target_space_id');
    table.dropForeign('target_user_id');
    table.string('target_space_name');
    table.string('target_space_type');
  });

  await knex.raw(`
    update admin_actions
    set target_space_id = (details->>'space_id')::integer
    where target_space_id is null
      and (action = 'space.usage_check' or action like 'mcp.%')
      and details->>'space_id' ~ '^[0-9]{1,9}$'
  `);

  await knex.raw(`
    update admin_actions
    set target_space_name = known.name, target_space_type = known.type
    from (
      select id, name, type from spaces
      union all
      select space_id, name, type from deleted_spaces
    ) known
    where known.id = admin_actions.target_space_id
  `);
}

export async function down(knex) {
  await knex('admin_actions').whereNotIn('target_space_id', knex('spaces').select('id')).update({
    target_space_id: null,
  });
  await knex('admin_actions').whereNotIn('target_user_id', knex('users').select('id')).update({
    target_user_id: null,
  });
  await knex.schema.alterTable('admin_actions', (table) => {
    table.dropColumns('target_space_name', 'target_space_type');
    table.foreign('target_space_id').references('id').inTable('spaces').onDelete('SET NULL');
    table.foreign('target_user_id').references('id').inTable('users').onDelete('SET NULL');
  });
}
