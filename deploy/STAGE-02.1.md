# Обновление Stage 02.1

Выполняйте блоки по порядку после приёмки и слияния в `main`. На время обновления закройте INTRA на всех устройствах, чтобы копия содержала последние сохранённые правки.

## 1. Запомните текущую версию

```bash
cd /opt/intra
git status --short --branch
git rev-parse HEAD > "$HOME/intra-before-021.commit"
```

Если показаны изменённые или новые файлы, остановитесь и выясните их назначение перед переключением ветки.

## 2. Получите main и проверьте копию

```bash
git remote set-branches --add origin main
git fetch origin main
git switch main || git switch --track origin/main
git merge --ff-only origin/main
```

```bash
backup="$HOME/intra-before-021-$(date +%Y%m%d-%H%M%S)"
bash deploy/intra backup "$backup" &&
bash deploy/intra verify "$backup" &&
printf '%s\n' "$backup" > "$HOME/intra-before-021.backup"
```

При любой ошибке остановитесь. Копия содержит закрытые данные и должна храниться вне репозитория.

## 3. Обновите приложение

```bash
bash deploy/intra update &&
bash deploy/intra status &&
curl -fsS -o /dev/null https://238807.msk.web.highserver.ru/login
```

На смартфоне войдите прежним паролем, откройте темы и существующую заметку. Проверьте вложение, если оно есть.

## Откат до сохранения новых заметок и вложений

Откатите только сборку. База и медиа останутся на диске. Перед откатом после внесения новых данных сначала сделайте отдельную проверенную копию текущего состояния и оцените совместимость, поскольку старая сборка не умеет отображать новые связи и вложения.

```bash
cd /opt/intra
git switch --detach "$(cat "$HOME/intra-before-021.commit")" &&
docker compose --project-name intra --env-file .env.production build app &&
docker compose --project-name intra --env-file .env.production up -d --wait app
```

Если Docker требует привилегий, используйте `sudo docker compose`. Восстановление SQLite из копии требуется при повреждении базы. Оно заменяет текущую базу версией из копии. Для этого используйте скрипт Stage 02.1 из `main` и сначала сохраните послеобновлённое состояние.

```bash
git switch main
bash deploy/intra verify "$(cat "$HOME/intra-before-021.backup")" &&
bash deploy/intra restore "$(cat "$HOME/intra-before-021.backup")" --confirm
```

После восстановления повторите блок отката сборки. Тома SQLite, медиа и Caddy сохраняются.
