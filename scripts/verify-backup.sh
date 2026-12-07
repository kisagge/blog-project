#!/bin/sh
# 백업 무결성 점검(DB Backup 워크플로 러너에서, 암호화하기 전 평문 단계에서만 가능).
# gzip -t는 압축 파일이 잘리지 않았는지만 본다 — 안의 SQLite가 실제로 열리고 복원해서 쓸 수 있는지를 확인한다.
# 사용: verify-backup.sh <prod-*.db.gz>. 문제가 있으면 종료 1 → 백업 잡 실패 → [장애:backup] 이슈.
# GITHUB_STEP_SUMMARY가 있으면 요약을 작업 요약에도 남긴다.
set -eu

F="${1:?백업 파일(.db.gz)이 필요합니다}"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
DB="$TMP/check.db"

fail() {
  echo "::error::백업 무결성 점검 실패 — $1"
  exit 1
}

gunzip -c "$F" > "$DB" 2>/dev/null || fail "압축 해제 실패: $F"

# 페이지·인덱스·제약까지 전체 검사. 정상이면 정확히 "ok" 한 줄(SQLite 파일이 아니면 오류 문구).
res=$(sqlite3 "$DB" "PRAGMA integrity_check;" 2>&1 || true)
[ "$res" = "ok" ] || fail "integrity_check: $(printf '%s' "$res" | head -3 | tr '\n' ' ')"

for t in User Feed Comment _prisma_migrations; do
  found=$(sqlite3 "$DB" "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='$t';")
  [ "$found" = 1 ] || fail "필수 테이블 없음: $t"
done

# 실패로 기록된 마이그레이션이 있으면 이 백업으로 복원했을 때 앱이 기동하지 못한다(P3009).
failed=$(sqlite3 "$DB" "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL;")
[ "$failed" = 0 ] || fail "실패로 기록된 마이그레이션 ${failed}건"

summary=$(sqlite3 "$DB" "SELECT '마이그레이션 ' || (SELECT count(*) FROM _prisma_migrations) || '개(최신 ' || (SELECT max(migration_name) FROM _prisma_migrations) || ') · 회원 ' || (SELECT count(*) FROM \"User\") || ' · 글 ' || (SELECT count(*) FROM \"Feed\") || ' · 댓글 ' || (SELECT count(*) FROM \"Comment\");")
echo "[verify-backup] ok — $(basename "$F"): $summary"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  printf '### 백업 무결성 ✅\n\n`%s` — integrity_check ok, %s\n' "$(basename "$F")" "$summary" >> "$GITHUB_STEP_SUMMARY"
fi
