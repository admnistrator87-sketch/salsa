# HACCP Online (Salsa)

Полный стек: Express + MongoDB + WebSocket + расширенный фронтенд.

## Локальный запуск

1. Убедитесь, что установлен Node.js 18+.
2. Проверьте `C:\Users\admiM\Desktop\Salsa\.env` (MongoDB URI и JWT).
3. Установите зависимости:

```bash
npm install
```

4. Запустите сервер:

```bash
npm start
```

5. Откройте в браузере:

- `http://localhost:3000` (страница входа)
- `http://localhost:3000/dashboard-extended.html`

## Переменные окружения

Список в `C:\Users\admiM\Desktop\Salsa\.env.example`:

- `MONGODB_URI`
- `JWT_SECRET`
- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USER`
- `SMTP_PASS`

`C:\Users\admiM\Desktop\Salsa\.env` добавлен в `.gitignore` и не попадет в репозиторий.

## Деплой на Render

1. Подключите репозиторий `admnistrator87-sketch/salsa`.
2. Render использует `render.yaml` автоматически.
3. В панели Render задайте переменные окружения:
   - `MONGODB_URI`
   - `JWT_SECRET`
   - `SMTP_HOST`
   - `SMTP_PORT`
   - `SMTP_USER`
   - `SMTP_PASS`
4. После деплоя откройте выданный Render URL.

## Структура

```
Salsa/
├── server.js
├── package.json
├── render.yaml
├── .env.example
├── frontend/
│   ├── index.html
│   ├── login.html
│   ├── login.css
│   ├── login.js
│   ├── dashboard-extended.html
│   ├── dashboard-extended.css
│   └── dashboard-extended.js
├── uploads/
└── pdf/
```
