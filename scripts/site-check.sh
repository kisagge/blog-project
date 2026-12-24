#!/bin/sh
# 하루 1회 사이트·HTTPS 인증서 점검(ops-check 워크플로). 문제면 장애 이슈를 열고, 정상이면 닫는다. 문제가 있으면 종료 1.
# 분 단위 다운 감지는 외부 감시 서비스 몫 — GitHub 예약 실행은 이 레포에서 5~14시간 늦게 돌아(실측) 실시간 감시에 못 쓴다.
# 인증서 만료는 며칠 전에만 알면 되므로 늦게 돌아도 충분하다.
# env: SITE_URL(기본 https://by-jang-blog.xyz), CERT_WARN_DAYS(기본 14), CHECK_RETRIES(기본 3)·CHECK_INTERVAL(초, 기본 20)
#      DISK_USED_PCT·DISK_INFO(서버 디스크 사용률·df 줄 — 워크플로가 SSH로 구해 넘김), DISK_WARN_PCT(기본 85)
#      BACKUP_AGE_HOURS(마지막 성공 백업 경과 시간 — 워크플로가 실행 기록으로 계산), BACKUP_MAX_AGE_HOURS(기본 48)
#      + incident.sh가 쓰는 GH_TOKEN·GH_REPO·INCIDENT_ASSIGNEE
set -u

