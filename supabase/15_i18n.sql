-- 多國語言：每一列的翻譯放在 i18n，格式 {"en":{"<原文指紋>":"譯文"}}（指紋算法見 dist/i18n.js）。
-- 用原文的指紋當鍵：中文改了，舊譯文自動對不上，不會顯示過期的翻譯。照片與附件的文字也放在所屬那一列。
do $$ declare t text; begin
  foreach t in array array['days','items','checks','notes','trip','expenses'] loop
    execute format('alter table %I add column if not exists i18n jsonb not null default ''{}''', t);
  end loop;
end $$;
-- 網站提供的語言（第一個是原文）。只留 zh-Hant 就沒有語言切換，AI 修改時也不必附翻譯
alter table trip add column if not exists languages text[] not null default '{zh-Hant,en}';

-- 只補翻譯（內容沒變）不寫進修改紀錄，也不發通知
create or replace function log_change() returns trigger language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; a jsonb; h text;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old) - 'route_geometry' - 'route_sig'; end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new) - 'route_geometry' - 'route_sig'; end if;
  if tg_op = 'UPDATE' and (o - 'updated_at' - 'i18n') = (n - 'updated_at' - 'i18n') then return new; end if;
  begin
    h := (nullif(current_setting('request.headers', true), '')::jsonb) ->> 'x-trip-actor';
    if h is not null then a := convert_from(decode(h, 'base64'), 'UTF8')::jsonb; end if;
  exception when others then a := null;
  end;
  insert into history(tbl,row_id,op,old,new,actor) values (tg_table_name, coalesce(n->>'id', o->>'id'), tg_op, o, n, a);
  return coalesce(new, old);
end $$;
notify pgrst, 'reload schema';
