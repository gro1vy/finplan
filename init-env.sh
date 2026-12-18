#!/bin/sh
set -eu
umask 077
set -C
db=$(openssl rand -hex 32)
key=$(openssl rand -hex 24)
printf 'POSTGRES_PASSWORD=%s\nAPP_KEY=%s\nAPP_PORT=3080\nAPP_TZ=Asia/Tomsk\n' "$db" "$key" > .env
