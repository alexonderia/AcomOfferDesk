#!/bin/sh
# Rollout helper only; never remove queues, containers or volumes.
set -eu
docker info >/dev/null 2>&1 || { echo "Docker недоступен" >&2; exit 1; }
legacy_id=$(docker inspect --format '{{.Id}}' notifications_worker 2>/dev/null) || exit 0
legacy_service=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$legacy_id")
legacy_project=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$legacy_id")
backend_project=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' backend 2>/dev/null) || {
    echo "Не удалось проверить проект старого почтового worker" >&2; exit 1;
}
if [ "$legacy_service" != "notifications_worker" ] || [ -z "$legacy_project" ] ||
   [ "$legacy_project" = '<no value>' ] || [ "$legacy_project" != "$backend_project" ]; then
    echo "Старый почтовый контейнер не подтверждён как часть проекта backend" >&2
    exit 1
fi
echo "Остановка старого notifications_worker перед переходом на mail-sender"
docker stop --time 30 "$legacy_id" >/dev/null
