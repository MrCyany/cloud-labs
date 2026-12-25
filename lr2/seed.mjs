// Заповнює базу даних через API: node seed.mjs <адреса API> <кількість записів>;
// записи належать користувачу, чий ID token у змінній оточення ID_TOKEN
const base = process.argv[2];
const count = Number(process.argv[3] ?? 15);      // «Записів» варіанта 21
const REGIONS = ["Дніпропетровська", "Київська", "Львівська"];
const LABS = ["Обласний ЦКПХ", "Лабораторія міської лікарні", "Приватна лабораторія"];
const FIRST_WEEK = Date.parse("2025-01-06T00:00:00Z");   // понеділок
const DAY = 86_400_000;                                  // мілісекунд у добі

// POST з ID token; будь-яка відповідь, крім 201, зупиняє скрипт з текстом помилки.
async function post(path, body) {
  const r = await fetch(base + path, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.ID_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (r.status !== 201) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

// Значення обчислюються з номера запису i, тож дані щоразу однакові (вигадані, навчальні).
for (let i = 0; i < count; i++) {
  const week = FIRST_WEEK + Math.floor(i / REGIONS.length) * 7 * DAY;   // по звіту на область щотижня
  const cases = 100 + ((i * 137) % 900);                                // 100…999
  const report = await post("/api/weekly_reports", {
    region: REGIONS[i % REGIONS.length],
    week_start: new Date(week).toISOString().slice(0, 10),
    cases,
    tests: cases * 4 + ((i * 311) % 2000),
    hospitalized: Math.floor(cases / 10),
    confirmed: i % 4 !== 3,                                             // кожен четвертий ще не підтверджено
  });
  for (let k = 0; k < LABS.length; k++) {                               // три результати на звіт
    await post(`/api/weekly_reports/${report.id}/lab_results`, {
      lab: LABS[k],
      positive: Math.floor(cases / (k + 2)),
      received_at: `${new Date(week + (k + 2) * DAY).toISOString().slice(0, 10)}T10:00:00Z`,
    });
  }
}
console.log(`створено ${count} звітів і ${count * LABS.length} лабораторних результатів`);
