-- Pricing checks (Carter, 2026-12-20: percent of the tee time, no minimums). Each row must say ok.
select case when got = want then 'ok' else 'FAIL' end as result, label, got, want from (values
  ('Seven Bridges single = 73% of 129',          (loop_price(129,18,'caddie','single',1,false,false)).rate, 94.17),
  ('Belmont single = 73% of 31, no minimum',     (loop_price(31,18,'caddie','single',1,false,false)).rate, 22.63),
  ('Seven Bridges double = 110% of 129',         (loop_price(129,18,'caddie','double',2,false,false)).rate, 141.90),
  ('Seven Bridges 9 holes single = 73% of 64.50',(loop_price(129,9,'caddie','single',1,false,false)).rate, 47.09),
  ('Belmont single weekend +15',                 (loop_price(31,18,'caddie','single',1,true,false)).rate, 37.63),
  ('Belmont single weekend outing +40',          (loop_price(31,18,'caddie','single',1,true,true)).rate, 62.63),
  ('Seven Bridges forecaddie 1 golfer = 40%',    (loop_price(129,18,'forecaddie','single',1,false,false)).rate, 51.60),
  ('Seven Bridges forecaddie 2 golfers = 52%',   (loop_price(129,18,'forecaddie','single',2,false,false)).rate, 67.08),
  ('Seven Bridges forecaddie 4 golfers = 76%',   (loop_price(129,18,'forecaddie','single',4,false,false)).rate, 98.04),
  ('Owner 25% of Seven Bridges single',          (loop_price(129,18,'caddie','single',1,false,false)).owner_cut, 23.54),
  ('Caddie 75% of Seven Bridges single',         (loop_price(129,18,'caddie','single',1,false,false)).caddie_share, 70.63)
) t(label, got, want);
