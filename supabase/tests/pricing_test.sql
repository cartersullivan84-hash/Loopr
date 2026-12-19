-- Pricing checks. Each row must say ok. Run: psql -f supabase/tests/pricing_test.sql
select case when got = want then 'ok' else 'FAIL' end as result, label, got, want from (values
  ('Seven Bridges 18 single weekday',    (caddie_price(129,18,'single',false,false)).rate, 64.50),
  ('Belmont 18 hits $48 minimum',        (caddie_price(31,18,'single',false,false)).rate, 48.00),
  ('Belmont 9 hits $30 minimum',         (caddie_price(31,9,'single',false,false)).rate, 30.00),
  ('Seven Bridges 9 = half of 18',       (caddie_price(129,9,'single',false,false)).rate, 32.25),
  ('Belmont double = 48 x 1.67 -> 80.00',(caddie_price(31,18,'double',false,false)).rate, 80.00),
  ('Belmont weekend +15',                (caddie_price(31,18,'single',true,false)).rate, 63.00),
  ('Belmont weekend outing +40',         (caddie_price(31,18,'single',true,true)).rate, 88.00),
  ('Belmont owner 25% of 48',            (caddie_price(31,18,'single',false,false)).owner_cut, 12.00),
  ('Belmont caddie 75% of 48',           (caddie_price(31,18,'single',false,false)).caddie_share, 36.00)
) t(label, got, want);

-- Forecaddie checks (needs the forecaddie migration).
select case when got = want then 'ok' else 'FAIL' end as result, label, got, want from (values
  ('Belmont forecaddie foursome weekday', (loop_price(31,18,'forecaddie','single',4,false,false)).rate, 100.00),
  ('Seven Bridges forecaddie 4 = 32.25 each', (loop_price(129,18,'forecaddie','single',4,false,false)).rate, 129.00),
  ('Belmont forecaddie 2 on Saturday', (loop_price(31,18,'forecaddie','single',2,true,false)).rate, 65.00),
  ('Belmont forecaddie 9 holes, 3 golfers', (loop_price(31,9,'forecaddie','single',3,false,false)).rate, 45.00),
  ('Seven Bridges forecaddie 9, 4 golfers', (loop_price(129,9,'forecaddie','single',4,false,false)).rate, 64.52),
  ('Belmont solo forecaddie = 80% of $48', (loop_price(31,18,'forecaddie','single',1,false,false)).rate, 38.40),
  ('Seven Bridges solo forecaddie = 80% of $64.50', (loop_price(129,18,'forecaddie','single',1,false,false)).rate, 51.60),
  ('Belmont solo forecaddie 9 holes = 80% of $30', (loop_price(31,9,'forecaddie','single',1,false,false)).rate, 24.00),
  ('Caddie path unchanged', (loop_price(31,18,'caddie','single',1,false,false)).rate, 48.00)
) t(label, got, want);
