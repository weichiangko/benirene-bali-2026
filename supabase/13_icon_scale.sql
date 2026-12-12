-- 網站圖示的圖案大小：1＝原本大小，大於 1 放大（裁掉外圈），小於 1 縮小（外圈用圖片邊緣的顏色補滿）
alter table trip add column if not exists icon_scale real not null default 1;
notify pgrst, 'reload schema';
