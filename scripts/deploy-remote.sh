#!/bin/sh
# 운영 서버 배포 — Deploy 워크플로가 SSH로 이 파일 내용을 서버에서 실행한다(appleboy/ssh-action script_path).
# env: DEPLOY_SHA(필수, 배포할 커밋), DEPLOY_DIR(기본 /srv/byjang), DEPLOY_IMAGE(기본 ghcr.io/kisagge/blog-project)
#      DEPLOY_HEALTH_TRIES·DEPLOY_HEALTH_INTERVAL(헬스 대기 횟수·간격초, 기본 36×5s=3분)
#      DEPLOY_LOG_KEEP(배포 때 보관하는 이전 컨테이너 로그 개수, 기본 20)
#
# 서버의 compose.yaml은 :latest를 가리키는 손으로 복사한 파일이라 배포가 갱신하지 않는다.
# 레지스트리 :latest를 끌어오면(compose pull) 동시 머지 시 다른 실행이 올린 이미지가 섞일 수 있어,
# 이번 커밋 이미지(:sha)를 받아 로컬에서 :latest로 지정한 뒤 기동한다.
#
# 자동 롤백: 새 버전이 헬스체크를 통과하지 못하면 배포 직전 컨테이너의 이미지로 되돌린다. 새 이미지가 기동하며
# 마이그레이션을 적용(또는 실패로 기록)했으면 옛 버전이 그 DB로 뜨지 못할 수 있어(실패 기록은 P3009로 기동 불가),
# 배포 전 백업과 마이그레이션 기록을 비교해 다르면 현재 DB를 보존한 뒤 백업으로 복원한다. 같으면 DB는 그대로.
# 롤백에 성공해도 종료 코드는 실패(1) — 배포는 실패한 것이므로 알림이 가야 한다.
set -eu

SHA="${DEPLOY_SHA:?DEPLOY_SHA가 필요합니다}"
IMAGE="${DEPLOY_IMAGE:-ghcr.io/kisagge/blog-project}"
TRIES="${DEPLOY_HEALTH_TRIES:-36}"
INTERVAL="${DEPLOY_HEALTH_INTERVAL:-5}"
LOG_KEEP="${DEPLOY_LOG_KEEP:-20}"
cd "${DEPLOY_DIR:-/srv/byjang}"

# 배포 잠금: 자동 복구(autoheal.sh, cron 1분)가 배포 중 컨테이너를 재시작하지 않게. 성공·실패(롤백 포함) 모두 끝나면 지운다.
touch .deploying
trap 'rm -f .deploying' EXIT

# compose.yaml 동기화: 워크플로가 레포의 compose.yaml을 base64로 넘긴다(DEPLOY_COMPOSE_B64).
# 서버 사본이 손으로 복사한 옛 파일이라 healthcheck·UPLOAD_DIR·로그 제한이 빠져 있었다 → 레포를 기준으로 맞춘다.
# 먼저 문법 검증 후, 다르면 기존 파일을 백업하고 diff를 남긴 뒤 교체. 값이 없으면(수동 실행) 서버 파일 그대로.
if [ -n "${DEPLOY_COMPOSE_B64:-}" ]; then
  printf '%s' "$DEPLOY_COMPOSE_B64" | base64 -d > compose.yaml.new
  if ! docker compose -f compose.yaml.new config -q; then
    rm -f compose.yaml.new
    echo "::error::레포 compose.yaml 검증 실패 — 배포 중단(서버 파일 변경 없음)"
    exit 1
  fi
  if [ -f compose.yaml ] && cmp -s compose.yaml compose.yaml.new; then
    rm -f compose.yaml.new
    echo "== compose.yaml 변경 없음 =="
  else
    backup=/dev/null
    if [ -f compose.yaml ]; then
      backup="compose.yaml.bak-$(date +%Y%m%d-%H%M%S)"
      cp compose.yaml "$backup"
    fi
    echo "== compose.yaml 갱신(이전 파일: $backup) =="
    diff -u "$backup" compose.yaml.new || true
    mv compose.yaml.new compose.yaml
  fi
fi

# 롤백 대상: 지금(배포 직전) 컨테이너의 이미지 id. :latest를 새 이미지로 바꾸기 전에 기록한다.
# 이 이미지는 컨테이너가 쓰고 있어 아래 prune에도 남는다. 컨테이너가 없으면(첫 배포) 롤백 대상 없음.
PREV=""
prev_cid=$(docker compose ps -aq web 2>/dev/null | head -n1 || true)
if [ -n "$prev_cid" ]; then
  PREV=$(docker inspect --format '{{.Image}}' "$prev_cid" 2>/dev/null || true)
fi

