-- 修改密碼：資料庫對外只開放讀取（網站與即時同步照常），所有修改都經過伺服器驗證密碼後，用 service role 寫入。
-- 還沒設定密碼的網站一樣能修改（伺服器直接放行），只是不能再繞過伺服器直接寫資料庫。
do $$ declare t text; begin
  foreach t in array array['days','items','checks','notes','trip','expenses'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists open_all on %I', t);
    execute format('drop policy if exists read_all on %I', t);
    execute format('create policy read_all on %I for select to anon, authenticated using (true)', t);
    execute format('revoke insert, update, delete on %I from anon, authenticated', t);
    execute format('grant select on %I to anon, authenticated', t);
  end loop;
end $$;
notify pgrst, 'reload schema';
