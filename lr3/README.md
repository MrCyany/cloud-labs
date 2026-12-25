# ЛР3. Від функції до контейнера

Варіант 21, епідеміологічний нагляд · контейнер на Render Free · SQLite · Firebase Authentication і Remote Config · JavaScript

**Адреса сервісу Render:** https://lr3-epidemiology.onrender.com
**Worker з ЛР2 для порівняння:** https://lr1-epidemiology.mrcyany.workers.dev

Код API (`src/`), маршрути й модель доступу «власник + модератор» ті самі, що в ЛР2: таблиця маршрутів у `../lr2/README.md`.
Значення варіанта лежать у `config.env`.

- `server.mjs` — адаптер: HTTP-сервер, який передає запити тому самому обробнику `fetch`, що й Worker.
- `db-sqlite.js` — база SQLite замість прив’язки D1. Файл бази живе в контейнері й зникає після перезапуску.
- `remote-config.js` — параметр Remote Config `default_sort` змінює порядок записів у відповіді запиту 1; заголовок `x-rc` показує його значення.

## Локальний запуск

```
npm install
node --env-file=config.env --env-file=.dev.vars server.mjs
node check2.mjs http://localhost:8000 <apiKey>
```

Секрети (`GCP_SA_KEY`, `MODERATOR_UIDS`) лежать у `.dev.vars` локально й у змінних середовища Render; у репозиторії та в образі їх немає.