# 자동 복구 설치: 워크플로가 레포의 scripts/autoheal.sh를 base64로 넘긴다(DEPLOY_AUTOHEAL_B64).
# 스크립트를 앱 디렉터리에 두고, 1분 cron을 한 번만 등록(기존 crontab 항목 보존). 값이 없으면(수동 실행) 건너뜀.
if [ -n "${DEPLOY_AUTOHEAL_B64:-}" ]; then
  printf '%s' "$DEPLOY_AUTOHEAL_B64" | base64 -d > autoheal.sh.new && mv autoheal.sh.new autoheal.sh
  if ! command -v crontab >/dev/null 2>&1; then
    echo "::warning::crontab이 없어 자동 복구를 등록하지 못함"
  elif ! crontab -l 2>/dev/null | grep -Fq "$PWD/autoheal.sh"; then
    { crontab -l 2>/dev/null || true; echo "* * * * * DEPLOY_DIR=$PWD sh $PWD/autoheal.sh >> $PWD/autoheal.log 2>&1"; } | crontab -
    echo "== 자동 복구(autoheal) cron 등록 =="
  fi
fi

# nginx 안내 페이지: 앱이 응답하지 않는 동안(마이그레이션·기동 몇 초) nginx가 503과 함께 보여 줄 정적 페이지.
# 워크플로가 레포의 deploy/nginx-down.html을 base64로 넘긴다(DEPLOY_DOWNPAGE_B64). nginx 설정은 배포 문서 §6.
if [ -n "${DEPLOY_DOWNPAGE_B64:-}" ]; then
  printf '%s' "$DEPLOY_DOWNPAGE_B64" | base64 -d > nginx-down.html.new && mv nginx-down.html.new nginx-down.html
fi

# 서버에 쌓이는 파일 정리: 자동 복구 로그는 최근 2000줄, compose.yaml 백업은 최근 5개(회전 없이 계속 늘던 것).
if [ -f autoheal.log ] && [ "$(wc -l < autoheal.log)" -gt 2000 ]; then
  tail -n 2000 autoheal.log > autoheal.log.tmp && mv autoheal.log.tmp autoheal.log
fi
ls -1 compose.yaml.bak-* 2>/dev/null | sort -r | tail -n +6 | while IFS= read -r old; do
  rm -f "$old"
done

echo "== disk before =="
df -h / || true
# 미사용 이미지 정리(디스크 확보). 실행 중 컨테이너의 이미지는 남는다. 롤백은 레지스트리의 :sha로.
docker image prune -af

echo "== pull $IMAGE:$SHA =="
docker pull "$IMAGE:$SHA"

# 새 이미지는 기동 시 마이그레이션을 적용한다 → 그 전에 현재 DB를 백업. 백업이 실패하면 배포하지 않는다.
# 백업 파일 경로는 롤백 때 DB 비교·복원에 쓴다("[backup] <경로> (<크기>)" 줄).
BACKUP=""
if [ -n "$(docker compose ps --status running -q web)" ]; then
  echo "== pre-deploy backup =="
  # predeploy-* 이름·최근 10개만(하루 백업 prod-*과 따로 — 오프사이트 사본은 prod-*만 가져간다)
  backup_out=$(docker compose exec -T -e BACKUP_PREFIX=predeploy -e BACKUP_KEEP_COUNT=10 web sh scripts/backup-db.sh)
  echo "$backup_out"
  BACKUP=$(printf '%s\n' "$backup_out" | sed -n 's/^\[backup\] \([^ ]*\).*/\1/p' | tail -n1)
else
  echo "::warning::web 컨테이너가 실행 중이 아니라 배포 전 백업을 건너뜀"
fi

# 지금 컨테이너의 로그를 파일로 남긴다(logs/web-<시각>-<label>.log.gz, 최근 LOG_KEEP개). 새 이미지로 `up -d`하면
# 컨테이너가 다시 만들어지며 docker 로그(json-file)도 함께 지워져, 배포가 잦으면 장애 이슈의 "최근 48시간 로그 확인"을
# 따를 수 없었다. 로그 보관이 실패해도 배포는 계속한다.
save_logs() {
  mkdir -p logs || return 0
  f="logs/web-$(date +%Y%m%d-%H%M%S)-$1.log.gz"
  if docker compose logs --no-color --timestamps web 2>&1 | gzip > "$f"; then
    echo "== 이전 컨테이너 로그 보관: $f =="
  else
    echo "::warning::이전 컨테이너 로그를 남기지 못함"
  fi
  ls -1 logs/web-*.log.gz 2>/dev/null | sort -r | tail -n +"$((LOG_KEEP + 1))" | while IFS= read -r old; do
    rm -f "$old"
  done
}

docker tag "$IMAGE:$SHA" "$IMAGE:latest"

[ -n "$PREV" ] && save_logs deploy

echo "== up =="
docker compose up -d

