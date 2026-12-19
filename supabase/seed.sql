-- Courses and green fees from the prototype (weekday 18 holes; some estimated, re-check before launch).
insert into courses (name, town, green_fee_18, fee_source) values
  ('Willowcrest', 'Oak Brook', 95, 'estimate'),
  ('Mistwood', 'Romeoville', 65, 'course site'),
  ('Bolingbrook', 'Bolingbrook', 90, 'course site, 2024'),
  ('Seven Bridges', 'Woodridge', 129, 'estimate'),
  ('Highlands of Elgin', 'Elgin', 44, 'resident rate'),
  ('Belmont', 'Downers Grove', 31, 'course site'),
  ('Oak Brook', 'Oak Brook', 57, 'course site'),
  ('Arrowhead', 'Wheaton', 68, 'course site');

-- Approximate map positions for the course map.
update courses set lat = v.lat, lng = v.lng from (values
  ('Willowcrest', 41.846, -87.951), ('Mistwood', 41.637, -88.107), ('Bolingbrook', 41.676, -88.096),
  ('Seven Bridges', 41.748, -88.058), ('Highlands of Elgin', 42.058, -88.330), ('Belmont', 41.801, -88.005),
  ('Oak Brook', 41.829, -87.962), ('Arrowhead', 41.844, -88.148)
) v(name, lat, lng) where courses.name = v.name;
