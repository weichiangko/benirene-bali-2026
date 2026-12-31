-- 雨備：平常不顯示、打開雨天安排才出現的備案地點。
-- null＝一般的站；'auto'＝雨備，取代同一天時段重疊最多的那一站；其他＝雨備，取代這個項目 id
alter table items add column if not exists backup_for text;
notify pgrst, 'reload schema';
