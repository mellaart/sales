import { AUDIT_LOG_SCHEMA } from "./audit-schema";
import { isAuditedMutation, setAuditActor } from "./audit-context";
import { randomUUID } from "node:crypto";
import { Pool, types, type PoolClient, type QueryResultRow } from "pg";

types.setTypeParser(1700, (value) => Number(value));
types.setTypeParser(20, (value) => Number(value));
types.setTypeParser(1082, (value) => value);

let pool: Pool | null = null;
let schemaReady: Promise<void> | null = null;

function getDefaultDatabaseUser() {
  return process.env.PGUSER || process.env.USER || "sales.troublefree.nl";
}

function getPool() {
  if (pool) return pool;

  const connectionString = process.env.DATABASE_URL?.trim();
  pool = connectionString
    ? new Pool({ connectionString })
    : new Pool({
        host: process.env.PGHOST || "/var/run/postgresql",
        database: process.env.PGDATABASE || "sales_troublefree_nl",
        user: getDefaultDatabaseUser(),
        password: process.env.PGPASSWORD || undefined,
      });

  return pool;
}

export function isSelfHostedMode() {
  return !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}

export async function query<T extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []) {
  await ensureLocalSchema();
  return executeQuery<T>(sql, values);
}

export async function queryWithoutSchema<T extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []) {
  return executeQuery<T>(sql, values);
}

async function executeQuery<T extends QueryResultRow>(sql: string, values: unknown[]) {
  if (!isAuditedMutation(sql)) return getPool().query<T>(sql, values);
  return runTransaction(client => client.query<T>(sql, values));
}

export async function withTransaction<T>(callback: (client: PoolClient) => Promise<T>) {
  await ensureLocalSchema();
  return runTransaction(callback);
}

export async function withAdvisoryLock<T>(key: string, callback: (client: PoolClient) => Promise<T>) {
  await ensureLocalSchema();
  const client = await getPool().connect();
  let lockReleased = false;
  try {
    await client.query("select pg_advisory_lock(hashtextextended($1, 0))", [key]);
    try {
      await setAuditActor(client, false);
      return await callback(client);
    } finally {
      await client.query("reset sales.audit_actor");
      const { rows } = await client.query<{ unlocked: boolean }>(
        "select pg_advisory_unlock(hashtextextended($1, 0)) as unlocked", [key],
      );
      lockReleased = rows[0]?.unlocked === true;
    }
  } finally {
    client.release(!lockReleased);
  }
}

