-- Throwaway database only. Loaded after dealer_team_management_fixture.sql.
-- Live auth.users also has invited_at; the base fixture leaves it out.
alter table auth.users add column if not exists invited_at timestamptz;
