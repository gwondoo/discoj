#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

container_id=$(docker compose -f compose.activity.yaml ps -q tunnel)
if [[ -z "$container_id" ]]; then
  echo 'Activity 터널 컨테이너가 실행 중이 아닙니다.' >&2
  exit 1
fi

# Read only this run so a tunnel still starting cannot return an old URL.
started_at=$(docker inspect --format '{{.State.StartedAt}}' "$container_id")
hostname=$(docker compose -f compose.activity.yaml logs --no-color --since "$started_at" --tail 1000 tunnel | awk '
  /\|[[:space:]]+https:\/\/[a-z0-9-]+\.trycloudflare\.com[[:space:]]+\|/ {
    match($0, /https:\/\/[a-z0-9-]+\.trycloudflare\.com/)
    host = substr($0, RSTART + 8, RLENGTH - 8)
  }
  END { if (host != "") print host }
')
if [[ -z "$hostname" ]]; then
  echo '현재 실행에서 발급된 Cloudflare 주소가 없습니다. 터널이 시작된 뒤 다시 실행해 주세요.' >&2
  exit 1
fi

printf '%s\n' "$hostname"
if command -v pbcopy >/dev/null && printf '%s' "$hostname" | pbcopy; then
  echo '클립보드에 복사했습니다. Discord URL 매핑의 대상에 붙여넣으세요.' >&2
else
  echo '위 호스트 이름을 Discord URL 매핑의 대상에 붙여넣으세요.' >&2
fi