DIR=$(cd "$(dirname "$0")" && pwd)
URL="${SITE_URL:-https://by-jang-blog.xyz}"
WARN="${CERT_WARN_DAYS:-14}"
RETRIES="${CHECK_RETRIES:-3}"
INTERVAL="${CHECK_INTERVAL:-20}"
host=${URL#https://}
host=${host%%/*}
now=$(date -u '+%Y-%m-%d %H:%M UTC')
# 반복 점검이라 열린 이슈엔 매번 댓글을 달지 않는다(복구 시에만 댓글 후 닫음).
incident() { INCIDENT_QUIET=1 sh "$DIR/incident.sh" "$@"; }
fail=0

# 1) 앱·DB 헬스 — 일시 오류로 알림이 가지 않게 재시도.
ok=0
err=""
body=""
i=0
while [ "$i" -lt "$RETRIES" ]; do
  # 성공이면 응답 본문(아래 예약 작업 점검에 씀), 실패면 curl 오류 문구(-f: 오류 응답 본문은 버림)
  if out=$(curl -fsS --max-time 10 "$URL/api/health" 2>&1); then
    body=$out
    ok=1
    break
  fi
  err=$out
  i=$((i + 1))
  [ "$i" -lt "$RETRIES" ] && sleep "$INTERVAL"
done
if [ "$ok" = 1 ]; then
  echo "[site-check] health ok"
  incident resolve site "$now 점검: \`$URL/api/health\` 정상 — 복구 확인"
else
  fail=1
  echo "[site-check] health 실패: $err"
  # 응답이 오긴 했으면(503 — 디스크 부족·쓰기 실패·DB 다운) 어떤 항목인지 본문을 함께(-f는 본문을 버린다).
  detail=$(curl -sS --max-time 10 "$URL/api/health" 2>&1 || true)
  incident open site "사이트 응답 없음" "$now 점검: \`$URL/api/health\`가 ${RETRIES}회 연속 실패했습니다.

\`\`\`
$err
$detail
\`\`\`

확인: 서버에서 \`cd /srv/byjang && docker compose ps && docker compose logs --tail=80 web\`"
fi

# 1-1) 앱 내부 예약 작업(예약 발행·보존 정리) — 헬스 응답의 jobs. 실패가 로그에만 남아(컨테이너 로그는 회전)
# 며칠씩 멈춰도 몰랐다. jobs가 없는 예전 응답은 정상으로 본다. 헬스 자체가 실패했으면 판단하지 않는다.
if [ "$ok" = 1 ]; then
  case "$body" in
    *'"jobs":"stale"'*)
      fail=1
      jobs=$(printf '%s' "$body" | sed -n 's/.*"staleJobs":\[\([^]]*\)\].*/\1/p' | tr -d '"' | sed 's/,/, /g')
      echo "[site-check] 예약 작업 멈춤: $jobs"
      incident open scheduler "예약 작업 멈춤" "$now 점검: 앱 내부 예약 작업이 기준 시간 동안 한 번도 성공하지 못했습니다: **${jobs}**.

확인: 서버에서 \`cd /srv/byjang && docker compose logs --since 48h web | grep -E 'scheduler|retention'\` (배포 전 로그는 \`zcat logs/web-*.log.gz | grep -E 'scheduler|retention'\`)
(publish-due=예약 발행·새 글 알림, retention=보존 정리. 컨테이너를 재시작하면 상태가 초기화되지만 원인은 로그에서.)"
      ;;
    *)
      incident resolve scheduler "$now 점검: 예약 작업 정상 — 복구 확인"
      ;;
  esac
fi

# 2) HTTPS 인증서 만료 — 남은 기간은 openssl -checkend로 판정(날짜 파싱 없이 GNU·BSD 공통).
pem=$(echo | openssl s_client -servername "$host" -connect "$host:443" 2>/dev/null) || pem=""
if ! printf '%s\n' "$pem" | grep -q "BEGIN CERTIFICATE"; then
  fail=1
  echo "[site-check] 인증서를 받지 못함"
  incident open cert "HTTPS 인증서 확인 실패" "$now 점검: \`$host:443\`에서 인증서를 받지 못했습니다. nginx·인증서 상태를 확인하세요."
else
  end=$(printf '%s\n' "$pem" | openssl x509 -noout -enddate | cut -d= -f2)
  if printf '%s\n' "$pem" | openssl x509 -noout -checkend $((WARN * 86400)) >/dev/null; then
    echo "[site-check] 인증서 만료일 $end"
    incident resolve cert "$now 점검: 인증서 만료일 $end — ${WARN}일 넘게 남음, 복구 확인"
  else
    fail=1
    echo "[site-check] 인증서 만료 임박: $end"
    incident open cert "HTTPS 인증서 만료 임박" "$now 점검: \`$host\` 인증서 만료일 **$end** (기준 ${WARN}일 이내).

자동 갱신(certbot)이 멈췄을 수 있습니다. 서버에서 \`sudo certbot renew --dry-run\`, \`systemctl list-timers | grep certbot\` 확인."
  fi
fi

# 3) 서버 디스크 — 디스크가 차면 DB 쓰기·업로드·백업이 모두 멈춘다(한 번 겪은 장애). 값이 없으면 건너뜀.
if [ -n "${DISK_USED_PCT:-}" ]; then
  warn="${DISK_WARN_PCT:-85}"
  if [ "$DISK_USED_PCT" -ge "$warn" ]; then
    fail=1
    echo "[site-check] 디스크 사용률 ${DISK_USED_PCT}%"
    incident open disk "서버 디스크 부족" "$now 점검: 서버 디스크 사용률 **${DISK_USED_PCT}%** (기준 ${warn}%).

\`\`\`
${DISK_INFO:-}
\`\`\`

정리 후보: \`docker image prune -af\`, \`data/backups\`의 오래된 백업, \`docker compose logs\` 크기."
  else
    echo "[site-check] 디스크 사용률 ${DISK_USED_PCT}%"
    incident resolve disk "$now 점검: 디스크 사용률 ${DISK_USED_PCT}% — 복구 확인"
  fi
fi

# 4) 백업 최신성 — 백업 워크플로가 아예 돌지 않으면(예약 꺼짐 등) 실패도 없어 알림이 가지 않는다. 값이 없으면 건너뜀.
if [ -n "${BACKUP_AGE_HOURS:-}" ]; then
  max="${BACKUP_MAX_AGE_HOURS:-48}"
  if [ "$BACKUP_AGE_HOURS" -gt "$max" ]; then
    fail=1
    echo "[site-check] 마지막 성공 백업 ${BACKUP_AGE_HOURS}시간 전"
    incident open backup-stale "DB 백업이 오래됨" "$now 점검: 마지막으로 성공한 DB 백업이 **${BACKUP_AGE_HOURS}시간 전**입니다(기준 ${max}시간).

예약 실행이 꺼졌을 수 있습니다(공개 저장소는 60일간 활동이 없으면 꺼짐) — Actions 탭에서 \`DB Backup\`을 확인하고 수동 실행: \`gh workflow run backup.yml\`."
  else
    echo "[site-check] 마지막 성공 백업 ${BACKUP_AGE_HOURS}시간 전"
    incident resolve backup-stale "$now 점검: 마지막 성공 백업 ${BACKUP_AGE_HOURS}시간 전 — 복구 확인"
  fi
fi

exit "$fail"
