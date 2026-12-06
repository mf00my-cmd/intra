# Stage 03.2 — резервная копия и откат миграции 005

## До обновления

Закройте INTRA на всех устройствах. Выполните блок на работающей Stage 03.1.1.

```bash
cd /opt/intra
test "$(git rev-parse HEAD)" = ed664f1f97d48f8f4d98f916019b8a2767a54922 &&
backup="$HOME/intra-before-032-$(date +%Y%m%d-%H%M%S)" &&
bash deploy/intra backup "$backup" &&
bash deploy/intra verify "$backup" &&
printf '%s\n' "$backup" > "$HOME/intra-before-032.backup"
```

При ошибке остановитесь. После успешной проверки можно применять обычное обновление на слитую `main`.

## Откат к Stage 03.1.1

После миграции 005 старая версия ожидает таблицы связей, которые в новой базе заменены представлениями. Для отката нужна копия, сделанная до миграции. Заметки и связи, изменённые после неё, останутся в отдельной копии новой базы.

1. Закройте INTRA на всех устройствах. Сохраните послеобновлённое состояние. Для этой команды контейнер Stage 03.2 должен работать. Если приложение не запускается и появились новые данные, сохраните копию текущих томов перед восстановлением.

```bash
cd /opt/intra
previous_backup=$(cat "$HOME/intra-before-032.backup") &&
bash deploy/intra verify "$previous_backup" &&
rescue="$HOME/intra-stage032-rescue-$(date +%Y%m%d-%H%M%S)" &&
bash deploy/intra backup "$rescue"
```

2. Соберите прежний образ **до** восстановления. Команда `restore` проверяет копию, останавливает приложение, восстанавливает базу и запускает приложение из собранного образа.

```bash
cd /opt/intra
unset INTRA_DOMAIN
git switch --detach ed664f1f97d48f8f4d98f916019b8a2767a54922 &&
docker compose --project-name intra --env-file .env.production build app &&
bash deploy/intra restore "$(cat "$HOME/intra-before-032.backup")" --confirm &&
bash deploy/intra status
```

Если доступ к Docker требует привилегий, используйте `sudo docker compose` в команде сборки. Тома и конфигурация HTTPS остаются на месте. После запуска откройте INTRA, войдите прежним паролем и проверьте прежнюю заметку, её историю, вложение и изменение связи. Не запускайте `deploy/intra update` с откатанной версии до готовности повторить обновление.
