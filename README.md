# HACCP Dashboard (Salsa)

## Запуск локально

1. Убедитесь, что установлен Node.js 18+.
2. Запустите сервер:

```bash
node server.js
```

3. Откройте в браузере: `http://localhost:3000`.

## Данные и документы

- Данные лежат в `data/*.json`.
- PDF-документы лежат в `pdf/`.
- Образец отчета: `report-sample.pdf`.

## API

- `GET /api/stats`
- `GET /api/documents`
- `GET /api/temperature`
- `GET /api/compliance`
- `GET /api/report`

## Деплой на Render

1. Инициализируйте Git и запушьте в репозиторий (GitHub/GitLab).
2. В Render создайте новый Web Service и подключите репозиторий.
3. Render использует `render.yaml` автоматически:
   - build: `npm install`
   - start: `npm start`
4. После деплоя откройте выданный Render URL.

Если хотите, могу настроить домен и HTTPS.