# 헬스 상태를 직접 폴링(compose 버전 무관). 컨테이너 상태와 healthcheck 상태를 함께 읽는다 —
# healthcheck가 없는 컨테이너(손으로 복사한 옛 서버 compose.yaml)는 .State.Health 자체가 없어
# 단순 '{{.State.Health.Status}}'는 템플릿 오류가 난다(첫 실전 배포에서 'unknown'으로 3분 대기 후 실패).
probe() {
  # healthcheck가 없을 때: 컨테이너 안에서 /api/health 직접 확인(런타임 이미지엔 curl·wget이 없어 node fetch).
  docker compose exec -T web node -e "fetch('http://127.0.0.1:3010/api/health?shallow=1').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1
}
# healthy가 되면 0, 아니면(unhealthy·종료·시간 초과) 1. 마지막 상태는 $status.
wait_healthy() {
  status=""
  i=0
  while [ "$i" -lt "$TRIES" ]; do
    # shellcheck disable=SC2016 # Go 템플릿(셸 확장 아님)
    state=$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$(docker compose ps -q web)" 2>/dev/null || echo "unknown unknown")
    case "$state" in
      running\ none) if probe; then status=healthy; else status=starting; fi ;;
      running\ *) status=${state#running } ;;
      unknown\ *) status=unknown ;; # 일시적 조회 실패 — 계속 대기
      *) status="exited(${state%% *})" ;; # 종료·재시작 루프 — 더 기다릴 필요 없음
    esac
    case "$status" in healthy | unhealthy | exited*) break ;; esac
    i=$((i + 1))
    sleep "$INTERVAL"
  done
  [ "$status" = healthy ]
}

# 배포 직전 이미지로 되돌리고(필요하면 DB도 배포 전 백업으로) 다시 기동. 결과와 무관하게 실패로 종료.
rollback() {
  if [ -z "$PREV" ]; then
    echo "::error::이전 이미지가 없어 롤백할 수 없습니다."
    exit 1
  fi
  echo "== 롤백: 이전 이미지 $PREV =="
  save_logs failed # 실패한 새 버전의 로그(롤백 재기동으로 지워지기 전에)
  docker compose stop web || true
  docker tag "$PREV" "$IMAGE:latest"
  if [ -n "$BACKUP" ]; then
    # 이전 이미지(sqlite3 포함)로 일회성 컨테이너를 띄워 DB를 확인·복원. 서버엔 이 스크립트만 전달되므로 인라인.
    # env: DATABASE_FILE(기본 /data/prod.db), BACKUP_DIR(기본 /data/backups). 인자: 배포 전 백업(.db.gz)
    if ! docker compose run --rm --no-deps -T --entrypoint sh web -s -- "$BACKUP" <<'ROLLBACK_DB'
set -eu
B="$1"
DB="${DATABASE_FILE:-/data/prod.db}"
DIR="${BACKUP_DIR:-/data/backups}"
Q="SELECT migration_name || ':' || (finished_at IS NOT NULL) FROM _prisma_migrations ORDER BY migration_name;"
TMP="$DB.rollback-check"
gunzip -c "$B" > "$TMP" || { rm -f "$TMP"; echo "[rollback] 배포 전 백업을 읽지 못함: $B"; exit 1; }
if [ "$(sqlite3 "$DB" "$Q")" = "$(sqlite3 "$TMP" "$Q")" ]; then
  rm -f "$TMP"
  echo "[rollback] 마이그레이션 기록 같음 — DB 유지"
  exit 0
fi
TS=$(date +%Y%m%d-%H%M%S)
mkdir -p "$DIR"
# 실패 시점 DB(WAL 포함)를 먼저 보존 — 배포 이후 쓰인 데이터가 있으면 여기서 되살린다.
sqlite3 "$DB" ".backup '$DIR/failed-deploy-$TS.db'"
gzip -f "$DIR/failed-deploy-$TS.db" # 압축해 둔다(배포가 실패할 때마다 DB 크기만큼 쌓이지 않게)
# 남은 WAL은 새 스키마 기준이라 복원본에 덮어써지면 안 된다.
rm -f "$DB-wal" "$DB-shm"
mv "$TMP" "$DB"
echo "[rollback] 배포 전 백업으로 DB 복원 — 실패 시점 DB: $DIR/failed-deploy-$TS.db.gz"
ROLLBACK_DB
    then
      echo "::error::DB 확인·복원 실패 — 이전 버전 기동은 시도합니다. 수동 확인 필요(배포 전 백업: $BACKUP)"
    fi
  else
    echo "::warning::배포 전 백업이 없어 DB는 확인하지 않음(이미지만 되돌림)"
  fi
  docker compose up -d
  if wait_healthy; then
    echo "::error::$SHA 배포 실패 → 이전 버전으로 롤백했습니다($PREV). 원인을 고쳐 다시 배포하세요."
  else
    echo "::error::롤백도 실패(상태: $status) — 최근 로그:"
    docker compose logs --tail=80 web
  fi
  exit 1
}

if ! wait_healthy; then
  echo "::error::헬스체크 실패(상태: $status) — 최근 로그:"
  docker compose logs --tail=80 web
  rollback
fi

echo "== 기동 로그(마이그레이션 포함) =="
docker compose logs --tail=40 web
docker compose ps
echo "== deployed $SHA =="
echo "== disk after =="
df -h / || true
