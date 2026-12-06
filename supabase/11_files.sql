-- 憑證與文件（PDF／截圖）：附在行程項目、待辦與旅費上。每筆 {title, url, type, bytes, note}
-- 檔案放在 Storage 的 files bucket（第一次上傳時由伺服器自動建立）
alter table items add column if not exists files jsonb not null default '[]';
alter table checks add column if not exists files jsonb not null default '[]';
alter table expenses add column if not exists files jsonb not null default '[]';
notify pgrst, 'reload schema';
