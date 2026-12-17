-- 網站密碼也能保護瀏覽：資料表不再對外開放讀取。網站與 AI 都經過伺服器讀（/api/auth?op=data、MCP），
-- 伺服器確認看得到（沒打開「看網站也要密碼」，或輸入過密碼）才回傳。附件空間（files bucket）由 setup-db 改成私人。
do $$ declare t text; begin
  foreach t in array array['days','items','checks','notes','trip','expenses','history'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists read_all on %I', t);
    execute format('drop policy if exists open_all on %I', t);
    execute format('revoke select, insert, update, delete on %I from anon, authenticated', t);
  end loop;
end $$;

-- 即時同步：前端收不到資料表的變更了，改成只廣播「有東西改了」（不含內容），網站收到後再向伺服器讀
create or replace function notify_trip_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform realtime.send(jsonb_build_object('t', tg_table_name), 'change', 'trip-changes', false);
  exception when others then null; -- 舊的 Supabase 沒有 realtime.send：網站會定期重新讀取
  end;
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['days','items','checks','notes','trip','expenses'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop trigger if exists %I_broadcast on %I', t, t);
    execute format('create trigger %I_broadcast after insert or update or delete on %I for each statement execute function notify_trip_change()', t, t);
  end loop;
end $$;
notify pgrst, 'reload schema';
