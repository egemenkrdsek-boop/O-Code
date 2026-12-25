-- ============================================================================
-- O Code — Strict Zero Data Retention (ZDR) Database Migration
-- ============================================================================
--
-- This migration enforces Zero Data Retention at the PostgreSQL layer:
--
--   1. ZERO user-data tables exist. No prompts, source code, chat history,
--      telemetry, analytics, IP addresses, machine IDs, crash dumps, or PII.
--   2. The ONLY table in `public` is `public.release_channels`, which stores
--      exclusively public, non-user release metadata (platform, version string,
--      installer download URL, public SHA-256 hash, release notes URL).
--   3. Row-Level Security is enabled on `public.release_channels`:
--      SELECT is public read-only; INSERT/UPDATE/DELETE are denied to all
--      client roles (`anon`, `authenticated`).
--   4. `public.verify_zdr_compliance()` returns machine-readable JSONB proof
--      that zero user-data tables, zero telemetry tables, and zero PII columns
--      exist in `public`.
--   5. `public.enforce_zdr_schema_guard()` is attached as an event trigger to
--      block accidental creation of any additional table in `public` and block
--      PII/user-data columns from ever being added to `release_channels`.
--
-- Note: This migration is intentionally deterministic and contains no user,
-- client, session, or telemetry records.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Public read-only release metadata table (strictly non-user data)
-- ----------------------------------------------------------------------------
create table if not exists public.release_channels (
    id text primary key,
    channel text not null default 'stable' check (channel in ('stable', 'insider', 'beta')),
    platform text not null check (platform in ('win32-x64', 'darwin-arm64', 'darwin-x64', 'linux-x64')),
    version text not null check (version ~ '^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$'),
    product_version text not null check (product_version ~ '^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$'),
    download_url text not null check (download_url ~ '^https://'),
    sha256hash text not null default '' check (sha256hash = '' or sha256hash ~ '^[0-9a-fA-F]{64}$'),
    release_notes_url text not null default '' check (release_notes_url = '' or release_notes_url ~ '^https://'),
    is_active boolean not null default true,
    published_at timestamptz not null default now(),
    constraint release_channels_id_format check (id ~ '^[a-z0-9][a-z0-9._-]{0,63}$')
);

comment on table public.release_channels is
    'Strictly public release metadata only (no user data, no client rows, no telemetry, no PII).';

-- Defense-in-depth: remove all client privileges, then grant SELECT only.
revoke all on table public.release_channels from public, anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.release_channels from public, anon, authenticated;
grant select on table public.release_channels to anon, authenticated;

-- Default-deny future table privileges for API client roles.
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;

-- Enable and force Row-Level Security.
alter table public.release_channels enable row level security;
alter table public.release_channels force row level security;

-- Public read-only policy; there are intentionally NO write policies.
drop policy if exists "release_channels_public_read" on public.release_channels;
create policy "release_channels_public_read"
    on public.release_channels
    for select
    to anon, authenticated
    using (is_active = true);

-- Explicit deny policies document and enforce that clients can never write.
drop policy if exists "release_channels_deny_insert" on public.release_channels;
create policy "release_channels_deny_insert"
    on public.release_channels
    as restrictive
    for insert
    to anon, authenticated
    with check (false);

drop policy if exists "release_channels_deny_update" on public.release_channels;
create policy "release_channels_deny_update"
    on public.release_channels
    as restrictive
    for update
    to anon, authenticated
    using (false)
    with check (false);

drop policy if exists "release_channels_deny_delete" on public.release_channels;
create policy "release_channels_deny_delete"
    on public.release_channels
    as restrictive
    for delete
    to anon, authenticated
    using (false);

-- ----------------------------------------------------------------------------
-- 2. Machine-verifiable Zero Data Retention compliance function
-- ----------------------------------------------------------------------------
create or replace function public.verify_zdr_compliance()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
    v_user_data_tables_count integer := 0;
    v_telemetry_tables_count integer := 0;
    v_pii_columns_detected integer := 0;
    v_release_metadata_tables_count integer := 0;
