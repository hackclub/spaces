export async function up(knex) {
  await knex.raw(`
    update user_club_memberships m
    set is_primary = false
    where m.is_primary
      and exists (
        select 1 from user_club_memberships newer
        where newer.user_id = m.user_id and newer.is_primary and newer.id > m.id
      )
  `);
  await knex.raw(
    'create unique index if not exists user_club_memberships_one_primary on user_club_memberships (user_id) where is_primary',
  );
}

export async function down(knex) {
  await knex.raw('drop index if exists user_club_memberships_one_primary');
}
