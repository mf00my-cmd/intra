# Stage 05 — установка, резервирование и развёртывание

## Первое обновление со Stage 04

После приёмки PR и его слияния закройте INTRA на всех устройствах до окончания обновления. Команды выполняются в существующей установке в `/opt/intra` от имени того же пользователя, который обслуживает Git и Docker.

```bash
cd /opt/intra
git fetch origin main &&
previous=$(git rev-parse HEAD) &&
target=$(git rev-parse FETCH_HEAD) &&
git merge-base --is-ancestor "$previous" "$target" &&
printf 'Текущий: %s\nЦелевой: %s\n' "$previous" "$target"
```

Сверьте целевой SHA с одобренным коммитом GitHub. Блок ниже сначала проверяет место, затем создаёт и проверяет копию действующей Stage 04.

```bash
set -o pipefail
backup="$HOME/intra-before-05-$(date -u +%Y%m%dT%H%M%SZ)"
git show "$target:deploy/preflight" | bash -s -- release "$HOME" &&
bash deploy/intra backup "$backup" &&
bash deploy/intra verify "$backup" &&
printf '%s\n%s\n' "$previous" "$backup" > "$HOME/intra-stage05.rollback"
```

Только после успешной проверки копии соберите и запустите ровно проверенный SHA:

```bash
git switch --detach "$target" &&
bash deploy/preflight build &&
INTRA_BUILD_SHA="$target" docker compose --project-name intra --env-file .env.production build --pull app &&
docker compose --project-name intra --env-file .env.production up -d --wait --wait-timeout 120 app &&
bash deploy/intra status
```

Миграции 009 и 010 применяются приложением в одной транзакции. Проверьте прежний пароль, запись с вложением, библиотеку и задачи. Команда обновления пересобирает приложение. Caddy продолжает работать. Сертификаты и данные хранятся в действующих томах.

## Одноразовая настройка ручного GitHub Actions

Механизм предназначен для обновлений **после** первого развёртывания Stage 05. Используйте обычную учётную запись установки с UID, отличным от 0. Убедитесь, что она может выполнять `docker info` без интерактивного sudo и получать приватный репозиторий через прежний Deploy Key. SSH-пользователь Actions не входит в группу Docker, не получает оболочку по своему ключу и может запросить единственную операцию: запуск проверенного текущего коммита `main`.

Выполните из существующей установки и **от имени пользователя установки**:

```bash
cd /opt/intra
deploy_user=$(id -un)
sudo install -d -m 755 /etc/intra /usr/local/libexec
sudo install -d -m 700 -o "$deploy_user" /var/lib/intra-ops
printf '%s\n' "$deploy_user" | sudo tee /etc/intra/deploy-user >/dev/null
sudo chown root:root /etc/intra/deploy-user
sudo chmod 644 /etc/intra/deploy-user
sudo install -o root -g root -m 755 deploy/release /usr/local/libexec/intra-release
sudo install -o root -g root -m 755 deploy/release-gate /usr/local/libexec/intra-release-gate
```

На доверенном компьютере создайте отдельный SSH-ключ для этого workflow:

```bash
ssh-keygen -t ed25519 -N '' -f ./intra-actions
```

Создайте пользователя и установите только публичную часть. Вставьте всю строку из `intra-actions.pub` вместо `PUBLIC_KEY_LINE`. Включение пароля не требуется.

```bash
sudo adduser --disabled-password --gecos '' intra-release
sudo install -d -m 755 -o root -g root /etc/intra/keys
printf '%s\n' 'restrict,command="/usr/local/libexec/intra-release-gate" PUBLIC_KEY_LINE' |
  sudo tee /etc/intra/keys/intra-release >/dev/null
sudo chown root:root /etc/intra/keys/intra-release
sudo chmod 644 /etc/intra/keys/intra-release
```

Создайте файл `/etc/ssh/sshd_config.d/60-intra-release.conf` с таким содержимым. Проверьте конфигурацию перед перезагрузкой SSH, оставив текущий сеанс открытым.

```sshconfig
Match User intra-release
    AuthorizedKeysFile /etc/intra/keys/intra-release
    AuthenticationMethods publickey
    ForceCommand /usr/local/libexec/intra-release-gate
    DisableForwarding yes
    PermitTTY no
    PermitUserRC no
Match all
```

```bash
sudo sshd -t && sudo systemctl reload ssh
```

Откройте `sudo visudo -f /etc/sudoers.d/intra-release`, вставьте строку ниже и замените `DEPLOY_USER` именем пользователя установки, которое показала команда `id -un`. Две кавычки ограничивают команду вызовом без аргументов.

```sudoers
intra-release ALL=(DEPLOY_USER) NOPASSWD: /usr/local/libexec/intra-release ""
```

Через доверенную консоль VPS получите публичный ключ SSH-сервера. Для `known_hosts` используйте тот же адрес, который зададите в секрете `INTRA_DEPLOY_HOST`.