begin
    -- Any public base table other than public.release_channels is treated as
    -- a user-data table violation under strict Zero Data Retention.
    select count(*)::integer
    into v_user_data_tables_count
    from information_schema.tables t
    where t.table_schema = 'public'
      and t.table_type = 'BASE TABLE'
      and t.table_name <> 'release_channels';

    -- Detect telemetry, analytics, tracking, logging, prompt, chat, user,
    -- account, device, client, IP, crash, or session tables in public.
    select count(*)::integer
    into v_telemetry_tables_count
    from information_schema.tables t
    where t.table_schema = 'public'
      and t.table_type = 'BASE TABLE'
      and t.table_name ~* '(telemetry|analytics|tracking|event|metric|log|crash|usage|prompt|chat|message|conversation|session|user|account|device|machine|client|ip)';

    -- Detect PII or user-content columns across all public base tables.
    select count(*)::integer
    into v_pii_columns_detected
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema
     and t.table_name = c.table_name
    where c.table_schema = 'public'
      and t.table_type = 'BASE TABLE'
      and c.column_name ~* '(e?mail|ip_addr|ip_address|remote_addr|user_agent|machine_id|device_id|client_id|user_id|account_id|phone|address|prompt|code|content|message|chat|history|fingerprint|cookie|session_id)';

    select count(*)::integer
    into v_release_metadata_tables_count
    from information_schema.tables t
    where t.table_schema = 'public'
      and t.table_type = 'BASE TABLE'
      and t.table_name = 'release_channels';

    return jsonb_build_object(
        'policy', 'strict-zero-data-retention',
        'user_data_tables_count', v_user_data_tables_count,
        'telemetry_tables_count', v_telemetry_tables_count,
        'pii_columns_detected', v_pii_columns_detected,
        'compliant', (v_user_data_tables_count = 0 and v_telemetry_tables_count = 0 and v_pii_columns_detected = 0),
        'release_metadata_tables_count', v_release_metadata_tables_count,
        'allowed_public_tables', jsonb_build_array('public.release_channels'),
        'checked_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    );
end;
$$;

comment on function public.verify_zdr_compliance() is
    'Returns machine-readable JSONB proof of strict Zero Data Retention compliance.';

revoke all on function public.verify_zdr_compliance() from public;
grant execute on function public.verify_zdr_compliance() to anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. ZDR schema guardrail (event trigger)
-- ----------------------------------------------------------------------------
-- Prevents accidental creation of any additional telemetry/logging/tracking or
-- user-data table in `public` and prevents PII columns from being added to the
-- sole allowed release metadata table.
create or replace function public.enforce_zdr_schema_guard()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
    ddl_record record;
    v_allowed_table_oid oid;
    v_forbidden_columns integer := 0;
begin
    v_allowed_table_oid := coalesce(to_regclass('public.release_channels')::oid, 0::oid);

    for ddl_record in
        select command_tag, schema_name, object_identity, objid
        from pg_event_trigger_ddl_commands()
    loop
        if ddl_record.schema_name is distinct from 'public' then
            continue;
        end if;

        if ddl_record.command_tag = 'CREATE TABLE' then
            if ddl_record.objid is distinct from v_allowed_table_oid then
                raise exception using
                    errcode = 'P0001',
                    message = format(
                        'ZDR violation: creating table %s is blocked by strict-zero-data-retention policy',
                        ddl_record.object_identity
                    ),
                    hint = 'Zero Data Retention allows only public.release_channels for public release metadata.';
            end if;
        elsif ddl_record.command_tag = 'ALTER TABLE' then
            select count(*)::integer
            into v_forbidden_columns
            from information_schema.columns c
            where c.table_schema = 'public'
              and c.table_name = 'release_channels'
              and c.column_name ~* '(e?mail|ip_addr|ip_address|remote_addr|user_agent|machine_id|device_id|client_id|user_id|account_id|phone|address|prompt|code|content|message|chat|history|fingerprint|cookie|session_id)';

            if v_forbidden_columns > 0 then
                raise exception using
                    errcode = 'P0001',
                    message = 'ZDR violation: PII or user-data columns are forbidden in public.release_channels',
                    hint = 'Strict Zero Data Retention permits only public release version metadata columns.';
            end if;
        end if;
    end loop;
end;
$$;

comment on function public.enforce_zdr_schema_guard() is
    'Event trigger guardrail blocking creation of user-data, telemetry, or tracking tables in public.';

drop event trigger if exists trg_enforce_zdr_schema_guard;
create event trigger trg_enforce_zdr_schema_guard
    on ddl_command_end
    when tag in ('CREATE TABLE', 'ALTER TABLE')
    execute function public.enforce_zdr_schema_guard();

commit;
