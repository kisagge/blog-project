#!/bin/sh
# SQLite DB 로컬 백업. 온라인 .backup(WAL 안전)으로 스냅샷 → gzip → N일 회전.
# 컨테이너 안에서 실행: docker compose exec -T web sh scripts/backup-db.sh
# env: DATABASE_FILE(기본 /data/prod.db), BACKUP_DIR(기본 /data/backups), BACKUP_KEEP_DAYS(기본 14)
#      BACKUP_PREFIX(기본 prod — 파일 이름 앞부분, 소문자·숫자·하이픈만), BACKUP_KEEP_COUNT(그 이름의 백업을 최근 N개만)
# 배포 전 백업은 predeploy·최근 10개(deploy-remote.sh) — 예전엔 prod-*로 섞여 배포가 잦은 날 14일 동안 배포 수만큼 쌓였다.
set -eu

DB="${DATABASE_FILE:-/data/prod.db}"
DIR="${BACKUP_DIR:-/data/backups}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
PREFIX="${BACKUP_PREFIX:-prod}"
KEEP_COUNT="${BACKUP_KEEP_COUNT:-}"
case "$PREFIX" in
  "" | *[!a-z0-9-]*)
    echo "[backup] BACKUP_PREFIX는 소문자·숫자·하이픈만: $PREFIX" >&2
    exit 1
    ;;
esac

mkdir -p "$DIR"
TS=$(date +%Y%m%d-%H%M%S)
OUT="$DIR/$PREFIX-$TS.db"

# .backup은 온라인 백업 API라 쓰기 중에도 일관된 스냅샷(WAL 반영).
if ! sqlite3 "$DB" ".backup '$OUT'"; then
  rm -f "$OUT"
  echo "[backup] 스냅샷 실패: $DB" >&2
  exit 1
fi
# 만든 스냅샷이 실제로 열리는지 바로 확인(배포 롤백이 이 백업을 믿고 쓴다 — 깨진 백업이면 배포를 멈추게).
check=$(sqlite3 "$OUT" "PRAGMA quick_check;" 2>&1 || true)
if [ "$check" != "ok" ]; then
  rm -f "$OUT"
  echo "[backup] 스냅샷 검사 실패: $check" >&2
  exit 1
fi
gzip -f "$OUT" # → $PREFIX-$TS.db.gz

# mtime 기준 회전(KEEP일 초과 스냅샷 삭제). 자동 롤백이 남긴 실패 시점 DB(failed-deploy-*.db)도 같은 기한.
find "$DIR" \( -name 'prod-*.db.gz' -o -name 'predeploy-*.db.gz' -o -name 'failed-deploy-*.db' -o -name 'failed-deploy-*.db.gz' \) -type f -mtime +"$KEEP" -delete

# 개수 제한(같은 이름의 최근 N개만). 이름의 시각(YYYYMMDD-HHMMSS)으로 정렬 — 같은 초에 만든 파일도 순서가 정해진다.
case "$KEEP_COUNT" in
  "" | *[!0-9]*) ;;
  *)
    ls -1 "$DIR/$PREFIX"-*.db.gz 2>/dev/null | sort -r | tail -n +"$((KEEP_COUNT + 1))" | while IFS= read -r f; do
      rm -f "$f"
    done
    ;;
esac

echo "[backup] $DIR/$PREFIX-$TS.db.gz ($(du -h "$DIR/$PREFIX-$TS.db.gz" | cut -f1))"
