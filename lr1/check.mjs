// Перевірки кроку 2.4 для варіанта 21: node --env-file=.dev.vars check.mjs <адреса API>
// Розраховано на базу після seed.mjs з 15 записами. Записів не додає.
const base = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const R = "/api/weekly_reports";
const region = "region=Дніпропетровська";
const auth = { authorization: `Bearer ${process.env.ADMIN_TOKEN}`, "content-type": "application/json" };
const good = { region: "Київська", week_start: "2025-02-10", cases: 5, tests: 50, hospitalized: 1, confirmed: true };
let failed = 0, total = 0;

async function check(name, method, path, status, test = () => true, init = {}) {
  const r = await fetch(base + path, { method, ...init });
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch {}
  let ok = r.status === status;
  try { ok = ok && !!test(body, r.headers); } catch { ok = false; }
  total++; if (!ok) failed++;
  const h = (n) => r.headers.get(n) ?? "-";
  console.log(`${ok ? "OK  " : "FAIL"} ${name}\n     ${method} ${path}\n     ${r.status} cache-control: ${h("cache-control")} x-read-count: ${h("x-read-count")}\n     ${text}`);
  return body;
}

const list = `${R}?${region}&cases_above=100`;
const p1 = await check("запит 1, сторінка 1", "GET", `${list}&limit=2`, 200,
  (b, h) => b.items.length === 2 && b.next_offset === 2 && h.get("cache-control") === "max-age=0" && h.get("x-read-count"));
await check("запит 1, сторінка 2: без повторів, порядок за зростанням", "GET", `${list}&limit=2&offset=2`, 200,
  (b) => b.items.length === 2 && b.items.every((x) => x.cases > 100 && p1.items.every((y) => y.id !== x.id && y.week_start <= x.week_start)));
await check("запит 1, розмір сторінки за замовчуванням", "GET", list, 200, (b) => b.items.length === 4 && b.next_offset === null);
await check("запит 2, січень 2025", "GET", `${R}/stats?${region}&month=2025-01`, 200,
  (b) => b.tests > 0 && b.positive_share === Math.round((b.cases / b.tests) * 10_000) / 10_000);
await check("запит 2, місяць без звітів", "GET", `${R}/stats?${region}&month=2030-01`, 200,
  (b) => b.cases === 0 && b.tests === 0 && b.positive_share === null);
await check("один запис", "GET", `${R}/1`, 200, (b) => b.id === 1);
await check("запит 3, усі лабораторії", "GET", `${R}/1/lab_results`, 200, (b) => b.items.length === 3);
await check("запит 3, одна лабораторія", "GET", `${R}/1/lab_results?lab=Обласний ЦКПХ`, 200,
  (b) => b.items.length === 1 && b.items[0].lab === "Обласний ЦКПХ");
await check("запис без токена", "POST", R, 401);
await check("поле не того типу", "POST", R, 400, (b) => b.error.startsWith("cases"),
  { headers: auth, body: JSON.stringify({ ...good, cases: "багато" }) });
await check("немає поля", "POST", R, 400, (b) => b.error.startsWith("confirmed"),
  { headers: auth, body: JSON.stringify({ ...good, confirmed: undefined }) });
await check("неіснуючий запис", "GET", `${R}/999999`, 404);
await check("запит 1 без обов’язкових параметрів", "GET", `${R}?limit=2`, 400);
await check("метод, якого немає", "DELETE", `${R}/1`, 405);
console.log(`\nПройшло ${total - failed} з ${total}`);
process.exitCode = failed ? 1 : 0;