async function runTransaction<T>(callback: (client: PoolClient) => Promise<T>) {
  const client = await getPool().connect();

  try {
    await client.query("begin");
    await setAuditActor(client);
    const result = await callback(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function createId() {
  return randomUUID();
}

export async function ensureLocalSchema() {
  if (!isSelfHostedMode()) return;
  if (!schemaReady) {
    schemaReady = (async () => {
      await queryWithoutSchema(`
        create extension if not exists pgcrypto;

        create table if not exists public.profiles (
          id uuid primary key default gen_random_uuid(),
          email text unique,
          password_hash text,
          full_name text,
          job_title text,
          workdays text,
          mobile_phone text,
          employee_relation_id bigint,
          role text not null default 'sales'
            check (role in ('sales', 'support', 'support_plus', 'consultant', 'worldline', 'worldline_consultant', 'manager', 'admin')),
          must_set_password boolean not null default false,
          two_factor_enabled boolean not null default false,
          two_factor_secret text,
          two_factor_enabled_at timestamptz,
          two_factor_last_verified_at timestamptz,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        );

        alter table public.profiles add column if not exists password_hash text;
        alter table public.profiles add column if not exists full_name text;
        alter table public.profiles add column if not exists job_title text;
        alter table public.profiles add column if not exists workdays text;
        alter table public.profiles add column if not exists mobile_phone text;
        alter table public.profiles add column if not exists employee_relation_id bigint;
        alter table public.profiles add column if not exists must_set_password boolean not null default false;
        alter table public.profiles add column if not exists two_factor_enabled boolean not null default false;
        alter table public.profiles add column if not exists two_factor_secret text;
        alter table public.profiles add column if not exists two_factor_enabled_at timestamptz;
        alter table public.profiles add column if not exists two_factor_last_verified_at timestamptz;
        alter table public.profiles add column if not exists updated_at timestamptz not null default now();
        alter table public.profiles drop constraint if exists profiles_role_check;
        alter table public.profiles
          add constraint profiles_role_check
          check (role in ('sales', 'support', 'support_plus', 'consultant', 'worldline', 'worldline_consultant', 'manager', 'admin'));

        create table if not exists public.app_sessions (
          token_hash text primary key,
          user_id uuid not null references public.profiles(id) on delete cascade,
          expires_at timestamptz not null,
          created_at timestamptz not null default now(),
          last_seen_at timestamptz not null default now()
        );

        create index if not exists app_sessions_user_id_idx on public.app_sessions(user_id);
        create index if not exists app_sessions_expires_at_idx on public.app_sessions(expires_at);

        create table if not exists public.app_password_resets (
          user_id uuid primary key references public.profiles(id) on delete cascade,
          token_hash text not null unique,
          password_hash text,
          email text not null,
          expires_at timestamptz not null
        );

        create table if not exists public.app_password_reset_requests (
          email_hash text primary key,
          last_requested_at timestamptz not null,
          window_started_at timestamptz not null,
          attempts integer not null
        );

        create table if not exists public.app_2fa_challenges (
          token_hash text primary key,
          user_id uuid not null references public.profiles(id) on delete cascade,
          mode text not null check (mode in ('setup', 'verify')),
          secret text,
          expires_at timestamptz not null,
          created_at timestamptz not null default now()
        );

        create index if not exists app_2fa_challenges_user_id_idx on public.app_2fa_challenges(user_id);
        create index if not exists app_2fa_challenges_expires_at_idx on public.app_2fa_challenges(expires_at);

        create table if not exists public.app_2fa_recovery_codes (
          user_id uuid not null references public.profiles(id) on delete cascade,
          code_hash text not null,
          created_at timestamptz not null default now(),
          used_at timestamptz,
          primary key (user_id, code_hash)
        );

        create index if not exists app_2fa_recovery_codes_user_id_idx on public.app_2fa_recovery_codes(user_id);

        create table if not exists public.app_trusted_devices (
          token_hash text primary key,
          user_id uuid not null references public.profiles(id) on delete cascade,
          expires_at timestamptz not null,
          created_at timestamptz not null default now(),
          last_used_at timestamptz not null default now()
        );

        create index if not exists app_trusted_devices_user_id_idx on public.app_trusted_devices(user_id);
        create index if not exists app_trusted_devices_expires_at_idx on public.app_trusted_devices(expires_at);

        create table if not exists public.deals (
          id uuid primary key default gen_random_uuid(),
          user_id uuid not null references public.profiles(id) on delete cascade,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now(),
          archived_at timestamptz,
          approval_requested_at timestamptz,
          approval_expires_at timestamptz,
          accepted_at timestamptz,
          accepted_by_name text,
          accepted_by_email text,
          smart_trade_relation_id bigint,
          customer_name text,
          customer_email text,
          quote_title text,
          contact_name text,
          sales_name text,
          valid_until text,
          package_key text,
          package_name text,
          selected_package text,
          total_users integer,
          extra_users integer,
          contract_months integer,
          discount_pct numeric not null default 0,
          include_vat boolean not null default false,
          manual_monthly_adjustment numeric not null default 0,
          manual_implementation_adjustment numeric not null default 0,
          monthly_base numeric,
          monthly_price numeric,
          monthly_total numeric,
          implementation_base numeric,
          implementation_price numeric,
          implementation_total numeric,
          contract_value numeric,
          annual_recurring numeric,
          modules jsonb not null default '[]'::jsonb,
          notes text,
          calculator_inputs jsonb not null default '{}'::jsonb
        );

        create table if not exists public.deal_attachments (
          id uuid primary key,
          deal_id uuid not null references public.deals(id) on delete cascade,
          file_name text not null,
          file_size bigint not null,
          send_with_quote boolean not null default false,
          storage_path text not null,
          created_at timestamptz not null default now()
        );
        create index if not exists deal_attachments_deal_idx on public.deal_attachments(deal_id);


        alter table public.deals add column if not exists updated_at timestamptz not null default now();
        alter table public.deals add column if not exists archived_at timestamptz;
        alter table public.deals add column if not exists approval_requested_at timestamptz;
        alter table public.deals add column if not exists approval_expires_at timestamptz;
        alter table public.deals add column if not exists accepted_at timestamptz;
        alter table public.deals add column if not exists accepted_by_name text;
        alter table public.deals add column if not exists accepted_by_email text;
        alter table public.deals add column if not exists smart_trade_relation_id bigint;
        alter table public.deals add column if not exists customer_name text;
        alter table public.deals add column if not exists customer_email text;
        alter table public.deals add column if not exists quote_title text;
        alter table public.deals add column if not exists contact_name text;
        alter table public.deals add column if not exists sales_name text;
        alter table public.deals add column if not exists valid_until text;
        alter table public.deals add column if not exists package_key text;
        alter table public.deals add column if not exists package_name text;
        alter table public.deals add column if not exists selected_package text;
        alter table public.deals add column if not exists total_users integer;
        alter table public.deals add column if not exists extra_users integer;
        alter table public.deals add column if not exists contract_months integer;
        alter table public.deals add column if not exists discount_pct numeric not null default 0;
        alter table public.deals add column if not exists include_vat boolean not null default false;
        alter table public.deals add column if not exists manual_monthly_adjustment numeric not null default 0;
        alter table public.deals add column if not exists manual_implementation_adjustment numeric not null default 0;
        alter table public.deals add column if not exists monthly_base numeric;
        alter table public.deals add column if not exists monthly_price numeric;
        alter table public.deals add column if not exists monthly_total numeric;
        alter table public.deals add column if not exists implementation_base numeric;
        alter table public.deals add column if not exists implementation_price numeric;
        alter table public.deals add column if not exists implementation_total numeric;
        alter table public.deals add column if not exists contract_value numeric;
        alter table public.deals add column if not exists annual_recurring numeric;
        alter table public.deals add column if not exists modules jsonb not null default '[]'::jsonb;
        alter table public.deals add column if not exists notes text;
        alter table public.deals add column if not exists calculator_inputs jsonb not null default '{}'::jsonb;

        create index if not exists deals_user_id_created_at_idx on public.deals(user_id, created_at desc);
        create index if not exists deals_archived_at_created_at_idx on public.deals(archived_at, created_at desc);
        do $$
        begin
          if exists (
            select 1
            from pg_class index_class
            join pg_index index_definition on index_definition.indexrelid = index_class.oid
            where index_class.relname = 'deals_smart_trade_relation_id_idx'
              and index_definition.indisunique
          ) then
            drop index public.deals_smart_trade_relation_id_idx;
          end if;
        end
        $$;

        create index if not exists deals_smart_trade_relation_id_idx
          on public.deals(smart_trade_relation_id)
          where smart_trade_relation_id is not null;

        create table if not exists public.implementations (
          id uuid primary key default gen_random_uuid(),
          deal_id uuid not null references public.deals(id) on delete restrict,
          customer_name text not null,
          contact_name text,
          quote_title text,
          package_name text,
          implementation_total numeric not null default 0,
          sales_name text,
          created_by uuid references public.profiles(id) on delete set null,
          assigned_consultant_id uuid references public.profiles(id) on delete set null,
          assigned_consultant_name text,
          assigned_consultant_email text,
          assigned_by uuid references public.profiles(id) on delete set null,
          assigned_at timestamptz,
          status text not null default 'new'
            check (status in ('new', 'assigned', 'planned', 'in_progress', 'waiting_customer', 'completed', 'cancelled')),
          notes text,
          progress jsonb not null default '{}'::jsonb,
          implementation_item_progress jsonb not null default '{}'::jsonb,
          implementation_custom_work_items jsonb not null default '{}'::jsonb,
          implementation_customer_work_approvals jsonb not null default '{}'::jsonb,
          implementation_work_item_notes jsonb not null default '{}'::jsonb,
          administration_name text,
          implementation_start_date date,
          planned_go_live_date date,
          actual_go_live_date date,
          financial_package text,
          website_webshop text,
          dns_domain text,
          smart_trade_order_id text,
          smart_trade_order_created_at timestamptz,
          smart_trade_order_pending_at timestamptz,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        );

        alter table public.implementations add column if not exists contact_name text;
        alter table public.implementations add column if not exists quote_title text;
        alter table public.implementations add column if not exists package_name text;
        alter table public.implementations add column if not exists implementation_total numeric not null default 0;
        alter table public.implementations add column if not exists sales_name text;
        alter table public.implementations add column if not exists created_by uuid references public.profiles(id) on delete set null;
        alter table public.implementations add column if not exists assigned_consultant_id uuid references public.profiles(id) on delete set null;
        alter table public.implementations add column if not exists assigned_consultant_name text;
        alter table public.implementations add column if not exists assigned_consultant_email text;
        alter table public.implementations add column if not exists assigned_by uuid references public.profiles(id) on delete set null;
        alter table public.implementations add column if not exists assigned_at timestamptz;
        alter table public.implementations add column if not exists status text not null default 'new';
        alter table public.implementations add column if not exists notes text;
        alter table public.implementations add column if not exists progress jsonb not null default '{}'::jsonb;
        alter table public.implementations add column if not exists implementation_item_progress jsonb not null default '{}'::jsonb;
        alter table public.implementations add column if not exists implementation_custom_work_items jsonb not null default '{}'::jsonb;
        alter table public.implementations add column if not exists implementation_customer_work_approvals jsonb not null default '{}'::jsonb;
        alter table public.implementations add column if not exists implementation_work_item_notes jsonb not null default '{}'::jsonb;
        alter table public.implementations add column if not exists administration_name text;
        alter table public.implementations add column if not exists implementation_start_date date;
        alter table public.implementations add column if not exists planned_go_live_date date;
        alter table public.implementations add column if not exists actual_go_live_date date;
        alter table public.implementations add column if not exists financial_package text;
        alter table public.implementations add column if not exists website_webshop text;
        alter table public.implementations add column if not exists dns_domain text;
        alter table public.implementations add column if not exists smart_trade_order_id text;
        alter table public.implementations add column if not exists smart_trade_order_created_at timestamptz;
        alter table public.implementations add column if not exists smart_trade_order_pending_at timestamptz;
        alter table public.implementations add column if not exists created_at timestamptz not null default now();
        alter table public.implementations add column if not exists updated_at timestamptz not null default now();
        alter table public.implementations drop constraint if exists implementations_deal_id_fkey;
        alter table public.implementations
          add constraint implementations_deal_id_fkey
          foreign key (deal_id) references public.deals(id) on delete restrict;
        alter table public.implementations drop constraint if exists implementations_status_check;
        alter table public.implementations
          add constraint implementations_status_check
          check (status in ('new', 'assigned', 'planned', 'in_progress', 'waiting_customer', 'completed', 'cancelled'));

        create or replace function public.archive_cancelled_implementation_deal()
        returns trigger language plpgsql as $$
        begin
          if new.status = 'cancelled' then
            update public.deals set archived_at = now(), updated_at = now()
            where id = new.deal_id and archived_at is null;
          end if;
          return new;
        end;
        $$;
        drop trigger if exists archive_cancelled_implementation_deal on public.implementations;
        create trigger archive_cancelled_implementation_deal
          after insert or update of status on public.implementations
          for each row execute function public.archive_cancelled_implementation_deal();

        create unique index if not exists implementations_deal_id_idx on public.implementations(deal_id);
        create index if not exists implementations_assigned_consultant_idx
          on public.implementations(assigned_consultant_id, updated_at desc);
        create index if not exists implementations_status_updated_at_idx
          on public.implementations(status, updated_at desc);

        create table if not exists public.deal_asset_creations (
          id uuid primary key default gen_random_uuid(),
          deal_id uuid not null references public.deals(id) on delete cascade,
          plan_key text not null,
          asset_class_id bigint not null,
          asset_name text not null,
          smart_trade_asset_id bigint,
          status text not null default 'pending'
            check (status in ('pending', 'created')),
          created_by uuid references public.profiles(id) on delete set null,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        );

        alter table public.deal_asset_creations add column if not exists plan_key text;
        alter table public.deal_asset_creations add column if not exists asset_class_id bigint;
        alter table public.deal_asset_creations add column if not exists asset_name text;
        alter table public.deal_asset_creations add column if not exists smart_trade_asset_id bigint;
        alter table public.deal_asset_creations add column if not exists status text not null default 'pending';
        alter table public.deal_asset_creations add column if not exists created_by uuid references public.profiles(id) on delete set null;
        alter table public.deal_asset_creations add column if not exists created_at timestamptz not null default now();
        alter table public.deal_asset_creations add column if not exists updated_at timestamptz not null default now();
        create unique index if not exists deal_asset_creations_deal_plan_key_idx
          on public.deal_asset_creations(deal_id, plan_key);
        create index if not exists deal_asset_creations_deal_status_idx
          on public.deal_asset_creations(deal_id, status, created_at desc);

        create table if not exists public.implementation_customer_access (
          id uuid primary key default gen_random_uuid(),
          implementation_id uuid not null unique references public.implementations(id) on delete cascade,
          created_by uuid references public.profiles(id) on delete set null,
          token_version integer not null default 1,
          mobile_phone text,
          sms_verify_id text,
          sms_verify_sent_at timestamptz,
          expires_at timestamptz not null default (now() + interval '365 days'),
          revoked_at timestamptz,
          last_viewed_at timestamptz,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        );

        create index if not exists implementation_customer_access_status_idx
          on public.implementation_customer_access(implementation_id, expires_at, revoked_at);

        alter table public.implementation_customer_access add column if not exists mobile_phone text;
        alter table public.implementation_customer_access add column if not exists sms_verify_id text;
        alter table public.implementation_customer_access add column if not exists sms_verify_sent_at timestamptz;

        create table if not exists public.implementation_portal_trusted_devices (
          token_hash text primary key,
          access_id uuid not null references public.implementation_customer_access(id) on delete cascade,
          expires_at timestamptz not null,
          created_at timestamptz not null default now(),
          last_used_at timestamptz not null default now()
        );

        create index if not exists implementation_portal_trusted_devices_access_idx
          on public.implementation_portal_trusted_devices(access_id, expires_at);

        create table if not exists public.implementation_appointments (
          id uuid primary key default gen_random_uuid(),
          implementation_id uuid not null references public.implementations(id) on delete cascade,
          appointment_date date not null,
          start_time time,
          end_time time,
          appointment_type text not null default 'on_site'
            check (appointment_type in ('on_site', 'remote')),
          title text not null default 'Implementatieafspraak',
          customer_note text,
          work_items jsonb not null default '[]'::jsonb,
          status text not null default 'planned'
            check (status in ('planned', 'sent', 'completed')),
          created_by uuid references public.profiles(id) on delete set null,
          outlook_event_id text,
          outlook_user_id uuid references public.profiles(id) on delete set null,
          outlook_sync_error text,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        );

        alter table public.implementation_appointments add column if not exists work_items jsonb not null default '[]'::jsonb;
        alter table public.implementation_appointments add column if not exists outlook_event_id text;
        alter table public.implementation_appointments add column if not exists outlook_user_id uuid references public.profiles(id) on delete set null;
        alter table public.implementation_appointments add column if not exists outlook_sync_error text;
        alter table public.implementation_appointments
          drop constraint if exists implementation_appointments_status_check;
        alter table public.implementation_appointments
          add constraint implementation_appointments_status_check
          check (status in ('planned', 'sent', 'completed'));

        create index if not exists implementation_appointments_implementation_date_idx
          on public.implementation_appointments(implementation_id, appointment_date, start_time);

        update public.implementations
        set implementation_item_progress = (
          select coalesce(jsonb_object_agg(entry.key, entry.value), '{}'::jsonb)
          from jsonb_each(
            case
              when jsonb_typeof(implementation_item_progress) = 'object'
                then implementation_item_progress
              else '{}'::jsonb
            end
          ) as entry
          where entry.key not like 'base:%'
            and entry.key not like 'work:base:%'
        )
        where exists (
          select 1
          from jsonb_each(
            case
              when jsonb_typeof(implementation_item_progress) = 'object'
                then implementation_item_progress
              else '{}'::jsonb
            end
          ) as entry
          where entry.key like 'base:%'
             or entry.key like 'work:base:%'
        );

        update public.implementations
        set implementation_custom_work_items = (
          select coalesce(jsonb_object_agg(entry.key, entry.value), '{}'::jsonb)
          from jsonb_each(
            case
              when jsonb_typeof(implementation_custom_work_items) = 'object'
                then implementation_custom_work_items
              else '{}'::jsonb
            end
          ) as entry
          where entry.key not like 'base:%'
            and entry.key not like 'work:base:%'
        )
        where exists (
          select 1
          from jsonb_each(
            case
              when jsonb_typeof(implementation_custom_work_items) = 'object'
                then implementation_custom_work_items
              else '{}'::jsonb
            end
          ) as entry
          where entry.key like 'base:%'
             or entry.key like 'work:base:%'
        );

        update public.implementations
        set implementation_customer_work_approvals = (
          select coalesce(jsonb_object_agg(entry.key, entry.value), '{}'::jsonb)
          from jsonb_each(
            case
              when jsonb_typeof(implementation_customer_work_approvals) = 'object'
                then implementation_customer_work_approvals
              else '{}'::jsonb
            end
          ) as entry
          where entry.key not like 'base:%'
            and entry.key not like 'work:base:%'
        )
        where exists (
          select 1
          from jsonb_each(
            case
              when jsonb_typeof(implementation_customer_work_approvals) = 'object'
                then implementation_customer_work_approvals
              else '{}'::jsonb
            end
          ) as entry
          where entry.key like 'base:%'
             or entry.key like 'work:base:%'
        );

        update public.implementation_appointments
        set work_items = (
          select coalesce(jsonb_agg(entry.value order by entry.position), '[]'::jsonb)
          from jsonb_array_elements(
            case
              when jsonb_typeof(work_items) = 'array' then work_items
              else '[]'::jsonb
            end
          ) with ordinality as entry(value, position)
          where coalesce(entry.value ->> 'key', '') not like 'base:%'
            and coalesce(entry.value ->> 'key', '') not like 'work:base:%'
            and lower(coalesce(entry.value ->> 'group', '')) <> 'basisfunctionaliteiten'
        )
        where exists (
          select 1
          from jsonb_array_elements(
            case
              when jsonb_typeof(work_items) = 'array' then work_items
              else '[]'::jsonb
            end
          ) as entry
          where coalesce(entry.value ->> 'key', '') like 'base:%'
             or coalesce(entry.value ->> 'key', '') like 'work:base:%'
             or lower(coalesce(entry.value ->> 'group', '')) = 'basisfunctionaliteiten'
        );

        create table if not exists public.implementation_customer_files (
          id uuid primary key default gen_random_uuid(),
          implementation_id uuid not null references public.implementations(id) on delete cascade,
          category text not null
            check (category in ('branding', 'relations', 'articles')),
          file_name text not null,
          storage_path text not null unique,
          mime_type text,
          file_size bigint not null default 0,
          status text not null default 'received'
            check (status in ('received', 'checked')),
          checked_at timestamptz,
          checked_by uuid references public.profiles(id) on delete set null,
          uploaded_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        );

        create index if not exists implementation_customer_files_implementation_category_idx
          on public.implementation_customer_files(implementation_id, category, uploaded_at desc);

        create table if not exists public.implementation_customer_file_events (
          id uuid primary key default gen_random_uuid(),
          implementation_id uuid not null references public.implementations(id) on delete cascade,
          file_id uuid references public.implementation_customer_files(id) on delete set null,
          category text not null
            check (category in ('branding', 'relations', 'articles')),
          file_name text not null,
          event_type text not null
            check (event_type in ('uploaded', 'deleted', 'checked', 'reopened')),
          actor_type text not null
            check (actor_type in ('customer', 'user')),
          actor_id uuid references public.profiles(id) on delete set null,
          created_at timestamptz not null default now()
        );

        create index if not exists implementation_customer_file_events_implementation_idx
          on public.implementation_customer_file_events(implementation_id, created_at desc);

        create table if not exists public.customer_activity_acknowledgements (
          user_id uuid not null references public.profiles(id) on delete cascade,
          activity_key text not null,
          seen_event_at timestamptz not null,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now(),
          primary key (user_id, activity_key)
        );

        create index if not exists customer_activity_acknowledgements_user_updated_idx
          on public.customer_activity_acknowledgements(user_id, updated_at desc);

        create table if not exists public.customer_intakes (
          id uuid primary key default gen_random_uuid(),
          deal_id uuid not null unique references public.deals(id) on delete cascade,
          created_by uuid not null references public.profiles(id) on delete cascade,
          status text not null default 'open'
            check (status in ('open', 'submitted', 'processed', 'revoked')),
          token_version integer not null default 1,
          recipient_email text,
          form_data jsonb not null default '{}'::jsonb,
          expires_at timestamptz not null default (now() + interval '30 days'),
          submitted_at timestamptz,
          processed_at timestamptz,
          processed_by uuid references public.profiles(id) on delete set null,
          notification_sent_at timestamptz,
          notification_error text,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        );

        alter table public.customer_intakes add column if not exists invitation_sent_at timestamptz;
        alter table public.customer_intakes add column if not exists notification_sent_at timestamptz;
        alter table public.customer_intakes add column if not exists notification_error text;
        alter table public.customer_intakes add column if not exists direct_debit_mandate jsonb;
        alter table public.customer_intakes add column if not exists smart_trade_synced_at timestamptz;
        alter table public.customer_intakes add column if not exists smart_trade_sync_attempted_at timestamptz;
        alter table public.customer_intakes add column if not exists smart_trade_sync_error text;
        alter table public.customer_intakes add column if not exists smart_trade_attachment jsonb;

        create index if not exists customer_intakes_created_by_idx
          on public.customer_intakes(created_by, updated_at desc);
        create index if not exists customer_intakes_status_idx
          on public.customer_intakes(status, expires_at);

        create table if not exists public.deal_approvals (
          id uuid primary key default gen_random_uuid(),
          deal_id uuid not null unique references public.deals(id) on delete cascade,
          created_by uuid references public.profiles(id) on delete set null,
          status text not null default 'open'
            check (status in ('open', 'accepted', 'revoked')),
          token_version integer not null default 1,
          recipient_email text not null,
          contact_name text,
          quote_snapshot jsonb not null default '{}'::jsonb,
          snapshot_hash text not null,
          expires_at timestamptz not null default (now() + interval '30 days'),
          drafted_at timestamptz,
          accepted_at timestamptz,
          accepted_by_name text,
          accepted_by_email text,
          accepted_ip text,
          accepted_user_agent text,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        );

        create index if not exists deal_approvals_status_expires_at_idx
          on public.deal_approvals(status, expires_at);
        create index if not exists deal_approvals_created_by_idx
          on public.deal_approvals(created_by, updated_at desc);

        update public.customer_intakes ci
        set direct_debit_mandate = ci.direct_debit_mandate || jsonb_build_object(
              'mandateReference', 'R002499D001',
              'previousMandateReference', ci.direct_debit_mandate->>'mandateReference',
              'mandateReferenceCorrectedAt', now()
            ),
            updated_at = now()
        from public.deals d
        where d.id = ci.deal_id
          and d.id = '403df0b0-1177-4dfb-a2cb-7d07bb62de2e'
          and ci.direct_debit_mandate is not null
          and ci.direct_debit_mandate->>'mandateReference' = 'STC640995A0732483C8579FA664FC05611';

        create table if not exists public.outlook_connections (
          user_id uuid primary key references public.profiles(id) on delete cascade,
          refresh_token_encrypted text not null,
          scope text,
          connected_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        );

        create table if not exists public.outlook_oauth_states (
          state_hash text primary key,
          user_id uuid not null references public.profiles(id) on delete cascade,
          return_to text not null default '/',
          expires_at timestamptz not null,
          created_at timestamptz not null default now()
        );

        create index if not exists outlook_oauth_states_expires_at_idx
          on public.outlook_oauth_states(expires_at);

        create table if not exists public.worldline_projects (
          id uuid primary key default gen_random_uuid(),
          relation_id text not null,
          relation_name text not null,
          relation_email text,
          debtor_number text,
          status text not null default 'concept'
            check (status in ('concept', 'waiting_customer', 'checking', 'complete', 'submitted')),
          agreement_fields jsonb not null default '{}'::jsonb,
          created_by uuid not null references public.profiles(id) on delete cascade,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now(),
          archived_at timestamptz
        );

        alter table public.worldline_projects add column if not exists archived_at timestamptz;

        create table if not exists public.worldline_return_pin_forms (
          id uuid primary key default gen_random_uuid(),
          project_id uuid not null references public.worldline_projects(id) on delete cascade,
          version integer not null default 1,
          status text not null default 'open'
            check (status in ('open', 'accepted', 'revoked')),
          token_version integer not null default 1,
          form_data jsonb not null default '{}'::jsonb,
          acceptance_version text not null,
          expires_at timestamptz not null default (now() + interval '30 days'),
          accepted_at timestamptz,
          accepted_by_name text,
          accepted_by_function text,
          accepted_place text,
          accepted_ip text,
          accepted_user_agent text,
          evidence_hash text,
          created_by uuid not null references public.profiles(id) on delete cascade,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now(),
          unique (project_id, version)
        );

        alter table public.worldline_return_pin_forms add column if not exists mobile_phone text;
        alter table public.worldline_return_pin_forms add column if not exists sms_verify_id text;
        alter table public.worldline_return_pin_forms add column if not exists sms_verify_sent_at timestamptz;

        create index if not exists worldline_return_pin_forms_project_version_idx
          on public.worldline_return_pin_forms(project_id, version desc);
        create index if not exists worldline_return_pin_forms_status_expires_idx
          on public.worldline_return_pin_forms(status, expires_at);

        create table if not exists public.worldline_documents (
          id uuid primary key default gen_random_uuid(),
          project_id uuid not null references public.worldline_projects(id) on delete cascade,
          document_type text not null
            check (document_type in ('kvk', 'agreement', 'identity', 'bank_statement', 'refund', 'ubo')),
          file_name text not null,
          storage_path text not null,
          mime_type text,
          file_size bigint,
          version integer not null default 1,
          check_status text not null default 'uploaded'
            check (check_status in ('missing', 'uploaded', 'checking', 'approved', 'rejected')),
          check_result jsonb not null default '{}'::jsonb,
          uploaded_by uuid not null references public.profiles(id) on delete cascade,
          uploaded_at timestamptz not null default now()
        );

        alter table public.worldline_documents
          drop constraint if exists worldline_documents_document_type_check;
        alter table public.worldline_documents
          drop constraint if exists worldline_documents_type_check;
        alter table public.worldline_documents
          add constraint worldline_documents_type_check
          check (document_type in ('kvk', 'agreement', 'identity', 'bank_statement', 'refund', 'ubo'));

        create index if not exists worldline_projects_relation_idx
          on public.worldline_projects(relation_id, updated_at desc);
        create index if not exists worldline_projects_created_by_idx
          on public.worldline_projects(created_by, updated_at desc);
        create index if not exists worldline_projects_archived_at_updated_at_idx
          on public.worldline_projects(archived_at, updated_at desc);
        create index if not exists worldline_documents_project_idx
          on public.worldline_documents(project_id, document_type, version desc);

        create table if not exists public.app_settings (
          key text primary key,
          payload jsonb not null default '{}'::jsonb,
          updated_at timestamptz not null default now()
        );
      `);
      await queryWithoutSchema(AUDIT_LOG_SCHEMA);
    })().catch((error) => {
      // A temporary database outage must not poison every subsequent request.
      // Reset on the shared promise so concurrent callers cannot clear a later retry.
      schemaReady = null;
      throw error;
    });
  }

  await schemaReady;
}
