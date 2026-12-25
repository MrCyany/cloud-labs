import { Hono } from "hono";                          // маршрути
import { bearerAuth } from "hono/bearer-auth";        // перевірка заголовка Authorization: Bearer
import { validator } from "hono/validator";          // перевірка параметрів і тіла
import { object, string, number, boolean, coerce } from "zod";   // опис схем

const PAGE_SIZE = 12;   // «На сторінці» варіанта 21
const MAX_AGE = 0;      // «max-age» варіанта 21

// Схеми тіла POST: поля, типи й межі з опису предметної області.
const Report = object({
  region: string(),
  week_start: string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cases: number().int().min(0).max(1_000_000),
  tests: number().int().min(0).max(5_000_000),
  hospitalized: number().int().min(0).max(100_000),
  confirmed: boolean(),
});
const LabResult = object({
  lab: string(),
  positive: number().int().min(0).max(100_000),
  received_at: string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/),
});

// Схеми параметрів адреси; coerce перетворює рядок на число, default підставляє значення без параметра.
const ListQuery = object({
  region: string(), cases_above: coerce.number(),
  limit: coerce.number().int().min(1).max(100).default(PAGE_SIZE),
  offset: coerce.number().int().min(0).default(0),
});
const StatsQuery = object({ region: string(), month: string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
const LabResultsQuery = object({ lab: string().optional() });

// Перевірка за схемою; на помилку відповідь 400 з назвою першого неправильного поля.
const valid = (target, schema) => validator(target, (value, c) => {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    return c.json({ error: `${issue.path.join(".")}: ${issue.message}` }, 400);
  }
  return result.data;                             // перевірені й перетворені значення для c.req.valid()
});

const app = new Hono();                           // c.env містить прив’язку DB і секрет ADMIN_TOKEN

// Cache-Control на відповідях GET з кодом 200.
app.use("*", async (c, next) => {
  await next();
  if (c.req.method === "GET" && c.res.status === 200) c.res.headers.set("cache-control", `max-age=${MAX_AGE}`);
});
// Кожен POST лише з токеном; без секрету ADMIN_TOKEN запис вимкнено (401).
app.post("/api/*", bearerAuth({ verifyToken: (token, c) => !!c.env.ADMIN_TOKEN && token === c.env.ADMIN_TOKEN }));

// Запит 1: звіти області з кількістю випадків вище заданої, від найдавнішого тижня.
app.get("/api/weekly_reports", valid("query", ListQuery), async (c) => {
  const q = c.req.valid("query");
  const r = await c.env.DB.prepare(
    `SELECT * FROM weekly_reports WHERE region = ? AND cases > ?
     ORDER BY week_start ASC, id ASC LIMIT ? OFFSET ?`
  ).bind(q.region, q.cases_above, q.limit, q.offset).all();   // значення заміщують знаки ? по порядку
  c.header("x-read-count", String(r.meta.rows_read));
  // Повна сторінка означає, що далі можуть бути ще записи.
  return c.json({ items: r.results, next_offset: r.results.length === q.limit ? q.offset + q.limit : null });
});

// Запит 2: частка позитивних тестів в області за місяць = сума cases / сума tests.
// Звіт належить місяцю, у якому починається його тиждень (week_start).
app.get("/api/weekly_reports/stats", valid("query", StatsQuery), async (c) => {
  const q = c.req.valid("query");
  // Від "2026-01-01" включно до першого дня наступного місяця невключно. COALESCE: 0 замість NULL без звітів.
  const row = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(cases), 0) AS cases, COALESCE(SUM(tests), 0) AS tests
     FROM weekly_reports WHERE region = ? AND week_start >= ? || '-01' AND week_start < date(? || '-01', '+1 month')`
  ).bind(q.region, q.month, q.month).first();
  // Без тестів ділити немає на що: частка null.
  const positive_share = row.tests > 0 ? Math.round((row.cases / row.tests) * 10_000) / 10_000 : null;
  return c.json({ ...row, positive_share });
});

// Звіт з :id в адресі або null.
const getReport = (c) => c.env.DB.prepare("SELECT * FROM weekly_reports WHERE id = ?").bind(c.req.param("id")).first();

app.get("/api/weekly_reports/:id", async (c) => {
  const report = await getReport(c);
  return report ? c.json(report) : c.json({ error: "звіту немає" }, 404);
});

// Запит 3: результати звіту, впорядковані за лабораторією; з параметром lab лише однієї лабораторії.
app.get("/api/weekly_reports/:id/lab_results", valid("query", LabResultsQuery), async (c) => {
  if (!(await getReport(c))) return c.json({ error: "звіту немає" }, 404);
  const lab = c.req.valid("query").lab ?? null;
  const r = await c.env.DB.prepare(
    `SELECT * FROM lab_results WHERE report_id = ? AND (? IS NULL OR lab = ?)
     ORDER BY lab ASC, received_at ASC, id ASC`
  ).bind(c.req.param("id"), lab, lab).all();
  return c.json({ items: r.results });
});

// RETURNING * повертає створений рядок разом з id, який призначила база даних.
app.post("/api/weekly_reports", valid("json", Report), async (c) => {
  const b = c.req.valid("json");
  const row = await c.env.DB.prepare(
    `INSERT INTO weekly_reports (region, week_start, cases, tests, hospitalized, confirmed)
     VALUES (?, ?, ?, ?, ?, ?) RETURNING *`
  ).bind(b.region, b.week_start, b.cases, b.tests, b.hospitalized, b.confirmed).first();
  return c.json(row, 201);
});

app.post("/api/weekly_reports/:id/lab_results", valid("json", LabResult), async (c) => {
  if (!(await getReport(c))) return c.json({ error: "звіту немає" }, 404);
  const b = c.req.valid("json");
  const row = await c.env.DB.prepare(
    "INSERT INTO lab_results (report_id, lab, positive, received_at) VALUES (?, ?, ?, ?) RETURNING *"
  ).bind(c.req.param("id"), b.lab, b.positive, b.received_at).first();
  return c.json(row, 201);
});

// Методи, яких в API немає: 405. Невідома адреса: 404 (так відповідає Hono).
app.on(["PUT", "PATCH", "DELETE"], "/api/*", (c) => c.json({ error: "метод не підтримується" }, 405));

export default app;                               // Hono сам є обробником fetch для Cloudflare
