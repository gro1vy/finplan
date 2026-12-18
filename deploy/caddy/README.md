# Один Caddy для нескольких доменов

Caddy запускается отдельно от приложений. На хосте он занимает TCP 80 и 443, а также UDP 443 для HTTP/3. Сертификаты и состояние хранятся в именованных томах проекта shared-caddy. При обновлении Finplan перезапускать прокси не требуется.

## Первый запуск

Пример рассчитан на Linux с Docker Compose v2. Укажите в DNS для каждого домена адрес сервера. Если используете AAAA, проверьте доступность сервера по IPv6. TCP 80 и 443 должны вести на этот сервер и быть свободны. Если на них уже работает другой прокси, сначала спланируйте перенос действующих сайтов.

Выполните из корня клонированного репозитория. Команды предполагают, что каталог /opt/shared-caddy ещё не существует, а у вас есть права на запись в /opt.

```sh
docker network inspect web-proxy >/dev/null 2>&1 || docker network create web-proxy
cp -R deploy/caddy /opt/shared-caddy
cp -n compose.caddy.yaml compose.override.yaml
test -f .env || sh init-env.sh
docker compose up -d --build --wait
cd /opt/shared-caddy
cp config/sites/finplan.example config/sites/finplan.caddy
nano config/sites/finplan.caddy
```

Замените budget.example.com своим доменом без схемы и пути. Сохраните файл. Если у приложения уже есть compose.override.yaml, объедините сетевые настройки вручную перед запуском. Рабочие файлы сайтов остаются в /opt/shared-caddy и не меняются при git pull.

```sh
docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile
docker compose up -d
docker compose logs --tail=50 caddy
```

После получения сертификата проверьте `curl -fsS https://ВАШ-ДОМЕН/health`. Ожидается `{"ok":true}`. Порт 3080 остаётся доступен на самом сервере через 127.0.0.1. Внутри Docker Caddy обращается к finplan-web:3080. PostgreSQL подключён только к внутренней сети проекта Finplan.

## Как добавить другой сайт

В Compose второго проекта подключите HTTP-сервис к той же внешней сети. Укажите уникальный псевдоним. Оставьте существующие подключения к внутренним сетям проекта. Ниже показан фрагмент для сервиса web, который слушает 0.0.0.0:8080 внутри контейнера.

```yaml
services:
  web:
    networks:
      default: {}
      proxy:
        aliases: [shop-web]
networks:
  proxy:
    external: true
    name: web-proxy
```

В каталоге второго проекта выполните `docker compose up -d`. Публиковать его HTTP-порт на хосте не нужно. Подключайте к общей сети только доверенные HTTP-сервисы, поскольку они могут обращаться друг к другу напрямую.

```sh
cd /opt/shared-caddy
cp config/sites/second.example config/sites/shop.caddy
nano config/sites/shop.caddy
```

Замените shop.example.com доменом второго сайта, а shop-web:8080 его псевдонимом и внутренним портом. Caddy загружает только файлы с расширением .caddy. Для каждого нового сайта используйте отдельное имя файла.

## Применение изменений без остановки сайтов

```sh
cd /opt/shared-caddy
docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile &&
docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile
```

При ошибке проверки исправьте файл и повторите команду. Для отключения сайта смените расширение его файла и повторите проверку и загрузку. Сохраняйте резервные копии каталога config и тома shared-caddy_data в защищённом месте. Том содержит закрытые ключи сертификатов.
