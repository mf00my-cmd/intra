# Обновление INTRA с этапа 01

Выполняйте команды через SSH на своём VPS. Используйте руководство после слияния PR этапа 02 в `main`.

## 1. Запомнить действующую версию

```bash
cd /opt/intra
git status --short --branch
git rev-parse HEAD > "$HOME/intra-stage01.commit"
```

Команда `git status` должна показать ветку `stage-01/foundation` и отсутствие изменённых файлов. Если она показывает изменения, остановитесь и сохраните их отдельно.

## 2. Получить код и сделать проверенную копию

```bash
git fetch origin main:refs/remotes/origin/main
git switch -c main --track origin/main
backup="$HOME/intra-before-stage02-$(date +%Y%m%d-%H%M%S)"
bash deploy/intra backup "$backup"
printf '%s\n' "$backup" > "$HOME/intra-stage02.backup"
```

Если локальная `main` уже существует, используйте `git switch main && git merge --ff-only origin/main` вместо `git switch -c`. Если первоначальный clone ограничен одной веткой, один раз выполните `git remote set-branches --add origin main` до переключения. При ошибке любой команды продолжайте только после её исправления. Для повторной попытки резервного копирования выберите новый каталог.

Копия содержит SQLite со снимком согласованного состояния, контрольные суммы, параметры домена и постоянные данные Caddy. Права на каталог ограничены. Храните копию в закрытом месте, отдельно от Git.

## 3. Обновить и проверить

```bash
bash deploy/intra update
bash deploy/intra status
curl -fsS -o /dev/null https://238807.msk.web.highserver.ru/login && echo "Страница входа доступна"
```

Откройте сайт в браузере телефона и войдите своим паролем. Убедитесь, что главная и раздел «Записи» открываются, можно создать запись и найти её поиском. При обновлении используется действующий домен, пароль, HTTPS и существующие тома.

## Откат

Сначала сохраните файл скрипта этапа 02 для проверки или восстановления копии. После перехода на прежний коммит запустите прежнюю сборку с тем же Compose-проектом и теми же томами.

```bash
cd /opt/intra
mkdir -p "$HOME/intra-stage02-tools"
cp deploy/intra deploy/sqlite.mjs "$HOME/intra-stage02-tools/"
git switch -c rollback-stage01 "$(cat "$HOME/intra-stage01.commit")"
docker compose --project-name intra --env-file .env.production build app
docker compose --project-name intra --env-file .env.production up -d --wait app
bash deploy/intra status
```

Если Docker требует `sudo`, добавьте его перед двумя командами `docker compose`. Откат приложения сохраняет базу. Код этапа 01 продолжает использовать таблицы авторизации, а новые таблицы остаются доступны после повторного обновления.

При повреждении базы можно вернуть проверенную копию. Сначала попробуйте откат приложения и восстановление только при необходимости. Операция восстановления заменяет текущую базу состоянием на дату копии. Если после обновления появились новые записи, они могут быть потеряны.

```bash
cd /opt/intra
cp "$HOME/intra-stage02-tools/"{intra,sqlite.mjs} deploy/
bash deploy/intra verify "$(cat "$HOME/intra-stage02.backup")"
bash deploy/intra restore "$(cat "$HOME/intra-stage02.backup")" --confirm
bash deploy/intra status
```

Сертификаты и конфигурация Caddy при откате приложения остаются в действующих томах. Резервный архив Caddy предназначен для восстановления сервера при потере этих томов.
