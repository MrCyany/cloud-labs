// API епідеміологічного нагляду (Worker на Hono), варіант 21; доступ «власник + модератор», дані в D1 (прив’язка env.DB).
import { Hono } from "hono";                          // маршрути
import { validator } from "hono/validator";          // перевірка параметрів і тіла
import { object, string, number, boolean, coerce, union } from "zod";   // опис схем
import { userFromRequest } from "./auth.js";          // uid з ID token або відповідь 401

const PAGE_SIZE = 12;   // «На сторінці» варіанта 21

// Схеми тіла POST: поля, типи й межі з опису предметної області. owner_uid необов’язковий: значення бере сервер з токена.
const Report = object({
  region: string(),
  week_start: string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cases: number().int().min(0).max(1_000_000),
  tests: number().int().min(0).max(5_000_000),
  hospitalized: number().int().min(0).max(100_000),
  confirmed: boolean(),
  owner_uid: string().optional(),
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
// Запит 2: або область і місяць, або report_id — область і місяць цього звіту.
const StatsQuery = union([
  object({ report_id: string() }),
  object({ region: string(), month: string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }),
]);
const LabResultsQuery = object({ lab: string().optional() });

// Перевірка за схемою; на помилку відповідь 400 з назвою першого неправильного поля.
const valid = (target, schema) => validator(target, (value, c) => {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    return c.json({ error: `${issue.path.join(".") || "параметри"}: ${issue.message}` }, 400);
  }
  return result.data;                             // перевірені й перетворені значення для c.req.valid()
});

const app = new Hono();                           // c.env містить прив’язку DB і змінну FIREBASE_API_KEY

// Жодну відповідь API не зберігає кеш: вона залежить від того, хто питає.
app.use("*", async (c, next) => {
  await next();
  c.res.headers.set("cache-control", "no-store");
});

// Автентифікація: кожен маршрут API лише з дійсним ID token; uid маршрути беруть через c.get("uid").
app.use("/api/*", async (c, next) => {
  const user = await userFromRequest(c.req.raw, c.env);
  if (!user.uid) return c.json({ error: user.error }, user.status);
  c.set("uid", user.uid);
  await next();
});

// Модератор: uid є в таблиці roles з роллю moderator.
app.use("/api/*", async (c, next) => {
  const role = await c.env.DB.prepare("SELECT role FROM roles WHERE uid = ?").bind(c.get("uid")).first();
  c.set("moderator", role?.role === "moderator");
  await next();
});

// Авторизація: 404, якщо звіту немає; 403, якщо він чужий і користувач не модератор; null, якщо доступ є.
const deny = (c, report) => (!report ? c.json({ error: "звіту немає" }, 404)
  : report.owner_uid === c.get("uid") || c.get("moderator") ? null
  : c.json({ error: "чужий звіт" }, 403));

// Звіт з :id в адресі (або з заданим id) чи null.
const getReport = (c, id = c.req.param("id")) => c.env.DB.prepare("SELECT * FROM weekly_reports WHERE id = ?").bind(id).first();

// Запит 1: звіти області з кількістю випадків вище заданої, від найдавнішого тижня.
// Кожен бачить лише свої звіти; модератор (другий ? = true) бачить усі.
app.get("/api/weekly_reports", valid("query", ListQuery), async (c) => {
  const q = c.req.valid("query");
  const r = await c.env.DB.prepare(
    `SELECT * FROM weekly_reports WHERE region = ? AND cases > ? AND (owner_uid = ? OR ?)
     ORDER BY week_start ASC, id ASC LIMIT ? OFFSET ?`
  ).bind(q.region, q.cases_above, c.get("uid"), c.get("moderator"), q.limit, q.offset).all();   // значення заміщують знаки ? по порядку
  c.header("x-read-count", String(r.meta.rows_read));
  // Повна сторінка означає, що далі можуть бути ще записи.
  return c.json({ items: r.results, next_offset: r.results.length === q.limit ? q.offset + q.limit : null });
});

// Запит 2: частка позитивних тестів в області за місяць = сума cases / сума tests.
// Звіт належить місяцю, у якому починається його тиждень (week_start).
app.get("/api/weekly_reports/stats", valid("query", StatsQuery), async (c) => {
  const q = c.req.valid("query");
  // Область і місяць: свої звіти, для модератора всі.
  let { region, month } = q, owner = c.get("uid"), all = c.get("moderator");
  if (q.report_id !== undefined) {                // зведення за звітом: доступ такий самий, як до самого звіту
    const report = await getReport(c, q.report_id);
    const denied = deny(c, report);
    if (denied) return denied;
    // Область, місяць і власник беруться зі звіту, тож рахуються лише звіти того самого власника.
    region = report.region; month = report.week_start.slice(0, 7); owner = report.owner_uid; all = false;
  }
  // Від "2026-01-01" включно до першого дня наступного місяця невключно. COALESCE: 0 замість NULL без звітів.
  const row = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(cases), 0) AS cases, COALESCE(SUM(tests), 0) AS tests
     FROM weekly_reports WHERE region = ? AND week_start >= ? || '-01' AND week_start < date(? || '-01', '+1 month')
     AND (owner_uid IS ? OR ?)`
  ).bind(region, month, month, owner, all).first();
  // Без тестів ділити немає на що: частка null.
  const positive_share = row.tests > 0 ? Math.round((row.cases / row.tests) * 10_000) / 10_000 : null;
  return c.json({ ...row, positive_share });
});

app.get("/api/weekly_reports/:id", async (c) => {
  const report = await getReport(c);
  return deny(c, report) ?? c.json(report);
});

// Запит 3: результати звіту, впорядковані за лабораторією; з параметром lab лише однієї лабораторії.
app.get("/api/weekly_reports/:id/lab_results", valid("query", LabResultsQuery), async (c) => {
  const denied = deny(c, await getReport(c));
  if (denied) return denied;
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
  // owner_uid лише з токена; інший owner_uid у тілі — спроба створити звіт від імені іншого користувача.
  if (b.owner_uid !== undefined && b.owner_uid !== c.get("uid")) return c.json({ error: "owner_uid не ваш" }, 403);
  const row = await c.env.DB.prepare(
    `INSERT INTO weekly_reports (region, week_start, cases, tests, hospitalized, confirmed, owner_uid)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`
  ).bind(b.region, b.week_start, b.cases, b.tests, b.hospitalized, b.confirmed, c.get("uid")).first();
  return c.json(row, 201);
});

// Результат додає власник звіту або модератор.
app.post("/api/weekly_reports/:id/lab_results", valid("json", LabResult), async (c) => {
  const denied = deny(c, await getReport(c));
  if (denied) return denied;
  const b = c.req.valid("json");
  const row = await c.env.DB.prepare(
    "INSERT INTO lab_results (report_id, lab, positive, received_at) VALUES (?, ?, ?, ?) RETURNING *"
  ).bind(c.req.param("id"), b.lab, b.positive, b.received_at).first();
  return c.json(row, 201);
});

// Зміна звіту власником або модератором: лише поля схеми Report, власник зміною не передається.
app.patch("/api/weekly_reports/:id", valid("json", Report.partial()), async (c) => {
  const denied = deny(c, await getReport(c));
  if (denied) return denied;
  const { owner_uid, ...b } = c.req.valid("json");
  if (owner_uid !== undefined) return c.json({ error: "owner_uid не змінюється" }, 403);
  const cols = Object.keys(b);                    // назви стовпців лише зі схеми: zod відкидає інші ключі
  if (!cols.length) return c.json({ error: "немає полів для зміни" }, 400);
  const row = await c.env.DB.prepare(`UPDATE weekly_reports SET ${cols.map((k) => `${k} = ?`).join(", ")} WHERE id = ? RETURNING *`)
    .bind(...Object.values(b), c.req.param("id")).first();
  return c.json(row);
});

// Методи, яких в API немає: 405. Невідома адреса: 404 (так відповідає Hono).
app.on(["PUT", "DELETE"], "/api/*", (c) => c.json({ error: "метод не підтримується" }, 405));

export default app;                               // Hono сам є обробником fetch для Cloudflare
