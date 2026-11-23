const SYNC_FUNCTION = 'spaces_sync_renamed_columns';
const SYNC_TRIGGER = 'spaces_sync_renamed_columns';
const OLD_COLUMNS = ['container_id', 'password', 'image', 'port'];

export async function up(knex) {
  await knex.raw(`drop trigger if exists ${SYNC_TRIGGER} on spaces`);
  await knex.raw(`drop function if exists ${SYNC_FUNCTION}()`);
  for (const column of OLD_COLUMNS) {
    if (await knex.schema.hasColumn('spaces', column)) {
      await knex.schema.alterTable('spaces', (table) => table.dropColumn(column));
    }
  }
}

export async function down(knex) {
  await knex.schema.alterTable('spaces', (table) => {
    table.string('container_id');
    table.string('password');
    table.string('image');
    table.integer('port');
  });
  await knex.raw('update spaces set container_id = sandbox_name, password = run_secret');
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
  await knex.raw(
    `create trigger ${SYNC_TRIGGER} before insert or update on spaces for each row execute function ${SYNC_FUNCTION}()`,
  );
}
