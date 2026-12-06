# INTRA на своём сервере

## Один раз перед установкой

Нужны VPS с **Ubuntu 24.04 LTS**, **Docker Engine и Docker Compose v2**, домен и SSH-доступ к серверу. Проще выбрать образ Ubuntu с Docker у провайдера. Укажите публичный IPv4 сервера в DNS-записи **A** для своего домена. Добавляйте **AAAA**, только если сервер доступен по IPv6. Разрешите входящие TCP 80 и 443 в панели VPS и брандмауэре. Эти порты должны быть свободны для Caddy.

Подключитесь к VPS через SSH-терминал провайдера или приложение SSH на телефоне. Выполните команды ниже от обычного пользователя с правом `sudo`.

```bash
sudo apt update && sudo apt install -y git openssh-client
umask 077
mkdir -p ~/.ssh
ssh-keygen -t ed25519 -f ~/.ssh/intra_deploy -C intra-vps
cat ~/.ssh/intra_deploy.pub
```

Скопируйте выведенный **публичный** ключ и добавьте его в GitHub через **intra → Settings → Deploy keys → Add deploy key**. Оставьте **Allow write access** выключенным. Ключ без расширения `.pub` храните на VPS. [Настройки ключей репозитория](https://github.com/mf00my-cmd/intra/settings/keys)

## Установка

После слияния Pull Request используйте `main`. Для проверки до слияния один раз замените `--branch main` на `--branch stage-01/foundation`. При первом SSH-подключении к GitHub сверьте отпечаток ключа хоста по официальному списку GitHub. [Отпечатки ключей GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints)

```bash
GIT_SSH_COMMAND="ssh -i $HOME/.ssh/intra_deploy -o IdentitiesOnly=yes" \
  git clone --branch main git@github.com:mf00my-cmd/intra.git ~/intra
cd ~/intra
git config core.sshCommand "ssh -i $HOME/.ssh/intra_deploy -o IdentitiesOnly=yes"
bash deploy/intra install intra.example.org
```

В последней строке укажите свой домен. Скрипт попросит придумать и повторить **свой** пароль владельца. Он передаётся по стандартному вводу в контейнер и сохраняется в базе в виде хеша. Caddy получает сертификат автоматически. Когда он выпущен, откройте свой адрес `https://…` в браузере телефона и войдите по своему паролю INTRA.

## Обновление и восстановление доступа

```bash
cd ~/intra && bash deploy/intra update
```

Скрипт загружает изменения из отслеживаемой ветки GitHub, собирает новый образ и проверяет запуск. База и сертификаты остаются в отдельных Docker-томах. При переходе с ветки предпросмотра на объединённую `main` выполните `git fetch origin && git switch main` из каталога `~/intra`, затем запустите обновление.

- Сменить или восстановить пароль с отзывом текущих сессий — `cd ~/intra && bash deploy/intra password`
- Проверить состояние контейнеров — `cd ~/intra && bash deploy/intra status`

База находится в томе `intra_intra-data`. Команда `docker compose down -v` удаляет данные томов. Изменения кода и перезапуски контейнеров сохраняют том. Автоматическое резервное копирование предусмотрено отдельным этапом. Для публикации на своём VPS требуется доступ к GitHub во время загрузки кода и обновлений. Вход в INTRA и её работа после запуска выполняются независимо от ChatGPT и GitHub.
