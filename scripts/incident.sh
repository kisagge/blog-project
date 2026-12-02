#!/bin/sh
# 장애 알림: GitHub 이슈(라벨 incident)로 열고·누적하고·닫는다. 워크플로 러너에서 gh CLI로 실행.
# 사용: incident.sh open <키> <제목> <본문>   — 같은 키의 열린 이슈가 있으면 댓글로 누적, 없으면 새 이슈
#       incident.sh resolve <키> <본문>        — 열린 이슈가 있으면 복구 댓글 후 닫음
# 이슈 제목은 "[장애:<키>] <제목>" — 키(deploy·backup·site·cert 등)로 같은 장애를 한 이슈에 모은다.
# env: GH_TOKEN(issues: write), GH_REPO(owner/repo), INCIDENT_ASSIGNEE(담당자 — 지정해야 메일·앱 알림이 확실히 감),
#      INCIDENT_QUIET=1(이미 열린 이슈엔 댓글도 달지 않음 — 매일 점검처럼 반복 확인에서 알림 폭주 방지)
set -eu

usage() {
  echo "사용: $0 open <키> <제목> <본문> | resolve <키> <본문>" >&2
  exit 2
}
[ $# -ge 1 ] || usage
case "$1" in
  open) [ $# -eq 4 ] || usage ;;
  resolve) [ $# -eq 3 ] || usage ;;
  *) usage ;;
esac
cmd="$1"
prefix="[장애:$2]"

# 같은 키의 열린 이슈 번호(없으면 빈 값).
open_issue() {
  gh issue list --label incident --state open --limit 100 --json number,title \
    --jq ".[] | select(.title | startswith(\"$prefix\")) | .number" | head -n1
}

if [ "$cmd" = open ]; then
  gh label create incident --color B60205 --description "자동 장애 알림" >/dev/null 2>&1 || true
  existing=$(open_issue)
  if [ -n "$existing" ]; then
    if [ "${INCIDENT_QUIET:-0}" = 1 ]; then
      echo "[incident] $prefix #$existing 이미 열려 있음"
      exit 0
    fi
    gh issue comment "$existing" --body "$4"
    echo "[incident] $prefix #$existing 에 댓글 추가"
    exit 0
  fi
  set -- --title "$prefix $3" --label incident --body "$4"
  if [ -n "${INCIDENT_ASSIGNEE:-}" ]; then
    set -- "$@" --assignee "$INCIDENT_ASSIGNEE"
  fi
  gh issue create "$@"
  exit 0
fi

existing=$(open_issue)
if [ -z "$existing" ]; then
  echo "[incident] 열린 $prefix 이슈 없음"
  exit 0
fi
gh issue comment "$existing" --body "$3"
gh issue close "$existing"
echo "[incident] $prefix #$existing 복구 — 닫음"
