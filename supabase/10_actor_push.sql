-- 修改紀錄記下「誰、用哪個 AI」：寫入時帶 x-trip-actor 標頭（base64 的 JSON），觸發器存進 history.actor
-- 例：{"via":"mcp","who":"Ben","ai":"Claude"}、{"via":"web","who":"Irene","device":"iPhone","dev":"d-xxxx"}
alter table history add column if not exists actor jsonb;

create or replace function log_change() returns trigger language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; a jsonb; h text;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old) - 'route_geometry' - 'route_sig'; end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new) - 'route_geometry' - 'route_sig'; end if;
  if tg_op = 'UPDATE' and (o - 'updated_at') = (n - 'updated_at') then return new; end if;
  begin
    h := (nullif(current_setting('request.headers', true), '')::jsonb) ->> 'x-trip-actor';
    if h is not null then a := convert_from(decode(h, 'base64'), 'UTF8')::jsonb; end if;
  exception when others then a := null;
  end;
  insert into history(tbl,row_id,op,old,new,actor) values (tg_table_name, coalesce(n->>'id', o->>'id'), tg_op, o, n, a);
  return coalesce(new, old);
end $$;

-- 更新通知（Web Push）：訂閱只給伺服器讀寫（service role），前端完全看不到
create table if not exists push_subs(
  endpoint text primary key,
  sub jsonb not null,
  who text not null default '',
  dev text not null default '',
  device text not null default '',
  created_at timestamptz not null default now(),
  last_ok timestamptz
);
alter table push_subs enable row level security;

-- 伺服器用的設定（VAPID 金鑰等），不開放給前端
create table if not exists app_secrets(k text primary key, v jsonb not null);
alter table app_secrets enable row level security;

-- 通知的發送進度：last_history＝已通知到哪一筆修改；claimed_at＝正在整理一批通知（避免重複發送）
create table if not exists push_state(id text primary key, last_history bigint not null default 0, claimed_at timestamptz);
alter table push_state enable row level security;
insert into push_state(id, last_history) select 'main', coalesce(max(id), 0) from history on conflict (id) do nothing;

notify pgrst, 'reload schema';
