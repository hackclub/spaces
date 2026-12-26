export async function up(knex) {
  await knex.raw(String.raw`
    update admin_actions
    set details = jsonb_set(details, '{search}', to_jsonb(regexp_replace(details->>'search', '\S*@\S*', '[email]', 'g')))
    where action like 'mcp.%' and details->>'search' like '%@%'
  `);
}

export async function down() {}
