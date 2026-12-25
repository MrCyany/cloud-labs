-- Зміна бази ЛР1 для ЛР2: один раз з --local і раз з --remote; повтор дає duplicate column name.
-- uid власника з ID token; лабораторні результати належать власнику звіту. Рядки ЛР1 отримують NULL: власника в них немає.
ALTER TABLE weekly_reports ADD COLUMN owner_uid TEXT;

-- Ролі користувачів: API їх лише читає; модератора додає власник проєкту командою wrangler d1 execute.
CREATE TABLE IF NOT EXISTS roles (
  uid  TEXT PRIMARY KEY,                           -- uid користувача Firebase
  role TEXT NOT NULL                               -- moderator
);
