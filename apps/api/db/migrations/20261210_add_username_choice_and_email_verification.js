export async function up(knex) {
  const columns = {
    username_chosen_at: (table) => table.timestamp('username_chosen_at'),
    username_changed_at: (table) => table.timestamp('username_changed_at'),
    email_verified_at: (table) => table.timestamp('email_verified_at'),
  };
  for (const [name, add] of Object.entries(columns)) {
    if (!(await knex.schema.hasColumn('users', name))) {
      await knex.schema.alterTable('users', add);
    }
  }

  await knex.raw('update users set email_verified_at = coalesce(created_at, now()) where email_verified_at is null');

  await knex.raw(`
    update users set username_chosen_at = coalesce(created_at, now())
    where username_chosen_at is null
      and not (
        hackclub_id is not null
        and username ~ '^[a-z0-9]+$'
        and not exists (
          select 1 from logins where logins.user_id = users.id and logins.method in ('email', 'password')
        )
      )
  `);

  await knex.raw(`
    with ranked as (
      select id, row_number() over (partition by lower(username) order by created_at, id) as position
      from users
    )
    update users set username = users.username || '_' || users.id, username_chosen_at = null
    from ranked where ranked.id = users.id and ranked.position > 1
  `);

  await knex.raw('create unique index if not exists users_username_lower_unique on users (lower(username))');

  await knex.raw('alter table users drop constraint if exists users_email_unique');
  await knex.raw(
    'create unique index if not exists users_verified_email_unique on users (email) where email_verified_at is not null',
  );
  await knex.raw('create index if not exists users_email_index on users (email)');

  if (!(await knex.schema.hasTable('reserved_usernames'))) {
    await knex.schema.createTable('reserved_usernames', (table) => {
      table.string('name_lower').primary();
      table.integer('user_id').unsigned().references('id').inTable('users').onDelete('SET NULL');
      table.timestamp('reserved_at').notNullable().defaultTo(knex.fn.now());
    });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('reserved_usernames');
  await knex.raw('drop index if exists users_email_index');
  await knex.raw('drop index if exists users_verified_email_unique');
  await knex.raw('drop index if exists users_username_lower_unique');
  await knex.raw('alter table users add constraint users_email_unique unique (email)');
  for (const name of ['email_verified_at', 'username_changed_at', 'username_chosen_at']) {
    if (await knex.schema.hasColumn('users', name)) {
      await knex.schema.alterTable('users', (table) => table.dropColumn(name));
    }
  }
}
