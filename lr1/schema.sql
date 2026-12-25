-- Повторний запуск видаляє таблиці з даними й створює їх заново; дочірня видаляється першою.
DROP TABLE IF EXISTS lab_results;
DROP TABLE IF EXISTS weekly_reports;

-- Основна сутність «Тижневий звіт».
CREATE TABLE weekly_reports (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,  -- номер запису; призначає база даних
  region       TEXT    NOT NULL,                   -- область
  week_start   TEXT    NOT NULL,                   -- початок тижня, РРРР-ММ-ДД
  cases        INTEGER NOT NULL,                   -- випадків
  tests        INTEGER NOT NULL,                   -- тестів
  hospitalized INTEGER NOT NULL,                   -- госпіталізовано
  confirmed    INTEGER NOT NULL                    -- дані підтверджено: 1 або 0
);

-- Дочірня сутність «Лабораторний результат».
CREATE TABLE lab_results (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id   INTEGER NOT NULL REFERENCES weekly_reports(id),  -- звіт, якому належить результат
  lab         TEXT    NOT NULL,                    -- лабораторія
  positive    INTEGER NOT NULL,                    -- позитивних
  received_at TEXT    NOT NULL                     -- отримано, РРРР-ММ-ДДTгг:хх:ссZ
);

-- Індекс для запиту 1: рядки області вже впорядковані за week_start, умова на cases перевіряється в індексі.
CREATE INDEX weekly_reports_q1 ON weekly_reports (region, week_start, cases);
