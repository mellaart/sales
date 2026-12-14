import { AUDIT_ENTITY_LABELS } from "./audit-log";
export const AUDIT_TABLES = Object.keys(AUDIT_ENTITY_LABELS);
export const AUDIT_LOG_SCHEMA = `
create table if not exists public.audit_log (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_name text not null,
  actor_email text,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  entity_label text not null,
  changed_fields text[] not null default '{}',
  changes jsonb not null default '{}'
);
create index if not exists audit_log_created_idx on public.audit_log(created_at desc, id desc);
create index if not exists audit_log_entity_idx on public.audit_log(entity_type, id desc);
create or replace function public.record_audit_change() returns trigger language plpgsql as $$
declare
  old_data jsonb := case when TG_OP = 'INSERT' then '{}'::jsonb else to_jsonb(OLD) end;
  new_data jsonb := case when TG_OP = 'DELETE' then '{}'::jsonb else to_jsonb(NEW) end;
  row_data jsonb := case when TG_OP = 'DELETE' then old_data else new_data end;
  actor jsonb := coalesce(nullif(current_setting('sales.audit_actor', true), ''), '{"name":"Systeem"}')::jsonb;
  fields text[] := '{}';
  details jsonb := '{}';
  field_name text;
  event_action text := lower(TG_OP);
  record_id text;
  record_label text;
begin
  if TG_TABLE_NAME = 'app_sessions' then
    if TG_OP = 'UPDATE' then return NEW; end if;
    record_id := row_data->>'user_id';
    select coalesce(nullif(full_name,''),email,id::text) into record_label from public.profiles where id=record_id::uuid;
    if TG_OP = 'INSERT' then
      event_action := 'login';
      select jsonb_build_object('id',id,'name',coalesce(nullif(full_name,''),email),'email',email) into actor from public.profiles where id=record_id::uuid;
    else event_action := 'session_end'; end if;
  else
    record_id := coalesce(row_data->>'id', row_data->>'key', '');
    record_label := coalesce(nullif(row_data->>'customer_name',''), nullif(row_data->>'quote_title',''), nullif(row_data->>'full_name',''), nullif(row_data->>'file_name',''), row_data->>'key', record_id);
    for field_name in select key from jsonb_object_keys(old_data || new_data) as keys(key) order by key loop
      if field_name = any(array['updated_at','created_at','last_seen_at','two_factor_last_verified_at']) then continue; end if;
      if old_data->field_name is not distinct from new_data->field_name then continue; end if;
      fields := array_append(fields, field_name);
      -- Store values only for this explicit allowlist; never copy free text,
      -- form payloads, credentials, tokens or nested customer documents.
      if field_name = any(array['status','role','customer_name','quote_title','full_name','job_title','employee_relation_id','monthly_total','implementation_total','package_name','assigned_consultant_name','planned_go_live_date','actual_go_live_date','send_with_quote','archived_at','must_set_password','two_factor_enabled']) then
        details := details || jsonb_build_object(field_name,jsonb_build_object('before',old_data->field_name,'after',new_data->field_name));
      end if;
    end loop;
    if TG_OP = 'UPDATE' and cardinality(fields) = 0 then return NEW; end if;
    if TG_TABLE_NAME = 'deals' and TG_OP = 'UPDATE' then
      if old_data->>'archived_at' is null and new_data->>'archived_at' is not null then
        event_action := 'archive';
      elsif old_data->>'archived_at' is not null and new_data->>'archived_at' is null then
        event_action := 'restore';
      end if;
    end if;
  end if;
  insert into public.audit_log(actor_id,actor_name,actor_email,action,entity_type,entity_id,entity_label,changed_fields,changes)
  values (nullif(actor->>'id','')::uuid,coalesce(actor->>'name','Systeem'),actor->>'email',event_action,TG_TABLE_NAME,coalesce(record_id,''),coalesce(record_label,record_id,''),fields,details);
  return case when TG_OP = 'DELETE' then OLD else NEW end;
end;
$$;
do $$
declare target text;
begin
  foreach target in array array[${AUDIT_TABLES.map(table => `'${table}'`).join(",")}] loop
    if not exists (select 1 from pg_trigger where tgrelid = ('public.' || target)::regclass and tgname = 'audit_changes') then
      execute format('create trigger audit_changes after insert or update or delete on public.%I for each row execute function public.record_audit_change()', target);
    end if;
  end loop;
end;
$$;
`;
