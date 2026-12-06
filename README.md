# INTRA — Private Space

Закрытое персональное веб-приложение. [Спецификация](./SPECIFICATION.md) · [Дорожная карта](./ROADMAP.md)

## Запуск локально

Требуется Node.js 24+. Из корня репозитория выполните в Bash.

```bash
npm ci
read -rsp 'Пароль владельца (от 14 символов): ' intra_password
printf '\n'
printf '%s' "$intra_password" | npm run owner -- init
unset intra_password
npm run dev -- --host localhost
```

Откройте http://localhost:5173. Пароль устанавливается только из командной строки на сервере. Та же процедура с `npm run owner -- reset` меняет пароль и отзывает все активные сессии. Используйте тот же `INTRA_DB`, что и у запущенного приложения.

## Сборка и тесты

```bash
npm run check
npm run build
npx playwright install chromium
npm test
```

При наличии системного Chromium укажите его путь через `INTRA_CHROMIUM`. Тесты создают отдельную временную базу.

## Сервер

После `npm run build` запустите `npm start` из корня проекта. `HOST` и `PORT` задают адрес привязки. Для доступа извне используйте TLS-прокси и задайте `ORIGIN` равным точному внешнему HTTPS-адресу. База по умолчанию находится в `data/intra.sqlite`, путь можно изменить переменной `INTRA_DB`. Миграции из `migrations/` применяются транзакционно при открытии базы.

```bash
docker build -t intra .
docker volume create intra-data
docker volume create intra-media
read -rsp 'Пароль владельца (от 14 символов): ' intra_password
printf '\n'
printf '%s' "$intra_password" | docker run --rm -i -v intra-data:/data intra node scripts/owner.mjs init
unset intra_password
docker run --rm -p 127.0.0.1:3000:3000 -v intra-data:/data -v intra-media:/media \
  -e ORIGIN=https://intra.example.org intra
```

Контейнер запускается от непривилегированного пользователя. Для восстановления доступа выполните команду установки с аргументом `reset` и с тем же томом. Храните том отдельно от рабочего дерева и закрывайте доступ к нему на уровне ОС.

PWA содержит манифест, иконки и Service Worker для статических ресурсов. Библиотека и текстовый редактор доступны после входа. Для временных несохранённых правок браузер хранит зашифрованный черновик до завершения сессии.

## Установка на VPS

[Пошаговая инструкция для Ubuntu 24.04, Docker и HTTPS](./deploy/README.md).

[Обновление с этапа 01 и откат](./deploy/STAGE-02.md).
