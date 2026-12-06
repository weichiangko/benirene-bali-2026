-- 旅費：行前區塊的第三個分頁。每筆費用記原幣金額，網站依 trip.budget 的匯率換算成新台幣。
-- amount 留空＝還沒有報價（不估算）；tax：incl＝稅服後、excl＝稅服前、空白＝未確認
-- status：paid＝已付、due＝待付、estimate＝預估
-- day_id 留空＝出發前・整趟（機票、保險、網卡等）
create table if not exists expenses(
  id text primary key default ('e-'||substr(md5(random()::text),1,10)),
  position double precision not null default 0,
  day_id bigint references days(id) on delete set null,
  title text not null default '',
  category text not null default '其他',
  amount numeric,
  currency text not null default 'TWD',
  tax text not null default '' check (tax in ('', 'incl', 'excl')),
  status text not null default 'estimate' check (status in ('paid', 'due', 'estimate')),
  paid_by text not null default '',
  note text not null default '',
  updated_at timestamptz not null default now()
);
create index if not exists expenses_day on expenses(day_id, position);
alter table expenses enable row level security;
drop policy if exists open_all on expenses;
create policy open_all on expenses for all to anon, authenticated using (true) with check (true);
grant select, insert, update, delete on expenses to anon, authenticated;
drop trigger if exists expenses_touch on expenses;
create trigger expenses_touch before update on expenses for each row execute function touch_updated();
drop trigger if exists expenses_log on expenses;
create trigger expenses_log after insert or update or delete on expenses for each row execute function log_change();
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='expenses') then
    alter publication supabase_realtime add table expenses;
  end if;
end $$;

-- 旅費設定：{"rates":{"IDR":0.00196},"rate_date":"2026-12-06","people":2,"surcharge":21}
-- rates：1 單位外幣＝多少新台幣；surcharge：稅服前的金額加計幾 %（留空則不加）
alter table trip add column if not exists budget jsonb not null default '{}';
notify pgrst, 'reload schema';
