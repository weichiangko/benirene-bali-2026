-- 交通方式加上 walk 步行（沿步行路線）
alter table items drop constraint if exists items_travel_mode_check;
alter table items add constraint items_travel_mode_check check (travel_mode in ('car','walk','boat','plane'));
notify pgrst, 'reload schema';
