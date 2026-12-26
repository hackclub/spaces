const SYNC_FUNCTION = 'spaces_sync_renamed_columns';
const SYNC_TRIGGER = 'spaces_sync_renamed_columns';

export async function up(knex) {
  const hasSandboxName = await knex.schema.hasColumn('spaces', 'sandbox_name');
  const hasRunSecret = await knex.schema.hasColumn('spaces', 'run_secret');
  if (!hasSandboxName || !hasRunSecret) {
    await knex.schema.alterTable('spaces', (table) => {
      if (!hasSandboxName) table.string('sandbox_name');
      if (!hasRunSecret) table.string('run_secret');
    });
  }
  await knex.raw(
    'update spaces set sandbox_name = coalesce(sandbox_name, container_id), run_secret = coalesce(run_secret, password)',
  );

  await knex.raw(`
    create or replace function ${SYNC_FUNCTION}() returns trigger as $$
    begin
      if tg_op = 'INSERT' then
        new.sandbox_name := coalesce(new.sandbox_name, new.container_id);
        new.container_id := coalesce(new.container_id, new.sandbox_name);
        new.run_secret := coalesce(new.run_secret, new.password);
        new.password := coalesce(new.password, new.run_secret);
      else
        if new.sandbox_name is distinct from old.sandbox_name then
          new.container_id := new.sandbox_name;
        elsif new.container_id is distinct from old.container_id then
          new.sandbox_name := new.container_id;
        end if;
        if new.run_secret is distinct from old.run_secret then
          new.password := new.run_secret;
        elsif new.password is distinct from old.password then
          new.run_secret := new.password;
        end if;
      end if;
      return new;
    end;
    $$ language plpgsql
  `);
  await knex.raw(`drop trigger if exists ${SYNC_TRIGGER} on spaces`);
  await knex.raw(
    `create trigger ${SYNC_TRIGGER} before insert or update on spaces for each row execute function ${SYNC_FUNCTION}()`,
  );
}

export async function down(knex) {
  await knex.raw(`drop trigger if exists ${SYNC_TRIGGER} on spaces`);
  await knex.raw(`drop function if exists ${SYNC_FUNCTION}()`);
  await knex.schema.alterTable('spaces', (table) => {
    table.dropColumn('sandbox_name');
    table.dropColumn('run_secret');
  });
}
