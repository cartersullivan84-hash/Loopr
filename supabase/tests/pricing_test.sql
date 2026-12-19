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
