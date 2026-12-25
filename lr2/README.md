# ЛР2. Ідентичність і доступ

Варіант 21, епідеміологічний нагляд · Cloudflare Workers + D1 · Firebase Authentication · JavaScript

**Адреса API:** https://lr1-epidemiology.mrcyany.workers.dev
**Сторінка входу:** https://lr1-epidemiology.mrcyany.workers.dev/login
**Модель доступу:** власник + модератор

Кожен запит до API несе токен ідентичності: `Authorization: Bearer <ID token>`.
Кожна відповідь API має `Cache-Control: no-store`. Дані вигадані, навчальні.

## Маршрути й коди

| Маршрут | Без токена | Власник | Інший користувач | Модератор |
|---|---|---|---|---|
| `GET /api/weekly_reports?region=…&cases_above=…` | 401 | 200, свої | 200, лише свої | 200, усі |
| `GET /api/weekly_reports/stats?region=…&month=РРРР-ММ` | 401 | 200, за своїми | 200, лише за своїми | 200, за всіма |
| `GET /api/weekly_reports/stats?report_id=…` | 401 | 200 | 403 | 200 |
| `GET /api/weekly_reports/:id` | 401 | 200 | 403 | 200 |
| `PATCH /api/weekly_reports/:id` | 401 | 200 | 403 | 200 |
| `GET /api/weekly_reports/:id/lab_results?lab=…` | 401 | 200 | 403 | 200 |
| `POST /api/weekly_reports/:id/lab_results` | 401 | 201 | 403 | 201 |
| `POST /api/weekly_reports` | 401 | 201 | 201, свій звіт | 201, свій звіт |

Інші коди: 400 — помилка в параметрах чи тілі, 404 — запису або маршруту немає, 405 — метод не підтримується.

- Власник запису (`owner_uid`) береться лише з перевіреного токена; інший `owner_uid` у тілі дає 403.
- Модератор — `uid` у таблиці `roles`. Маршруту, який записує ролі, в API немає.
- Записи ЛР1 не мають власника, тож їх бачить лише модератор.
- `stats?report_id=…` рахує частку за областю й місяцем указаного звіту серед звітів того самого власника.
- `PATCH` приймає одне або кілька полів звіту.

## Перевірка

```
npm install
npx wrangler d1 execute lr1-db --local --file=schema.sql
npx wrangler d1 execute lr1-db --local --file=schema-lr2.sql
npx wrangler dev
node check2.mjs http://localhost:8787 <apiKey>
```

Паролі тестових користувачів `check2.mjs` зберігає в `.test-users.json`, якого немає в репозиторії.
