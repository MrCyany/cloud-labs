# ЛР1. Епідеміологічний нагляд: безсерверний HTTP API

Варіант 21 · Cloudflare Workers + Cloudflare D1 · JavaScript (Hono, zod)

**Адреса API:** https://lr1-epidemiology.mrcyany.workers.dev

Читати може будь-хто. Запис (`POST`) лише із заголовком `Authorization: Bearer <ADMIN_TOKEN>`.
Дані вигадані, навчальні.

## Маршрути

| Метод і адреса | Що робить | Коди |
|---|---|---|
| `GET /api/weekly_reports?region=…&cases_above=…&limit=…&offset=…` | запит 1: список звітів | 200, 400 |
| `GET /api/weekly_reports/stats?region=…&month=РРРР-ММ` | запит 2: частка позитивних тестів | 200, 400 |
| `GET /api/weekly_reports/:id` | один звіт | 200, 404 |
| `GET /api/weekly_reports/:id/lab_results?lab=…` | запит 3: лабораторні результати | 200, 404 |
| `POST /api/weekly_reports` | створити звіт | 201, 400, 401 |
| `POST /api/weekly_reports/:id/lab_results` | додати результат | 201, 400, 401, 404 |
| `PUT`, `PATCH`, `DELETE` | не підтримуються | 405 |

## Запит 1

Звіти області `region`, де `cases` **строго більше** за `cases_above`, за зростанням `week_start`.
Обидва параметри обов’язкові. `limit` 1–100, за замовчуванням 12; `offset` за замовчуванням 0.
`next_offset` — зсув наступної сторінки або `null`, якщо записів більше немає.
Заголовок `x-read-count` — кількість рядків, які прочитала D1.

```json
{"items":[{"id":4,"region":"Дніпропетровська","week_start":"2025-01-13","cases":511,"tests":2977,"hospitalized":51,"confirmed":0}],"next_offset":null}
```

## Запит 2

`positive_share` = сума `cases` / сума `tests` за місяць, округлено до 4 знаків. Без тестів — `null`.
Звіт належить тому місяцю (UTC), у якому починається його тиждень (`week_start`).

```json
{"cases":1966,"tests":11462,"positive_share":0.1715}
```

## Запит 3

«За лабораторіями» означає: результати звіту впорядковано за назвою лабораторії,
а необов’язковий параметр `lab` лишає одну лабораторію (точний збіг назви).

```json
{"items":[{"id":1,"report_id":1,"lab":"Обласний ЦКПХ","positive":50,"received_at":"2025-01-08T10:00:00Z"}]}
```

## Локальний запуск

```
npm install
npx wrangler d1 execute lr1-db --local --file=schema.sql
npx wrangler dev
node --env-file=.dev.vars seed.mjs http://localhost:8787 15
node --env-file=.dev.vars check.mjs http://localhost:8787
```

`ADMIN_TOKEN` зберігається у `.dev.vars`, якого немає в репозиторії.
