#!/bin/sh
# 운영 서버 자동 복구 — 호스트 cron이 1분마다 실행(배포가 설치: deploy-remote.sh).
# Docker는 healthcheck가 unhealthy가 돼도 컨테이너를 재시작하지 않는다(restart 정책은 프로세스 종료에만 반응).
# "프로세스는 살아 있지만 DB가 멈춘" 상태가 사람이 들어올 때까지 이어지지 않게, unhealthy면 로그를 남기고 재시작한다.
# - 배포 중(잠금 .deploying, 30분 이내)이면 건너뜀: 배포의 헬스 대기·자동 롤백과 겹치지 않게
# - 최근 15분 안에 재시작했으면 건너뜀: 재시작으로 안 고쳐지는 장애에서 재시작 폭주 방지(외부 감시가 알림)
# env: DEPLOY_DIR(기본 /srv/byjang)
set -u
cd "${DEPLOY_DIR:-/srv/byjang}" || exit 0

if [ -f .deploying ] && [ -n "$(find .deploying -mmin -30 2>/dev/null)" ]; then
  exit 0
fi
cid=$(docker compose ps -q web 2>/dev/null | head -n1)
[ -n "$cid" ] || exit 0
# shellcheck disable=SC2016 # Go 템플릿
health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null)
[ "$health" = unhealthy ] || exit 0

now=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
if [ -f .autoheal-last ] && [ -n "$(find .autoheal-last -mmin -15 2>/dev/null)" ]; then
  echo "$now unhealthy — 최근 재시작 후 15분이 안 돼 건너뜀"
  exit 0
fi
touch .autoheal-last
echo "$now unhealthy → web 재시작(직전 로그 40줄):"
docker compose logs --tail=40 web 2>&1
docker compose restart web