```bash
sudo cat /etc/ssh/ssh_host_ed25519_key.pub
```

В GitHub откройте **Settings → Environments** и создайте `intra-production`. Ограничьте ветку развёртывания до `main`. Если GitHub поддерживает обязательное одобрение для этого приватного репозитория, добавьте его. Сохраните три секрета окружения:

| Имя | Значение |
| --- | --- |
| `INTRA_DEPLOY_HOST` | Домен VPS или IPv4 для SSH на порту 22 |
| `INTRA_DEPLOY_KEY` | Полное содержимое приватного файла `intra-actions` |
| `INTRA_DEPLOY_KNOWN_HOSTS` | Строка из адреса, типа ключа SSH-сервера и его публичной части |

Ограничьте обновления `main` проверенными PR. При будущем обновлении скриптов в `/usr/local/libexec` установите их вручную после ревью. Запустите **Actions → Deploy INTRA → Run workflow** из `main`, подставив полный текущий SHA. Сервер сверяет SHA с GitHub и проверяет метку коммита фактически запущенного образа. Допускается только переход вперёд. На период обновления приложение приостанавливается, чтобы снимок и вложения были согласованы. Копии перед обновлением хранятся отдельно от ежедневных. Точка отката записывается в `/var/lib/intra-ops/rollback`. При ошибке workflow покажет этап сбоя. Проверьте локальный статус, прежде чем возобновлять работу или откатываться. Автоматического восстановления базы нет. Маркер `/var/lib/intra-ops/pending` блокирует повторный запуск после сбоя сборки или проверки. Снимите его вручную после подтверждённого успешного запуска либо завершённого отката.

## Ежедневные резервные копии

Установите службу от имени пользователя установки. Она запускается около 03:15 по времени сервера, сверяет контрольные суммы, целостность SQLite и наличие файлов, сохраняет 14 дней ежедневных проверенных копий и использует общую блокировку с развёртыванием. На время копирования приложение приостанавливается, Caddy продолжает работать. Снимки перед обновлением не ротируются. Предварительная проверка оценивает объём SQLite, медиа и Caddy, доступные блоки и inode. Сборка требует дополнительного запаса 2 ГиБ. При нехватке места скрипты прекращают операцию. Для 30 ГБ контролируйте суммарный объём ежедневных копий и старых образов. Действующие тома и проверенные копии скрипты обновления не очищают.

```bash
cd /opt/intra
deploy_user=$(id -un)
sudo install -d -m 700 -o "$deploy_user" /var/lib/intra-ops
sudo install -m 755 deploy/backup-rotate /usr/local/libexec/intra-backup-rotate
sudo install -m 644 deploy/intra-backup.service deploy/intra-backup.timer /etc/systemd/system/
sudo install -d /etc/systemd/system/intra-backup.service.d
printf '[Service]\nUser=%s\n' "$deploy_user" |
  sudo tee /etc/systemd/system/intra-backup.service.d/user.conf >/dev/null
sudo systemctl daemon-reload
sudo systemctl start intra-backup.service
sudo systemctl status intra-backup.service
```

Только после успешной пробной копии включите расписание:

```bash
sudo systemctl enable --now intra-backup.timer
systemctl list-timers intra-backup.timer
```

Для хранения вне сервера создайте ключ `age` на доверенном компьютере, сохраните приватный ключ вне VPS и передайте на VPS только публичный ключ получателя. Пример шифрования одной проверенной копии без промежуточного открытого архива:

```bash
set -o pipefail
umask 077
tar -C /var/lib/intra-ops/backups -cf - ИМЯ_ПРОВЕРЕННОЙ_КОПИИ |
  age -r ПУБЛИЧНЫЙ_КЛЮЧ_AGE -o "$HOME/intra-copy.tar.age"
```

Скопируйте зашифрованный файл в выбранное владельцем хранилище. Проверьте расшифровку и контрольные суммы на отдельном устройстве. Внешнее хранилище по умолчанию отсутствует.

## Откат

Сначала сохраните новые данные и файлы в отдельной копии. Если приложение не запускается, остановите `app` и снимите копию через `bash deploy/intra backup ПУТЬ --stopped`, пока доступны Caddy и тома. Для полного отката на Stage 04 возьмите SHA и путь из `$HOME/intra-stage05.rollback` или `/var/lib/intra-ops/rollback`.

```bash
cd /opt/intra
bash deploy/intra verify ПУТЬ_КОПИИ_ДО_ОБНОВЛЕНИЯ
bash deploy/preflight build
git switch --detach ПРЕЖНИЙ_SHA
docker compose --project-name intra --env-file .env.production build app
bash deploy/intra restore ПУТЬ_КОПИИ_ДО_ОБНОВЛЕНИЯ --confirm
bash deploy/intra status
```

Остановитесь при сбое любой команды. Восстановление вернёт состояние базы на дату копии. Для возврата к Stage 03.2.1 следуйте [откату миграций 007 и 008](STAGE-04.md) и используйте копию до 007.
