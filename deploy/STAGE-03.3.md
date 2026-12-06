# Stage 03.3 — восстановление до миграции 007

Перед обновлением закройте приложение на всех устройствах и запишите проверенный путь к копии:

```bash
cd /opt/intra
backup="$HOME/intra-before-033-$(date +%Y%m%d-%H%M%S)"
bash deploy/intra backup "$backup" &&
bash deploy/intra verify "$backup" &&
printf '%s\n' "$backup" > "$HOME/intra-before-033.backup"
```

При откате сначала сохраните послеобновлённое состояние работающей Stage 03.3. События и источники, добавленные позже, останутся в этой отдельной копии. Если приложение не запускается и появились новые данные, перед восстановлением сохраните копию текущих томов.

```bash
cd /opt/intra
bash deploy/intra verify "$(cat "$HOME/intra-before-033.backup")" &&
bash deploy/intra backup "$HOME/intra-stage033-rescue-$(date +%Y%m%d-%H%M%S)"
```

Затем соберите образ Stage 03.2.1 и восстановите копию до миграции. Команда `restore` остановит приложение и запустит собранный образ после восстановления.

```bash
cd /opt/intra
unset INTRA_DOMAIN
git switch --detach 784e9c9436960f0a0e69901f6461c0e7eb8e4f9d &&
docker compose --project-name intra --env-file .env.production build app &&
bash deploy/intra restore "$(cat "$HOME/intra-before-033.backup")" --confirm &&
bash deploy/intra status
```

Если доступ к Docker требует привилегий, используйте `sudo docker compose` при сборке. После запуска войдите прежним паролем и проверьте заметку, её версии и вложения. HTTPS и тома остаются на месте.
