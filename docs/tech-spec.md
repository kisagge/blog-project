# 기술 개요 — BY Playground

개인 블로그(공개 피드 + 회원 커뮤니티 + 관리자 CMS)를 직접 설계·구현하고 자체 서버(AWS Lightsail)에 Docker로 배포·운영한 프로젝트. 개발부터 CI/CD, 인프라 운영까지 1인이 담당.

> 영문: [tech-spec.en.md](tech-spec.en.md)

## 1. 요약

- **유형**: 개인 풀스택 웹앱 — 공개 피드 · 던파 캐릭터 쇼케이스 · 회원 커뮤니티(댓글·좋아요·알림) · 관리자 CMS
- **스택**: Next.js 16 (App Router · Server Actions) · React 19 · Prisma 7 + SQLite · Tailwind v4 · TypeScript
- **인프라**: Docker · AWS Lightsail · nginx · GitHub Actions (CI/CD)
- **규모**: 단일 저장소, SQLite 단일 DB, 컨테이너 1개로 운영하는 경량 구성

## 2. 아키텍처

```
방문자/회원 ─ HTTPS(HTTP/2) ─> nginx ──┬─ /uploads/*  → 디스크 볼륨에서 직접 서빙(정적)
                               └─ /*          → Next.js (next start, :3010, loopback)
                                                   │
                                  proxy.ts ─ 전역 IP 속도 제한 + /admin 가드
                                                   │
                                  Server Actions / RSC
                                       │                    │
                          Prisma 7(어댑터) → SQLite     web-push → 브라우저 푸시
                                                            nodemailer(SMTP) → 메일

CI/CD: main push → GitHub Actions
        test(tsc·eslint·vitest) → 이미지 빌드·GHCR 푸시 → SSH 배포(pull & compose up + migrate deploy)
```

- **렌더링**: 공개 목록은 첫 페이지를 서버 렌더(SEO·초기 응답), 이후 클라이언트가 Server Action으로 증분 로드.
- **인증·권한**: jose로 서명한 JWT 세션 쿠키. 세션은 `admin | member` 유니온. `proxy.ts`(Next 16 미들웨어, Node 런타임)가 `/admin`을 보호하고 전역 요청 속도 제한을 적용.
- **파일**: 업로드 이미지는 볼륨에 저장하고 nginx가 앱을 거치지 않고 직접 서빙.

## 3. 기술 스택

| 영역       | 기술                            | 버전       | 선택 이유                                                              |
| ---------- | ------------------------------- | ---------- | ---------------------------------------------------------------------- |
| 프레임워크 | Next.js (App Router)            | 16.4.5     | Server Actions·RSC로 API 레이어 없이 데이터 변경 처리                  |
| UI         | React / Tailwind CSS            | 19.3 / v4  | —                                                                      |
| ORM/DB     | Prisma / SQLite                 | 7.10 / —   | 드라이버 어댑터(better-sqlite3 12.10)로 런타임 쿼리 엔진 바이너리 제거 |
| 인증       | jose (JWT)                      | 6.2        | 미들웨어에서도 검증 가능한 경량 서명                                   |
| 콘텐츠     | react-markdown + remark-gfm     | 10.1 / 4.0 | 본문 마크다운 렌더                                                     |
| 검증       | zod                             | 4.6        | 폼·업로드 입력 검증                                                    |
| 알림/메일  | web-push / nodemailer           | —          | VAPID 웹 푸시 · SMTP(SES) 트랜잭션 메일                                |
| 정렬 UI    | @dnd-kit                        | —          | 던파 캐릭터 드래그 정렬                                                |
| 테스트     | Vitest                          | 5.1        | 순수 로직 + 임시 SQLite 통합 테스트                                    |
| 빌드/배포  | Docker · GitHub Actions · nginx | —          | GHCR 이미지 + SSH 배포                                                 |

## 4. 주요 엔지니어링

### 4.1 컨테이너 이미지 최적화 — 2.05GB → 876MB (−57%)

배포가 느려 행/타임아웃되는 문제를 추적해, 런타임 이미지를 분석하고 세 가지 비대화 원인을 제거.

- **prod 의존성 분리**: 런너에서 `pnpm install --prod`로 dev 의존성 제외 (node_modules 934MB→676MB).
- **빌드 툴 격리**: `python3/make/g++`를 빌드 전용 스테이지로 분리, 런타임엔 컴파일된 네이티브 바이너리만 복사.
- **레이어 중복 제거**: `chown -R`이 overlay FS에서 node_modules 전체(~640MB)를 새 레이어로 복제하던 것을 `COPY --chown`으로 대체.
- **결과**: 배포 시 첫 pull 시간 **10분 32초 → 37초**. 로컬에서 실제 컨테이너로 마이그레이션·쿼리·업로드까지 검증 후 반영.

### 4.2 배포 파이프라인 진단·안정화

운영 중 발생한 배포 장애를 로그·시스템 지표로 원인 규명하고 단계적으로 보강.

- **디스크 고갈**: 누적된 미사용 이미지로 `/`가 차서 레이어 압축 해제가 정지 → `pull` 전 정리 단계 추가 + 단계별 계측 로깅.
- **메모리 부족(OOM)**: 512MB 인스턴스에서 배포 중 OOM으로 컨테이너 사망(→ 504) → 스왑 2GB 추가로 해소, 인스턴스 증설 권고.
- **배포 워크플로**: `test → build/push(GHCR) → SSH 배포(+ `prisma migrate deploy`)`. 수동 트리거(workflow_dispatch) 지원, 타임아웃으로 실패 가시화.
- **배포 안전장치(`scripts/deploy-remote.sh`)**: 이전 배포는 SSH로 `compose pull && up -d`만 해서 ① 연속 머지 시 실행이 겹치면 빌드가 늦은 **구버전이 신버전을 덮어쓸** 수 있고(레지스트리 `:latest` 경합) ② 마이그레이션 전 백업이 없었으며 ③ 컨테이너가 떠도 실제로 healthy인지 확인하지 않았고 ④ 엔트리포인트의 마이그레이션 출력이 로그에 남지 않았다. → 배포 잡 `concurrency`(진행 중 배포 유지) + 이후 코드 커밋이 있으면 건너뛰기(문서 커밋만 뒤따르면 배포), **커밋 이미지 `:sha`를 받아 로컬 `:latest`로 지정**(손으로 복사한 서버 `compose.yaml` 무수정), 기동 전 실행 중 컨테이너에서 **DB 백업(실패 시 중단)**, compose 버전 무관하게 `docker inspect` 헬스 폴링(최대 3분, 실패 시 로그 출력), 기동 로그·러너의 외부 헬스 확인. 원격 단계를 스크립트로 빼 `script_path`로 전달해 **가짜 docker로 순서·실패 경로를 단위 테스트**하고, 로컬 레지스트리 + 실제 Docker로 최초 배포·갱신 배포·불량 이미지 실패까지 e2e 확인. (`appleboy/ssh-action@v1`에 없는 `script_stop` 입력도 제거 — 무시되던 값.) **첫 실전 배포에서 발견**: 서버 `compose.yaml`이 healthcheck 도입 전 사본이라 컨테이너에 `.State.Health`가 없어 `{{.State.Health.Status}}` 템플릿이 오류 → 상태 `unknown`으로 3분 대기 후 실패(앱은 정상 기동). e2e가 레포의 compose(healthcheck 있음)를 써서 놓친 조건이라, 상태·헬스를 `{{.State.Status}} {{if .State.Health}}…{{else}}none{{end}}`로 함께 읽고 healthcheck가 없으면 컨테이너 안에서 `node` fetch로 `/api/health`를 직접 확인, 컨테이너가 종료·재시작 루프면 즉시 실패하도록 수정. 운영과 같은 조건(healthcheck 없는 compose + `node:24-slim`)으로 e2e 재검증(크래시 이미지 8초 만에 실패 판정).
- **배포 실패 자동 롤백**: 헬스 실패 시 사람이 SSH로 이전 sha를 수동 배포하기 전까지 사이트가 내려가 있었다. 배포 직전 컨테이너의 **이미지 id를 먼저 기록**(컨테이너가 쓰는 중이라 `image prune`에도 남음)하고, 실패하면 그 이미지를 `:latest`로 되돌려 재기동한다. 이미지만 되돌리면 부족한 경우를 로컬에서 확인했다 — 새 마이그레이션이 **성공**했으면 옛 버전의 `migrate deploy`는 "No pending migrations"로 통과하지만, **실패로 기록**되면 `P3009`로 옛 버전도 뜨지 못한다. 그래서 배포 전 백업(경로를 백업 출력에서 받음)과 현재 DB의 `_prisma_migrations`(이름·완료 여부)를 이전 이미지의 일회성 컨테이너(`compose run --entrypoint sh -s`, sqlite3 포함)에서 비교해 **다를 때만** 현재 DB를 `failed-deploy-*.db`로 보존하고 복원한다(새 스키마 기준 WAL 제거 포함) — 같으면 DB를 건드리지 않아 배포 이후 데이터도 그대로. 서버엔 이 스크립트만 전달되므로 DB 단계는 heredoc으로 인라인하고, 테스트는 그 블록을 꺼내 **실제 sqlite3로** 실행한다. 롤백 성공도 종료 코드는 실패(알림 대상). 실제 Docker + 로컬 레지스트리 + 운영 이미지(#269→#270)로 e2e: 마이그레이션 적용 후 죽는 이미지 → 복원·이전 버전 healthy·실패 시점 DB 보존 / 마이그레이션 없이 죽는 이미지 → DB 유지 / 정상 이미지 → 롤백 없이 배포.
- **서버 compose 동기화·로그 회전(O3)**: 서버 `compose.yaml`은 초기에 손으로 복사한 사본이라 레포 변경(healthcheck, `UPLOAD_DIR=/data/uploads`)이 반영된 적이 없었다 — 서버 `.env`가 `.env.example`의 상대 경로(`data/uploads`)를 따르면 업로드가 볼륨이 아닌 **컨테이너 안에 저장돼 재배포마다 사라지는** 조건. 워크플로가 레포 compose를 base64로 넘기면 배포 스크립트가 `docker compose config`로 검증 → 다르면 백업·diff 기록 → 교체. 같은 경로로 `json-file` 로그 회전(10MB×3, 기본은 무제한)도 적용. 실제 Docker e2e로 옛 compose → 동기화 후 컨테이너의 `LogConfig`(`max-size:10m max-file:3`)·health(`healthy`)·`UPLOAD_DIR`(`/data/uploads`) 확인.
- **오류 요청 맥락(`onRequestError`)**: `next start`는 서버 오류의 스택·digest를 이미 컨테이너 로그에 남기지만(실측) 어느 요청인지가 없어, `instrumentation.ts`가 `[request-error] 메서드 경로 route= type= digest=`를 한 줄 덧붙인다 — 오류 화면의 digest로 로그를 바로 찾는다. 쿼리는 기록하지 않음(토큰 등).
- **CI 위생 게이트**: test 잡이 `tsc → eslint → prettier --check → vitest → pnpm audit(--prod --audit-level moderate)`를 통과해야 빌드·배포로 진행. 포맷·**moderate 이상 런타임 취약점** 회귀를 머지 전 차단(취약점 0건 달성 후 critical → moderate로 강화. dev 의존성은 배포 산출물에 없어 게이트 제외, Dependabot이 처리).
- **의존성 자동화**: `.github/dependabot.yml`이 npm·GitHub Actions·Docker 베이스이미지를 주간 점검, minor/patch는 그룹 PR 1개로 묶고 major는 개별 PR로 분리(공급망·핀 회귀 차단, PR 노이즈 최소화).
- **액션 SHA 고정**: 워크플로의 외부 액션이 `@v7` 같은 태그를 가리켜, 태그가 다른 커밋으로 옮겨지면(액션 저장소 탈취 등) 다음 실행부터 그 코드가 **배포 SSH 키·GHCR 토큰·백업 공개키가 있는 잡**에서 돌 수 있었다. 모든 `uses:`를 40자 커밋 SHA로 고정하고 정확한 버전을 주석(`# v7.0.1`)으로 남겼다 — Dependabot github-actions가 SHA와 주석을 함께 올린다. 고정이 풀린 `uses:`가 다시 들어오지 않게 워크플로 파일을 읽는 가드 테스트(`scripts/workflows-pinned.test.ts`)를 둔다.
- **헬스체크 + 행 감지**: `/api/health`가 `SELECT 1` DB 핑까지 확인(상태 문자열만 반환, 내부정보 미노출)하고 `compose.yaml` `healthcheck`가 30초마다 프로브 — `restart: unless-stopped`가 못 잡는 "응답은 살아있되 DB가 죽은 행" 상태를 감지해 컨테이너를 unhealthy로 표시·재시작 유도. 런타임 이미지에 curl/wget이 없어 **node 글로벌 fetch**로 프로브, `start_period`로 `migrate deploy`+`next start` 기동 시간 확보. 헬스는 `proxy.ts` matcher에서 제외해 IP 레이트리밋·`/admin` 가드를 우회(프로브가 항상 응답).
- **관리자 감사 로그**: 거버넌스 액션(글 CRUD·공개범위, 회원 승인/거절/차단, 신고 숨김/복구/기각, 시리즈 CRUD, 점검모드, 관리자 닉네임)을 `logAudit`로 `AuditLog`에 append. 관리자는 싱글톤이라 "누가"는 자명 → **무엇·언제 + 작성 시점 요약 스냅샷**(대상 삭제돼도 보존)을 `/admin/audit`에서 최신순 열람. `logAudit`은 best-effort(throw 안 함)라 감사 실패가 거버넌스 액션을 막지 않음.

### 4.3 Prisma 7 드라이버 어댑터

Prisma 7이 내장 쿼리 엔진을 제거함에 따라 `@prisma/adapter-better-sqlite3` 드라이버 어댑터를 도입. 런타임 쿼리에 Rust 엔진 바이너리가 불필요해져 4.1의 이미지 슬림화와 함께 의존성·크기를 추가로 절감.

- **동시성 튜닝**: SQLite를 **WAL 모드**로 전환(`PRAGMA journal_mode=WAL`, 파일 레벨 영구)해 쓰기(조회수 트래킹·댓글·좋아요)가 읽기를 막지 않게 했고, `busy_timeout`은 어댑터 `timeout`으로 명시(5000ms). 좋아요/댓글 좋아요 토글은 `find→토글→count`를 **`$transaction`으로 원자화**해, 동시 토글이 await 사이에 인터리빙돼 카운트가 어긋난 채 SSE로 브로드캐스트되는 것을 방지. 조회수도 **View 기록 + `viewCount` 증가를 한 `$transaction`**으로 묶어(증가 실패 시 둘 다 롤백) 드리프트·고아 View를 방지. 알림 미읽음 카운트(벨 배지)는 `@@index([userId, readAt])`로 부분 스캔 제거.

### 4.4 회원 시스템 — 승인 흐름 + 역할 유니온 세션

비밀번호만으로 들어가는 단일 관리자에서, 가입·승인 흐름을 가진 외부 회원으로 인증을 확장.

- **세션 유니온**: 쿠키 페이로드를 `{role:"admin"} | {role:"member", userId, nickname}` 유니온으로 모델링. 분배형 `Omit` 유틸로 member 전용 필드를 잃지 않고 직렬화.
- **세션 무효화(`User.sessionVersion`)**: 처음엔 `getViewerRole`이 JWT만 봐서, 차단·비밀번호 재설정 후에도 남은 토큰으로 **최대 7일 회원 공개 글을 열람**할 수 있었다(탈취된 세션도 재설정으로 끊을 수 없음). 회원 토큰에 발급 시점 버전 `sv`를 싣고, `lib/dal.ts`가 요청당 1회(React `cache`) PK 조회로 **버전·상태**를 확인 — 행이 없거나 버전이 다르면 세션 무효, 승인 상태가 아니면 뷰어 권한 `anon`. 버전은 **비밀번호 재설정·변경·차단 시 +1**(차단 해제 후엔 다시 로그인). `sv` 없는 옛 토큰은 0으로 간주해 배포 시 기존 로그인은 유지(마이그레이션 기본값 0). 관리자 세션도 같은 방식 — 아래 "관리자 세션 무효화".
- **승인 흐름**: 가입은 `pending` 생성 → 관리자 승인 시 `approved`. 거절은 행을 지우지 않고 `rejected` + 사유 기록 → 같은 이메일 재신청 시 같은 행을 `pending`으로 되돌려 과거 사유를 관리자에게 보존. 새 신청은 관리자에게 **인앱 알림 + 웹 푸시**(승인 대기 화면 링크)로 알리고 관리자 메뉴 "회원"에 대기 수 배지를 단다. 승인·거절 결과는 신청자에게 **메일**(공용 브랜드 템플릿 `lib/email-template.ts` — 닉네임은 HTML 이스케이프, 거절 사유는 관리자 참고용이라 담지 않고 재신청 안내). 알림·메일은 best-effort로 실패해도 가입 접수·승인 처리를 되돌리지 않는다.
- **비밀번호 재설정**: 6자리 코드를 메일로 발송(scrypt 해시 저장, 평문 미보관), 3분 만료 + 시도 횟수 제한 + 재발송 쿨다운(메일 폭탄 방지). 코드 메일은 **브랜드 HTML 템플릿**(테이블 레이아웃·인라인 스타일·외부 리소스 0의 이메일 클라이언트 안전 마크업, `lib/email-template.ts` 순수 함수) + **텍스트 폴백** 동시 발송. SMTP 미설정 환경에선 콘솔 로그로 폴백해 로컬 개발을 막지 않음 — 단 운영(`NODE_ENV=production`)에선 코드와 전체 이메일을 남기지 않고 가린 주소·제목만(로그를 보는 사람이 남의 계정 재설정·가입 인증을 가로채지 못하게).
- **가입 이메일 인증**: 가입 신청에 이메일 소유 확인이 없어 ① 남의 이메일로 신청을 먼저 넣으면 진짜 주인이 "이미 신청 중"으로 막혔고 ② 거절된 신청은 이메일만 알면 누구나 재신청해 비밀번호를 덮어쓸 수 있었다. SMTP가 설정돼 있으면 신청을 **미인증**(`User.emailVerifiedAt` null)으로 만들고 6자리 코드(10분, scrypt 해시, 시도는 검증 전 원자적 선점 5회, 60초 재발송 쿨다운 — 재설정 코드와 같은 방식, 이메일당 발급·확인 + IP당 확인 한도)를 보낸 뒤, 인증해야 **승인 대기 목록·개수·배지·승인 대상**이 되고 관리자 알림도 그때 간다(승인 액션도 서버에서 미인증 거부). **미인증 신청 중인 이메일로 다시 신청하면 덮어쓴다** — 코드는 그 메일함에만 가므로 선점자는 인증할 수 없고 주인은 막히지 않는다. 거절 후 재신청도 다시 인증. 하루 안에 인증하지 않은 신청과 묵은 코드는 보존 정리가 지운다. SMTP가 없으면 인증을 요구하지 않는다(요구하면 가입이 막힘 — Turnstile과 같은 원칙). 마이그레이션은 기존 회원·신청을 가입 시각으로 인증 처리(옛 마이그레이션까지만 적용한 DB에 행을 넣고 새 마이그레이션을 적용해 확인). 인증 단계는 세션과 분리된 서명 쿠키로 잇는데, **완료해도 쿠키를 지우지 않고 `verified`로 표시** — 서버 액션에서 쿠키를 바꾸면 현재 페이지가 다시 그려져, 지우면 그 재렌더가 가입 화면으로 보내 완료 안내가 사라졌다(실브라우저에서 발견). 가짜 SMTP 서버로 선점 → 주인 재신청 → 코드 수신 → 틀린 코드·맞는 코드 → 승인 대기·알림까지 확인.
- **메일 발송 상태·테스트(관리자 설정)**: SMTP가 빠지거나 자격증명이 틀려도 메일은 조용히 콘솔로 폴백하거나 사용자가 "코드가 안 와요"라고 할 때만 드러났다. 설정 화면에 `smtpStatus()` 요약(서버·포트·TLS/STARTTLS·보내는 주소, 사용자명은 앞 4자·뒤 2자만, 비밀번호는 설정 여부만)과 **테스트 메일 보내기**를 두어, 실제 발송 경로(같은 transport)로 SMTP 서버의 응답(인증 실패·수신 거부 등)을 그대로 보여 준다(200자에서 자름). 외부로 메일이 나가는 동작이라 10분 5회 한도 + 감사 로그. 미설정이면 설정 안내만(폼 숨김). 로컬 가짜 SMTP 서버로 성공(수신 확인)·수신 거부(550 메시지 표시, 입력 유지)·형식 오류(필드 연결)·미설정 표시를 실브라우저로 확인했고, 화면 HTML에 비밀번호·사용자명 원문이 없는지도 확인.
- 비밀번호 해시는 표준 라이브러리 `scrypt`(`salt:hash`)로 자체 구현, 외부 의존성 없이 검증.
- **회원 탈퇴(익명화 + 선택 삭제)**: 회원 행을 지우면 남의 답글·내 글에 달린 남의 댓글까지 끊기므로, 행은 남기고 **개인정보만 익명화**(`lib/withdrawal.ts` — 이메일을 예약 도메인 묘비 주소로, 비밀번호 `-`, 닉네임 "탈퇴한 회원", 자기소개·아바타·알림 설정 제거, `role`/`status` `withdrawn`, `sessionVersion`+1로 모든 기기 로그아웃). 글·댓글·좋아요·반응은 보존하고 작성자 링크는 회원일 때만(탈퇴 회원 프로필 404). 사적인 데이터(임시저장·팔로우 양방향·알림·푸시 구독·저장·재설정 코드·아바타 파일)는 삭제, 본인이 고르면 **내 글도 삭제**(본문 이미지 포함). 탈퇴는 비밀번호 재확인 + 확인 체크 + 회원당 요청 제한. **차단 회원**은 로그인할 수 없어 관리자가 대행하고, 이메일을 원문 없이 **SHA-256 해시(`BlockedEmail`)**로만 남겨 같은 이메일 재가입(차단 회피)을 막는다(일반 탈퇴는 재가입 허용). "탈퇴한 회원" 닉네임은 예약(사칭 방지).
- **로그인 상태 비밀번호 변경**(`/account/password`): 현재 비밀번호 확인(회원당 5회/10분 — 탈취된 세션으로 현재 비밀번호를 대입하지 못하게) 후 교체하고 `sessionVersion`+1로 **다른 기기의 로그인을 모두 끊는다**. 같은 버전 증가가 지금 쓰는 세션도 무효화하므로, 액션이 **새 버전으로 이 기기 세션을 다시 발급**해 로그인을 유지한다. 바뀐 뒤 가입 이메일로 **변경 안내 메일**(본인이 아니면 재설정 링크 — 세션을 가로챈 사람이 비밀번호를 바꿔도 주인이 알 수 있게, 발송 실패는 변경을 막지 않음). 새 비밀번호는 가입과 같은 규칙 + 현재와 달라야 함, 현재 비밀번호 칸은 형식 검사 없이 확인만(예전 규칙의 비밀번호도 있음). 폼에 숨긴 `autocomplete="username"` 칸을 둬 비밀번호 관리자가 계정을 알아보게 함.
- **프로필 bio·아바타**: 회원이 `/account`에서 자기소개(160자)와 아바타를 편집해 `/u/[id]`에 표시. 아바타는 **회원 업로드**(관리자 전용 `uploadImage`와 별개 — 저장 로직을 `lib/save-image.ts` `saveImage`로 공유하고 가드만 `getMemberSession`+회원별 레이트리밋으로 교체). `avatarUrl`은 외부 URL·`javascript:` 주입을 막기 위해 **`/uploads/<uuid>.<ext>` 로컬 경로만** zod로 검증, 빈값은 제거. 표시는 이미지 없으면 닉네임 이니셜 플레이스홀더(공용 `Avatar`). 업로드는 선언 MIME뿐 아니라 **매직바이트**(`sniffImageType`)로 실제 내용을 검증해 위장 파일을 차단하고(관리자·회원 공통), 아바타 교체·제거 시 **이전 파일을 디스크에서 정리**(`deleteUpload`).
- **업로드 소유 기록(`Upload` 테이블)**: 아바타 검증이 URL **형식**만 봐서, 다른 회원 아바타나 관리자 본문 이미지 URL을 아바타로 지정한 뒤 교체·제거하면 **그 파일이 디스크에서 삭제**됐다. 업로드마다 `Upload(name, ownerId, kind)`를 남기고(`lib/uploads.ts` `saveOwnedImage` — 기록 실패 시 파일도 삭제), 아바타 지정은 **본인이 아바타로 올린 파일**만(`canUseAsAvatar`), 교체 시 삭제도 **본인 기록과 일치할 때만**(`deleteOwnedUpload`). 본문 이미지(`post`)는 교체 삭제로 글이 깨지므로 아바타로 쓸 수 없다. 기존 파일은 **백필하지 않음** — 이미 남의 파일을 지정해 둔 경우 소유권이 넘어가지 않게, 기록 없는 현재 아바타는 유지만 허용하고 지우지 않는다(고아 파일 정리는 후속). 같은 파일을 쿼리(`?w=&h=`)만 바꿔 저장하면 쓰는 중인 파일을 지우던 문제도 파일명 비교로 수정. 저장 시 아바타 검증 실패는 폼에 `role="alert"`로 표시(업로드 입력과 `aria-describedby` 연결).
- **업로드 보호(사진 속 정보 제거·회원별 용량 상한)**: ① 업로드 파일을 받은 그대로 저장해, 휴대폰 사진의 **촬영 위치(GPS)·기기·시각**(EXIF/XMP)을 공개 주소에서 그대로 내려받을 수 있었다 → 저장 직전 `lib/strip-metadata.ts`가 화상 데이터는 건드리지 않고(재인코딩 없음 — 화질·용량 그대로) 메타데이터 덩어리만 빼서 다시 잇는다. JPEG는 APP1(EXIF·XMP)·APP13(IPTC)·주석·MPF 색인과 **EOI 뒤에 붙은 보조 이미지**(깊이·HDR 맵 — 자체 EXIF를 가짐)를 지우고, 지우면 세로 사진이 눕는 **방향 값만 최소 EXIF로 다시 넣는다**(EXIF가 여럿이면 디코더처럼 첫 것 기준). ICC 색 프로필·JFIF·Adobe 세그먼트는 유지. PNG는 tEXt·zTXt·iTXt·eXIf·tIME와 IEND 뒤 데이터, WebP는 EXIF·XMP 청크(+VP8X 플래그 해제·RIFF 크기 재계산). 구조를 끝까지 따라가지 못한 파일은 **거부**(정보가 남았을 수 있는 원본을 두지 않음) — 이 검사로 테스트용 1×1 PNG의 청크 길이 오류도 드러나 바로잡았다. 관리자 업로드에도 적용. ② 요청 한도(10분 30장)만으론 하루 수십 GB까지 올릴 수 있었다 → `Upload.size`(정리 후 저장 크기)를 기록하고 회원별 **최근 24시간 50MB·전체 1GB** 상한(관리자 제외). 한도를 넘으면 파일을 쓰기 전에 거부. 도입 전 업로드는 크기 0으로 계산(백필 없음 — 한도를 넉넉히 잡은 이유). 실제 시스템 JPEG 3장에 위치 정보를 심어 제거 후 **디코드 픽셀이 동일**함과 비밀 문자열 0건을, 프로덕션 빌드에서 회원 글쓰기 업로드로 저장 파일·기록 크기·한도 초과 안내(`role="alert"`)·거부 시 파일 미생성을 확인.
- **기존 업로드 1회 정리(`lib/upload-sweep.ts`)**: 업로드 시 제거는 그 뒤 파일에만 적용돼, 이미 올라간 사진엔 위치 정보가 남고 크기 기록(0)도 용량 합산에서 빠졌다 → 하루 1회 보존 정리가 처음 돌 때 업로드 폴더를 한 번 훑어 메타데이터를 지우고(임시 파일 → rename으로 원자적 교체, **수정 시각은 원래대로** — 고아 정리 유예가 다시 시작되지 않게) 크기가 0인 기록을 실제 크기로 채운다. 구조를 해석하지 못한 파일은 그대로 두고 이름을 보고. 끝나면 업로드 폴더에 완료 표시(`.metadata-sweep-done`, 결과 JSON)를 남겨 다시 돌지 않고, 파일 하나라도 오류면 표시 없이 다음 날 재시도(처리된 파일은 그대로 통과 — 멱등). 결과는 **관리자 감사 로그**(`site.upload-sweep`)에 요약돼 서버 접속 없이 확인. 업로드 폴더는 매일 오프사이트 백업에 포함돼 되돌릴 지점이 있다. 프로덕션 빌드에서 기동 10분 뒤 실제 JPEG·PNG·깨진 파일이 섞인 폴더로 실행해 확인.
- **회원 본문 이미지 업로드**: 회원 글 에디터도 아바타와 같은 `saveImage` 인프라(`getMemberSession`+`postImageUpload` 레이트리밋+매직바이트)로 본문 이미지를 업로드. 제어 컴포넌트 textarea라 `spliceText`(순수)로 커서 위치에 `![](…?w&h)`를 삽입하고 `setContent`로 상태·자동저장을 갱신 → #28의 CLS-safe 렌더(width/height·lazy)를 그대로 탄다. 파일 input은 `sr-only`+버튼 트리거로 키보드 접근.

### 4.5 공개 범위 3단계 접근 제어 (피드·던파 공용)

전체공개 / 회원공개 / 비공개(초안)를 SQLite에서 네이티브 enum 없이 앱 레이어 유니온 타입으로 구현하고, 단건과 목록에 일관 적용.

- **단일 판정 함수**: `checkAccess(visibility, role)`(단건: ok / members-only / not-found)와 `listableVisibilities(role)`(목록 필터)로 규칙을 한 곳에 모아 피드·던파가 공유.
- 비공개는 비어드민에게 **404**(존재 자체 숨김), 회원공개는 비로그인에게 **가입 유도 게이트**, 관리자는 비공개 초안까지 목록·상세에서 열람(목록엔 "비공개" 배지). 비공개 글은 공유 버튼을 숨겨 무의미한 외부 링크 노출을 차단.
- 마이그레이션 시 기존 데이터의 의미를 보존(예: 기존 항목을 적절한 등급으로 이관)하도록 데이터 변환 SQL을 수동 작성.

### 4.6 댓글·좋아요·북마크

2뎁스 댓글(답글)과 피드·댓글 좋아요, 개인 북마크를 Server Action으로 구현.

- **액션 접근 게이트(`lib/feed-access.ts`)**: 서버 액션 인자는 클라이언트가 임의로 보낼 수 있는데, 댓글·좋아요·리액션·북마크·조회수 액션이 클라이언트가 준 `feedId`를 접근 확인 없이 써서 **비공개·숨김 글에 댓글을 달거나 회원공개 글 댓글을 비로그인이 조회**할 수 있었고, 알림 링크 slug도 클라이언트가 정했다. 글 상세와 같은 규칙(`canReadFeed`: 관리자 전부, 그 외 게시·미숨김·`checkAccess` 통과)을 `getReadableFeed`·`getReadableCommentFeed`로 공용화해 모든 액션과 `/api/feed-events`가 통과한 뒤 **DB의 feedId·slug만** 사용(댓글 단위 액션은 댓글이 실제로 속한 글 기준). 본인 댓글 삭제는 글이 나중에 숨겨져도 허용. 함께: 댓글 작성 회원당 30/10분, 재동기화 조회 상한 200·정렬/skip 정규화, 조회 기록 IP당 60/10분(쿠키 없이 반복 호출로 부풀리기 방지), 북마크 연타 시 유니크 충돌을 500 대신 저장됨으로 처리, 프로필 최근 댓글에서 숨김 글 제외. 실측: 캡처한 좋아요·댓글 요청의 글 id만 비공개·숨김 글로 바꿔 재전송 → 기록 0건·"글을 찾을 수 없습니다".

- 답글은 최상위 댓글에만 허용(깊이 검증), 삭제는 자식 유무에 따라 soft/hard 분기. 좋아요는 `(user, 대상)` 유니크로 토글. 작성자는 본인 댓글을 수정 가능(`editedAt` 기록 → "(수정됨)" 표시, SSE로 라이브 반영). 인기순 정렬에서 삭제 댓글은 좋아요 무관 하단(`deletedAt` nulls-first). 좋아요·리액션 버튼은 낙관 토글이 **실패(429 등) 시 롤백**(서버 미반영분만 되돌림, SSE가 카운트 권위 소스 — 댓글·피드 좋아요·리액션 공통). 정렬(인기순/최신순)은 `?sort=` URL 링크 + `key` 리마운트로 서버 정렬을 갈아끼우며(더보기·SSE resync도 같은 `sort` 재전달), 컨트롤은 `role="group"`+`aria-current`의 **접근성 세그먼트 토글**(활성 정렬을 스크린리더에 노출).
- **북마크(저장)**: 좋아요와 동형(`Bookmark` `(user, feed)` 유니크 토글)이나 **회원 전용·개인용**이라 공개 카운트·실시간(SSE) 없음 → 낙관 토글 + 디바운스만(admin은 저장 목록이 없어 버튼·액션에서 제외). `/account/saved`에서 저장 시각 최신순으로 모아보며(목록 카드 마크업은 `FeedCardItem`으로 공개 목록과 공유), 저장 후 비공개·숨김된 글은 회원 가시 범위 필터로 목록에서 제외.
- 관리자 작성 글의 알림 수신을 위해 로그인 불가한 **예약 관리자 User**(싱글톤)를 두어, 세션에 `userId`가 없는 관리자도 도메인 모델에서 작성자/수신자로 표현. 이 신원을 가로채지 못하게 예약 도메인(`@byjang.local`) 가입을 거부하고, 예약 행 보장 시 같은 이메일 행이 있어도 로그인 불가 해시·승인 상태로 덮어쓰며, 회원 로그인은 `role: member` 행만 허용(3중 방어).
- **댓글 이모지 리액션**: ♥ 좋아요와 **공존**하는 별도 모델(`CommentReaction` `(comment, user, emoji)` 유니크)로 고정 5종(👍 😂 😮 😢 🎉) 반응을 댓글·대댓글에 단다. 좋아요 토글과 **동형** — `$transaction`으로 토글+카운트 원자화, SSE `reaction` 이벤트로 카운트 라이브 전파(본인 `reacted`는 컴포넌트 낙관 상태가 소유 → 타인 반응이 내 토글을 덮어쓰지 않음). 집계는 `getReactionSummaries`가 `groupBy(commentId,emoji)` 1회로 묶어 노드에 부착(좋아요 `likedIds`와 동형, count>0만). 이모지 상수·라벨은 클라이언트 공용 모듈로 분리(`lib/reactions.ts`, DB 함수는 server-only). 칩은 `aria-pressed`, 추가 picker는 `aria-haspopup`/`aria-expanded`+`menuitemcheckbox`(Esc·바깥클릭 닫기·포커스 복귀). 클릭은 낙관 토글+500ms 디바운스(짝수 연타 no-op)이며, **액션 실패 시(글로벌 IP 429 등) 낙관 상태를 롤백**(인플라이트 중 재토글은 레이스 가드로 최신 의도 보존, follow 버튼과 동일 패턴).
- **글 이모지 리액션**: 같은 5종 세트를 **글(피드 포스트)** 본문에도 적용(`FeedReaction` `(feed, user, emoji)` 유니크 — `CommentReaction`과 동형, `lib/reactions.ts` 상수 그대로 재사용). 댓글 리액션은 트리 노드에 부착돼 `comment-section`의 SSE 병합으로 갱신되지만, 글 리액션은 **좋아요 버튼처럼 leaf 컴포넌트가 피드 SSE를 직접 구독**(`feedReaction` 이벤트로 카운트 갱신, 재접속 시 `getFeedReactionSummaryAction`로 재동기화 — 단, 인플라이트 토글이 있으면 낙관 상태를 보존). 좋아요/북마크 줄 아래에 배치하며 글 SSE 연결 1개를 공유한다.

### 4.7 PWA + 웹 푸시 + 인앱 알림

설치형 PWA와 알림을 함께 구축.

- **PWA**: `manifest` + 서비스 워커 + 아이콘. 서비스 워커는 푸시 수신·클릭 시 해당 URL로 포커스/오픈. **캐시는 허용 목록 방식**: 처음(v1)엔 동일 출처 GET을 전부 런타임 캐시해 로그인·계정·회원 글 화면과 SSE 스트림까지 저장됐고, 로그아웃해도 지우지 않아 **공용 기기에서 오프라인 시 이전 사용자의 화면이 보일 수** 있었다. v2는 빌드 정적 자산(`/_next/static`, 해시 파일명 → 캐시 우선)과 아이콘·매니페스트(네트워크 우선)만 캐시하고, 페이지 이동은 네트워크 전용 + 실패 시 미리 저장한 `offline.html`(스크립트 없는 정적 안내), API·RSC·업로드는 관여하지 않음. 활성화 시 옛 캐시를 모두 삭제. 트레이드오프: 오프라인에서 이전에 본 글은 다시 열 수 없다. 검증은 `node:vm`으로 `sw.js`를 실행하는 단위 테스트 + 실브라우저(옛 캐시 삭제·로그인 후 캐시 내용·로그아웃 후 오프라인).
- **웹 푸시**: VAPID(web-push) 기반, 기기별 구독을 `endpoint` 유니크로 저장하고 만료(404/410) 구독은 발송 중 자동 정리 — 죽은 endpoint를 모아 **단일 `deleteMany({ endpoint: { in: [...] } })`**로 일괄 삭제(건별 쿼리 제거).
- **구독 endpoint 검증(SSRF 방지)**: 서버가 구독 `endpoint`로 직접 HTTP 요청(web-push 발송)을 보내는데 구독 액션이 값을 검증하지 않아, 회원이 `http://127.0.0.1:…`·클라우드 메타데이터 주소 등을 구독으로 등록하면 **알림이 생길 때마다 서버가 그 주소로 요청**했다. `isAllowedPushEndpoint`(`lib/push-endpoint.ts`)로 **브라우저 푸시 서비스 도메인**(FCM·Mozilla·Apple·WNS, https·기본 포트, 자격증명 없음, 접미사 위장 차단)만 허용하고 키는 base64url·길이(p256dh≈87자, auth≈22자)를 zod로 검증. 이미 저장된 비허용 endpoint는 발송하지 않고 정리. 함께: 구독 해제는 **본인 구독만**(이전엔 로그인 없이 endpoint로 아무 구독이나 삭제 가능), 회원당 구독 최근 10개 유지, 구독 요청 회원당 20/10분. 실측: 실제 Chromium FCM 구독은 통과·저장, 같은 요청의 endpoint만 내부 주소로 바꿔 재전송하면 거부.
- **fire-and-forget 실패 가시화**: 본문 흐름을 막지 않으려 `.catch()`로 흘려보내는 서버 알림·스케줄러(`comment-actions`·`report-actions`·`follows`·`scheduled`·`push:cleanup`)는 침묵 대신 `lib/log.ts swallow(tag)`로 컨테이너 로그에 **태그 + 메시지 한 줄**만 남김(스택 미포함 — 512MB 로그 절약, 디버깅 가시성 확보).
- **인앱 알림 센터**: 댓글→피드 주인, 답글→부모 댓글 작성자에게 알림 생성. 진입 시 자동 읽음 처리, 알림 클릭 시 `?c={commentId}`로 **해당 댓글 스크롤·하이라이트**(답글이면 부모 스레드 자동 펼침). 이후 사용자 작성 게시물로 "주인" 개념을 일반화할 선수 작업.
- **@멘션 알림**: 댓글 본문의 `@닉네임`으로 멘션된 **승인 회원**에게 인앱+푸시. 닉네임이 **DB 유일 제약 없음 + 공백·구두점 허용**이라 정규식 파싱 대신 **각 `@` 위치에서 뒤에 이어지는 승인 회원 닉네임 중 가장 긴 것 하나만 멘션으로**(`pickMentioned` — 공백 닉네임·조사 붙은 `@철수님` 견고, 예전 `content.includes` 방식은 `@Kimchi`가 접두 닉네임 `Kim`에게도 알림을 보냈다; 본인·`notifyOnMention` off·비승인·보낸 회원을 숨긴 회원 제외, 댓글당 최대 10명, `@`가 없으면 회원 조회 생략). 표시에선 `@토큰`을 색 강조(닉네임 비유일이라 링크는 생략). 멘션 팬아웃은 대상이 여럿이라 **배치**로 처리 — 인앱은 `createMany`+`groupBy`(미읽음 일괄 집계), 푸시는 `pushSubscription … userId in [...]` 한 번 조회 후 병렬 전송이라 **대상 수와 무관하게 상수 쿼리**(N+1 제거).
- **회원 팔로우 + 활동 피드**: 회원이 다른 **승인 회원**을 팔로우(자기참조 조인 `Follow(followerId, followingId)` — unique + 양방향 인덱스, 자기 자신·관리자·미승인 대상 거부). `/following`은 팔로우한 회원들의 글을 `authorId in [...]` 단일 쿼리로 최신순 모아보며 **`listableVisibilities(role)` 게이트**로 비공개·숨김·초안·비팔로우 글을 차단(한 쿼리라 팔로잉 수와 무관). 프로필엔 팔로워/팔로잉 카운트 + 낙관 토글 `FollowButton`(`aria-pressed`). 팔로우 시 대상에게 인앱+푸시 알림(`notifyFollow`, `notifyOnFollow` 존중 — 기존 알림 패턴 동형, 신규 생성 시에만).
- **회원 숨기기(뮤트)**: 신고·차단은 관리자 판단이 필요해, 개인이 "이 사람은 그만 보고 싶다"를 스스로 처리할 수단이 없었다. 일방향·비공개 `Mute(muterId, mutedId)`(쌍 유니크, 대상은 승인 회원만, 탈퇴 시 양방향 삭제)를 두고 세 곳에 적용 — ① **댓글**: 숨긴 회원 id를 컨텍스트로 내려 렌더 단계에서 접는다("숨긴 회원의 댓글입니다 · 보기", `aria-expanded`). 데이터는 그대로라 SSE로 실시간 추가되는 댓글도 같은 규칙으로 접히고 스레드 구조도 유지 ② **커뮤니티 글 목록**(첫 화면·무한스크롤): `searchFeeds({ excludeAuthorIds })` — 작성자 없는 관리자 글은 `NOT IN`이 NULL 행을 떨어뜨리므로 `OR [authorId null, notIn]`으로(테스트로 고정) ③ **알림**: 답글·내 글 댓글·팔로우는 `isMuted`, 멘션·팔로우한 회원 새 글처럼 여럿에게 가는 알림은 `mutedAmong`으로 한 번에 거른다. 프로필을 직접 열면 그대로 보인다. 내 계정 "숨긴 회원" 목록은 처음 받은 목록을 클라이언트 상태로 붙잡아, 서버 액션 뒤 현재 페이지가 다시 그려져도 방금 해제한 항목·결과 안내가 사라지지 않게 했다(실브라우저에서 발견 — 액션의 `revalidatePath`가 현재 경로를 새로 그리기 때문).
  - 커뮤니티 검색이 2자 이하라 FTS 대신 `contains`로 떨어지는 경로에서 검색 `OR`가 숨긴 회원 제외 `OR`를 덮어써(같은 키로 펼침) 숨긴 회원의 글이 다시 나왔다 → 검색 조건을 `AND`로 묶음(테스트로 고정).
- **알림 환경설정**: 회원이 종류별(답글·내 글 댓글·**멘션**·**팔로우**·**팔로우한 회원의 새 글**)로 수신 on/off(`User.notifyOnReply/notifyOnComment/notifyOnMention/notifyOnFollow/notifyOnFollowedPost`). 이벤트 단위 제어라 off면 **인앱·푸시 모두 미생성**(notify 함수가 수신자 설정을 확인 후 스킵). 기기별 푸시 구독(`PushToggle`)과 직교 — 한쪽은 "어떤 이벤트로", 다른 쪽은 "이 기기로". 진입은 **알림 센터(`/notifications`)에 있을 때 헤더 종이 설정 톱니바퀴로 전환**(미읽음이 0으로 처리된 페이지라 배지가 무의미 → 설정 진입으로 대체, 회원 한정·관리자는 종 유지).
- **팔로우한 회원의 새 글 알림**: 팔로우는 활동 피드(`/following`)에서 직접 찾아봐야만 소식을 알 수 있었다. 회원 글이 **처음 게시될 때**(바로 게시·임시저장→게시 — `publishPost`의 두 분기, 이미 게시된 글 수정은 제외) 작성자의 승인 팔로워 중 설정을 켠 사람(`notifyOnFollowedPost`, 기본 켬)에게 인앱 + 푸시를 **일괄**로 보낸다(`createMany` + 수신자별 미읽음 SSE + `sendToUsers` — 팔로워 수와 무관한 상수 쿼리). 발송 직전 글을 다시 읽어 게시 상태·숨김을 확인하고, 제목은 30자에서 말줄임. 게시와 분리된 fire-and-forget이라 알림 실패가 게시를 막지 않는다(`swallow` 로그). 남발은 회원 하루 게시 한도(5개)가 상한. 관리자 글·예약 발행(관리자 전용)은 팔로우 대상이 아니라 해당 없음. 실서버(프로덕션 빌드 + 임시 DB)로 작성자 게시 → 팔로워 종 배지가 새로고침 없이 갱신·알림 링크로 글 열람, 비팔로워 미수신, 설정 끈 뒤 미수신 확인.
- **실시간 알림(SSE)**: 헤더 벨 배지를 **서버센트 이벤트**로 실시간 갱신(웹 푸시는 닫힌 탭용, SSE는 열린 탭용 — 상보). 단일 컨테이너라 **인메모리 채널 버스**(`lib/events.ts`, rate-limit Map과 동형)에 `createNotification`/`markAllRead`이 미읽음 수를 publish하고, `/api/events` 라우트가 `ReadableStream`으로 구독자에게 전달. nginx **무수정**(응답 `X-Accel-Buffering: no` + 25초 하트비트로 버퍼링·idle 타임아웃 회피). 요청 수 제한은 열려 있는 연결 수를 세지 못해 한 IP가 스트림 수백 개를 열어 둘 수 있었으므로, `sseResponse`가 **IP당 20·전체 500 동시 연결 상한**(넘으면 429, 연결 종료 시 한 번만 반납)을 둔다, 연결 종료(`req.signal` abort/cancel) 시 구독·인터벌 정리로 누수 방지. EventSource 자동 재연결 + 연결 시 현재 카운트 재전송으로 resync. 글 상세는 SSE 2개(알림·실시간 댓글)를 유지하므로 HTTP/1.1에선 호스트당 6연결 한도에 여러 탭이 막혀, 운영 nginx를 **HTTP/2**로 서빙(연결 다중화, `docs/deploy/lightsail.md` 6-1). 클라이언트도 `/api/events`를 탭당 **연결 1개로 공유**(`useServerEvent` — 헤더 벨·관리자 내비가 참조 카운트로 공유, 마지막 구독 해제 시 닫음).
- **실시간 댓글(SSE)**: 같은 버스의 `feed:{id}` 채널로 확장. 댓글 작성·삭제 서버 액션이 `CommentEvent`(생성 노드/삭제 id)를 publish하고, `/api/feed-events` 라우트가 **글 상세와 동일한 접근 게이트**(`checkAccess`+초안·숨김 차단, 공개 글은 anon도 구독)로 전달. 클라이언트는 낙관적 삽입과 **동일한 순수 병합 함수**(`merge.ts`의 `applyCreated`/`applyEdited`/`applyDeleted`/`applyLikeCount`)로 트리에 반영하며, **id 기반 dedup**으로 본인 낙관적 삽입·SSE 에코·`loadMore` 재등장 중복을 흡수(원격 이벤트는 스크롤 없음). **댓글·글(게시물) 좋아요 수도 같은 채널로 실시간** 반영(연타는 ~500ms 디바운스로 1요청). 좋아요 버튼은 댓글 트리 밖 형제라, `feed:{id}` 채널의 **단일 EventSource를 클라이언트 provider(`FeedEventsProvider`)로 공유**해 댓글 섹션·좋아요 버튼이 연결 1개를 나눠 쓴다(공개 글 익명 뷰어의 연결 중복 방지). 채널은 `FeedEvent`(댓글 이벤트 ∪ `feedLike`) union을 나르고 각 소비자가 `kind`로 분기. 연결이 끊긴 동안(배포 재시작·네트워크 드롭) 발생한 이벤트는 라이브로 못 받지만, **재접속(EventSource `onopen` 재발생) 시 provider가 `resync` 신호를 팬아웃**해 댓글 섹션은 현재 로드량만큼 페이지를, 좋아요 버튼은 요약을 다시 받아 권위 상태로 교체한다(unread 벨이 connect 시 현재값을 재전송하는 것과 동형의 재동기화).

### 4.8 전역 요청 속도 제한 (어뷰징 방지)

전반적 요청 폭주를 막기 위해 `proxy.ts`에서 IP당 고정 윈도우 카운터(120req/10s 초과 시 429)를 적용.

- Next 16 proxy가 **Node 런타임**으로 동작함을 문서로 확인 → 단일 인스턴스(`next start`) 프로세스에서 인메모리 `Map` 상태가 유지되어 외부 스토어 없이 신뢰성 확보.
- **버킷 하드 캡(메모리 안전밸브)**: 60초 주기 만료 스윕 외에 `MAX_BUCKETS`(5만) 상한을 둬, 고유 키가 한 윈도우에 폭주해도 `Map`이 무한히 자라 OOM(단일 512MB 컨테이너)에 이르지 않게 함 — 만료 스윕 후에도 상한 이상이면 **가장 오래 전에 생긴 키부터 상한의 90%까지 제거**(전체 `clear()`는 공격자가 고유 키를 쏟아 다른 사용자의 한도까지 초기화하는 수단이 되어 폐기, 90%까지 비워 폭주 중 매 요청 전체 순회를 피함).
- **클라이언트 IP 판별(위조 방지)**: 처음엔 `X-Forwarded-For` **첫 항목**을 썼는데, nginx `$proxy_add_x_forwarded_for`는 클라이언트가 보낸 값 **뒤에** 실제 주소를 덧붙이므로 첫 항목은 위조 가능 — 헤더 하나로 전역·액션별 한도를 모두 우회할 수 있었다(실측: 위조 XFF로 130회 모두 통과). nginx 1홉·loopback 바인딩 전제에서 **마지막 항목**을 쓰는 순수 함수 `clientIpFromXff`(`lib/forwarded-ip.ts`)로 proxy·서버 액션을 통일(수정 후 같은 실측: 120회 통과 후 429).
- matcher를 동적 요청 전반으로 확장하되 정적 자산·이미지·업로드는 제외해 정상 트래픽(이미지 등)이 한도를 깎지 않도록 조정.
- **프리페치 분리 버킷**: 접근성 스캔 중 페이지를 1~3초 간격으로 넘기면 429가 나는 것을 발견 — Next 링크 프리페치·앱 내 이동(RSC)이 페이지당 수십 건(실측 `/feed` 28건, 관리자 탭 11개 동시 프리페치)이라 기존 예산을 몇 페이지 만에 소진했다. Next는 proxy에 RSC 내부 헤더(`rsc`·`next-router-prefetch`)와 `_rsc`를 숨겨 직접 판별할 수 없고, matcher `missing`으로 proxy를 건너뛰면 헤더 하나로 레이트 리밋 전체를 우회할 수 있어 기각. 대신 브라우저가 붙이는 **Fetch Metadata(`sec-fetch-dest`)**로 문서(`document`)·페이지 fetch(`empty`, GET)·그 외를 나눠 **RSC는 별도 버킷 300/10s**, 문서·서버 액션·API는 기존 120/10s(`lib/request-kind`). 위조해도 다른(역시 제한된) 버킷으로 옮겨갈 뿐이다. 닫힌 내비 드로어 링크의 프리페치를 끄고(`prefetch={false}`, 페이지당 28→19건), 문서 요청 429는 평문 대신 `lang`·`title`·`main`이 있는 최소 HTML로 응답. 실측: 공개 15쪽·관리자 12쪽을 1초 간격으로 이동해도 429 없음.
- 사람/봇 구분이 필요한 **가입·로그인·비밀번호 재설정 요청**엔 선택적 **Cloudflare Turnstile CAPTCHA**를 더해 서버 액션에서 토큰을 검증. 시크릿 미설정 시 위젯 미노출·검증 통과로 **완전 비활성**(SMTP·TOTP와 동일한 graceful degradation). 토큰 단일 사용이라 검증 실패 시 위젯을 리셋.
- **민감 액션별 제한**: 전역 한도(초당 12)로는 느슨한 표적 공격(로그인 브루트포스·가입 스팸·코드 남발·신고 남용)을 막기 위해 같은 `rateLimit` 유틸을 액션 단위로 재사용(`allowAction(scope, id)`). 비로그인 액션은 **IP 키**(로그인 10/5분·가입 5/10분·코드요청 5/10분), 신고는 **회원 userId 키**(10/10분). turnstile **앞에서** 싸게 차단하므로 캡차 비활성 환경에서도 동작하고, 캡차가 켜져도 심층 방어. (코드요청의 이메일당 60s 쿨다운·신고의 `(대상,회원)` 유니크 제약은 별개로 유지.)
- **재설정 코드·관리자 로그인 무차별 대입 차단**: 6자리 코드(10⁶)는 "코드당 5회"만으론 부족했다 — 재전송(60s마다 새 코드)으로 시도를 계속 늘릴 수 있고, 시도 횟수를 **확인한 뒤 증가**해 병렬 요청이 같은 값을 읽고 모두 통과했다(실측: 병렬 오답 10건 → attempts 10). 검증 **전에** `updateMany({ attempts: { lt: 5 } }, increment)`로 1회를 원자적으로 선점하고, 코드 발급은 **이메일당** 10/시간(요청+재전송), 검증은 **이메일당** 10/시간 + **IP당** 20/10분으로 묶었다(이메일 키라 IP를 바꿔도 걸리고, 존재 여부와 무관하게 적용해 계정 존재를 드러내지 않음). 관리자 로그인도 IP당 5/15분(TOTP 미설정 시 비밀번호가 유일한 방어선).
- **관리자 세션 무효화**: 관리자는 env 비밀번호로 로그인하고 토큰엔 `role: "admin"`뿐이라, 토큰이 새면 7일 동안 끊을 방법이 없었다(비밀번호를 바꿔도 유효). 관리자 토큰에 **세션 버전 `sv`**(관리자 시스템 계정 행의 `sessionVersion`)와 **자격증명 지문 `kf`**(`SESSION_SECRET`을 키로 한 `ADMIN_PASSWORD`·`ADMIN_TOTP_SECRET`의 HMAC — 토큰은 서명만 되고 내용은 읽히므로 지문에서 비밀번호를 대입해 맞춰 볼 수 없게)를 싣고, `lib/dal.ts`가 요청마다 둘을 현재 값과 비교한다. 설정의 **"다른 모든 기기에서 로그아웃"**은 버전 +1 후 이 기기만 새 버전으로 재발급(감사 로그 기록), **비밀번호·인증 시크릿을 바꿔 배포하면** 지문이 달라져 기존 관리자 로그인이 모두 끊긴다. `kf` 없는 옛 관리자 토큰은 무효(배포 후 1회 재로그인).
- **관리자 페이지 가드(무효 토큰 데이터 노출)**: 관리자 화면은 admin 레이아웃의 `verifySession`과 proxy(서명·역할만)에 기대고 있었는데, 레이아웃 가드는 페이지 렌더를 막지 못한다(병렬 렌더 — 리다이렉트 응답 본문에 페이지 데이터가 실림). 그래서 "다른 기기 로그아웃"·비밀번호 교체로 **무효가 된 관리자 토큰으로 `/admin/members`를 요청하면 307 응답 본문에 회원 이메일이 실렸다**(프로덕션 빌드에서 재현). 관리자 페이지 20개 모두 데이터를 읽기 전에 `await verifySession()`을 직접 호출하고(React `cache`라 레이아웃과 합쳐 1회 조회), 각 페이지 함수의 **첫 `await`가 `verifySession`인지** 읽는 가드 테스트(`app/admin/admin-guard.test.ts`)를 둔다. 수정 후 같은 재현에서 노출 0건, 정상 관리자는 전 화면 200.
- **TOTP 코드 재사용 방지**: 코드는 ±30초 오차 허용으로 최대 90초 유효해, 어깨너머·화면 공유로 본 코드를 그 안에 다시 쓸 수 있었다. 검증이 맞은 코드의 **스텝(30초 단위 카운터)**을 돌려주고, 관리자 시스템 계정 행의 `totpLastStep`보다 클 때만 받는다 — `updateMany({ totpLastStep: { lt: step } })` 한 번이라 동시 요청도 하나만 성공하고, 이미 쓴 코드보다 이전 코드도 거부(RFC 6238 §5.2). 스텝 사용 처리는 **비밀번호까지 맞을 때만** 해서, 비밀번호를 모르는 사람이 관리자의 현재 코드를 소모시키지 못한다.
- **차단 회원 재가입 거부**: 가입이 `rejected`뿐 아니라 `blocked` 행도 "재신청"으로 처리해, 차단 회원이 pending으로 돌아가거나 이메일만 아는 제3자가 비밀번호를 덮어쓸 수 있었다 → `blocked`면 거부(거절 회원의 재신청은 유지).

### 4.9 점검(maintenance) 모드

관리자가 공개 사이트를 외부 방문자에게 on/off 하는 기능. 싱글톤 설정 테이블 + 가드 유틸로 구현.

- 가드를 페이지가 아닌 **레이아웃**에 두어 `loading.tsx`의 Suspense 경계보다 먼저 실행 → 점검 중 비어드민을 **스켈레톤 깜빡임 없이 깔끔한 307**로 `/maintenance` 리다이렉트.
- 무한스크롤 Server Action에도 동일 가드를 적용해 데이터 노출 차단.
- **레이아웃 가드만으론 본문이 샜다**: Next는 레이아웃과 페이지를 **병렬 렌더**해 레이아웃의 `redirect()`가 페이지 렌더를 멈추지 못한다(공식 문서 "Layouts and auth checks"). 실측: 점검 중 글 URL은 307이었지만 **리다이렉트 응답 본문(RSC 페이로드)에 글 본문·제목·OG 메타가 그대로** 실렸다. 레이아웃 가드(깜빡임 없는 307)는 유지하고, 가드 레이아웃 아래 **모든 `page.tsx`와 `generateMetadata`에서도 `guardPublicAccess()`**를 호출. 누락 방지를 위해 가드 레이아웃 아래 페이지를 소스 스캔하는 회귀 테스트(`app/maintenance-guard.test.ts`)를 둠.
- **페이지 밖 공개 응답**: RSS·시리즈 RSS·llms.txt는 페이지 가드를 거치지 않아 점검 중에도 글 목록·전문을 내보냈다 → `503` + `Retry-After: 3600` + `no-store`(`maintenanceResponse`), sitemap은 빈 목록, 글·태그 OG 이미지는 기본 카드. 실측: 점검 중 공개 경로 15개 응답 어디에도 글 제목·본문 없음, 관리자는 그대로 열람.

### 4.10 피드 검색 + 무한스크롤

제목·본문·요약 검색과 10개 단위 무한스크롤을 결합. 검색어가 3자 이상이면 **SQLite FTS5 전문 검색**, 그 외(빈 검색·2자)는 부분일치 최신순.

- **FTS5 전문 검색**: `feed_fts` 가상 테이블(**external content**로 본문 중복 저장 회피, "Feed"의 rowid 공유)을 **trigram 토크나이저**로 색인 — 한국어/CJK 부분일치(예: "물고기"가 "강아지물고기"에 매치)를 LIKE처럼 보존하면서 역색인으로 검색. `AFTER INSERT/UPDATE/DELETE` 트리거가 Feed 변경을 자동 동기화(앱 코드 무변경), 마이그레이션에서 기존 데이터 백필. 가상테이블·트리거는 Prisma 모델로 표현 불가라 **schema.prisma 밖 raw SQL**(`migrate dev --create-only` 후 수동 작성, 배포는 `migrate deploy`; 테스트 DB도 같은 마이그레이션으로 생성).
- **관련도 랭킹·쿼리 결합**: `bm25(feed_fts, 10,5,1)`로 제목>요약>본문 가중 정렬. 검색은 **FTS로 랭킹된 Feed.id 후보만** 얻고, 접근 제어·author·tag 필터와 SELECT는 기존 Prisma 경로를 그대로 재사용(DRY) — id 후보는 비민감, 실데이터는 2단계 Prisma가 게이트. 다중 토큰은 AND(모두 포함), FTS 연산자/따옴표는 phrase 이스케이프 + `?` 바인딩으로 안전. 3자 미만 토큰은 trigram 미적격이라 contains 폴백.
- `take+1`(폴백)·후보 슬라이스(FTS)로 추가 count 쿼리 없이 다음 페이지 존재 여부 판단.
- 검색은 300ms 디바운스, **요청 시퀀스(reqId)로 빠른 타이핑 시 늦게 온 응답을 폐기**해 레이스 컨디션 방지. `?q=` URL 동기화로 결과 공유 가능.
- **스니펫·하이라이트**: 검색 시 결과 카드에 summary 대신 **매치 중심 본문 발췌**를 표시(`makeSnippet` — 마크다운 제거 후 첫 매치 토큰 ±radius 윈도우, 잘리면 `…`). 본문(content)은 목록 SELECT에 없어 **페이지 슬라이스 id로만 1쿼리** 추가 조회(비검색·저장목록은 미조회). 제목·발췌의 검색 토큰은 `<mark>`로 강조하되 **문자열을 분할해 매치 조각만 엘리먼트로 감싸**(정규식 특수문자 이스케이프) HTML 주입 없이 XSS 안전.
- **관련 글 추천**: 글 상세 하단에 같은 태그를 공유하는 글을 추천(`getRelatedFeeds`). `feedTags.some` + `listableVisibilities(role)`(검색과 동일 접근 게이트)로 후보를 뽑고 **공유 태그 수 → 최신** 순으로 재정렬(self·비공개/숨김/초안 제외, 태그 없으면 미표시).
- **관리자 피드 검색**: `/admin/feeds`는 공개용 FTS(`status=published` 고정·`hasMore` 반환)와 달리 **초안 포함·전체개수 페이지네이션**이 필요해, `getAdminFeedsPage(page,size,q)`에 **제목·슬러그 contains** 필터를 더한 서버렌더 GET 폼으로 구현. `Pager`는 `query` prop으로 페이지 이동 시 `?q=`를 보존. 공개 FTS 재사용 대신 가벼운 contains로 초안 가시성·total 일관성 유지.
- **커뮤니티 검색 필터 바**: `/community`(회원 글)에 **정렬 토글(최신/인기) + 인기 태그 칩**을 추가. 정렬은 `searchFeeds`에 `sort?: "latest" | "popular"`를 더해 — **미전달 시 현행 동작 유지**(FTS 관련도순·그 외 최신순 → `/feed`·기존 테스트 무영향), `popular`은 `viewCount desc`(인기글 랭킹과 동형, FTS 경로는 rank 대신 정렬키로 재정렬). `q`가 클라이언트 상태(디바운스+`replaceState`)라 정렬도 클라 상태로 묶어 함께 재조회하고, 토글은 댓글 정렬과 동형 세그먼트(`role="group"`/`aria-current`)이며 `showSort` prop으로 커뮤니티에만 노출. 태그 칩은 `getTagsWithCounts(role, {author:"member", limit})`(작성자 스코프 확장)로 회원 글 인기 태그를 뽑아 `?tag=` 서버 링크로 제공(활성 칩 `aria-current`·해제 링크).
- **시리즈/컬렉션**: 관리자 글을 순서 있는 시리즈로 묶어 `/series` 인덱스·`/series/[slug]` 페이지·글 상세 시리즈 박스("N편 중 K번째 + 시리즈 내 이전/다음")를 제공. `Feed.seriesId`+`seriesOrder`(다대일, 삭제 시 글 보존 SetNull) + `Series`. 시리즈 자체엔 visibility가 없고 **포함 글의 가시성에서 파생**(`getSeriesWithCounts`는 뷰어 가시 글이 있는 시리즈만, `getSeriesPosts`/`getSeriesContext`는 `listableVisibilities(role)` 필터, 비공개 전용 시리즈는 비관리자에 404). 멤버십은 feed-form `시리즈` select로 지정, 순서는 시리즈 편집 페이지의 **@dnd-kit 드래그 재정렬**(`reorderSeries` 트랜잭션, 던파 쇼케이스와 동형). 카드 렌더·인덱스·CRUD는 `toFeedCard`/태그 인덱스/admin 액션 패턴 재사용. **시리즈별 RSS**(`/series/[slug]/rss.xml`)로 시리즈 단위 구독 제공 — 전체 글 RSS(`/rss.xml`)와 **순수 빌더(`lib/rss.ts renderRssFeed`)를 공유**(채널/아이템 XML·이스케이프 1곳), 피드 리더가 비로그인이라 `getSeriesPosts(id,"anon")`의 **공개 글만** 시리즈 순서로 싣고, 없는 슬러그·공개 글 0개 시리즈는 404(시리즈 페이지 은닉과 일관). 시리즈 페이지 `<head>`의 `alternate` 링크 + 헤더 RSS 링크로 발견성 노출.

### 4.11 테스트 전략

DB 로직은 prisma 호출을 mock하면 동어반복이 되므로, **임시 SQLite에 실제 쿼리를 돌려** 검증하는 통합 테스트 헬퍼(`lib/test-db.ts`)를 만들어(스키마는 Vitest `globalSetup`이 **실제 마이그레이션**(`prisma migrate deploy`)으로 템플릿 DB를 1회 만들고 파일마다 복사 — 예전엔 DDL을 손으로 옮겨 적어 어긋날 위험이 있었고, 전환 전 두 스키마의 테이블·컬럼·인덱스·FK·트리거 일치를 비교 검증) 페이지네이션·검색·접근 제어·승인 흐름·댓글 깊이·좋아요·알림·속도 제한·신고까지 커버. 인증 계층도 가드: **JWT 위조 거부**(다른 시크릿·변조 토큰), **세션/리셋 쿠키**(`next/headers` 모킹), **DAL 인가**(역할·승인·`verifySession` 리다이렉트 — `React cache()`는 시나리오별 `resetModules`+재import로 우회), **인증 서버액션**(signin·signup·forgot-password 3단계 — 의존성 모킹, `redirect()`의 `NEXT_REDIRECT` throw 단언). **핵심 클라이언트 컴포넌트는 RTL(jsdom)**로도 검증 — 댓글 트리 병합 순수 로직(`merge`: 생성·수정·삭제·좋아요·dedup), 댓글 항목(작성자 링크·수정/삭제 권한·편집 흐름), 공유 바(클립보드·기기공유·X 인텐트), 내비 드로어(역할별 메뉴·`aria-expanded`·`inert`·Esc), 댓글 섹션 SSE 배선(가짜 이벤트 emit → 트리 갱신). 서버 액션·EventSource·toast는 `vi.mock`/주입으로 격리. 전체 **17 → 1291 테스트**로 확장.

### 4.12 콘텐츠 신고·모더레이션

회원 콘텐츠(댓글·회원 글)에 대한 신고와 관리자 모더레이션을 추가.

- **신고 적재**: `Report(targetType,targetId,reporterId,reason,detail,status)`에 `@@unique([targetType,targetId,reporterId])`로 **회원당 대상 1회**. 서버에서 본인·관리자 콘텐츠·이미 숨김 대상을 거부하고, SQLite는 `createMany.skipDuplicates`를 지원하지 않아 **unique 충돌(P2002) catch로 중복 dedupe**. 새 대상의 첫 신고에만 예약 관리자에게 인앱+푸시 알림(브리게이딩 스팸 완화).
- **복구 가능한 숨김**: 사용자 삭제(`deletedAt`)와 별개의 `hiddenAt`(Comment·Feed)으로 모더레이션 숨김을 표현. 숨김 시 해당 대상의 pending 신고를 `resolved`로. 숨김 콘텐츠는 **목록(searchFeeds)·프로필(listMemberPosts·getCommentsByUser)·상세(관리자만 열람)·댓글 트리(본문 비움)** 모든 소비처에서 가려지고, 관리자가 언제든 복구.
- **관리자 큐**(`/admin/reports`): "대기 중"/"가려진 콘텐츠" **하위 탭**으로 분리. 대상별로 신고를 묶어 신고 수·사유·미리보기를 보여주고 숨김/기각, 가려진 콘텐츠 목록에서 숨김 해제. 미처리 수는 관리자 내비 배지로 — **SSE(`reports` 채널)로 새 신고·처리 시 새로고침 없이 라이브 갱신**.
- **작성자 알림·직접 숨김**: 숨김·숨김 해제 시 회원 작성자에게 인앱 알림(댓글은 글의 해당 댓글 위치로, 숨긴 글은 작성자도 열 수 없어 링크 없음 — 관리자·탈퇴 회원 콘텐츠는 생략). 신고가 없어도 관리자가 회원 글 상세에서 바로 숨김/해제(같은 처리). 처리 액션은 대상 종류·id만 받고 **글 주소·작성자는 DB에서**(`findReportTarget`) 읽어, 서버 액션 인자를 조작해 다른 경로를 재검증하거나 엉뚱한 회원에게 알림을 보내지 못하게 한다.
- **관리자 회원 상세(`/admin/members/[id]`)**: 회원 목록엔 닉네임·이메일과 차단 버튼뿐이라, 신고된 회원이 평소 어떤 글·댓글을 쓰는지 보려면 글마다 찾아 들어가야 했다. 상세 화면에 활동 요약(게시·임시저장·숨김 글, 댓글·숨김 댓글, 팔로워·팔로잉, **받은 신고 수** — 글·댓글 id를 끌어오지 않고 하위 쿼리 한 번)과 글·댓글 탭(각각 페이지 단위, 임시저장·숨김·삭제 표시)을 두고, 항목마다 **숨김/해제**(신고 처리와 같은 `hideTargetAction` — 신고 resolved·작성자 알림)를 바로 할 수 있게 했다. 글 상세에서 쓰던 숨김 버튼을 글·댓글 공용으로 넓히고, 목록에서 버튼이 여럿이라 대상 이름을 붙였다(`댓글 숨김: …`). 차단·해제·탈퇴·숨김 액션이 상세 화면도 재검증하도록 `/admin/members` 레이아웃 단위로 넓혔다. 관리자 시스템 계정은 404, 탈퇴 회원은 남은 글·댓글 검토용으로 표시.

### 4.13 관리자 통계 대시보드

`/admin/stats`에 조회수 추이·가입 추이·인기글·요약 수치를 추가(차트 라이브러리 없이 CSS 막대).

- **KST 정합 집계**: `View.day`는 이미 KST `YYYY-MM-DD` **문자열**이라 `view.groupBy(by:["day"])`로 일별 조회 집계가 raw 없이 된다(사전순=시간순). 반면 `User.createdAt`은 `DateTime`이라 일별 가입은 **raw SQL `date(createdAt, '+9 hours')`** 로 KST 일자를 뽑는다(Prisma `groupBy`는 타임스탬프를 초 단위로 쪼개 불가). 두 추이 모두 최근 N일 KST 윈도우를 만들어 **빈 날을 0으로 채워** 정렬.
- 인기글은 누적 `Feed.viewCount desc`(이미 조회 1건=고유 View row와 일치). 접근은 `/admin` 레이아웃의 `verifySession()` 상속. 막대는 라벨·수치를 실제 텍스트로 두고 바는 `aria-hidden` 장식이라 스크린리더 접근 가능.

### 4.14 에러 바운더리 (회복 가능한 실패 처리)

렌더 중 던져진 예외가 빈 화면/프레임워크 기본 화면으로 새지 않도록 App Router 에러 바운더리를 도입.

- **`app/error.tsx`**(루트 세그먼트): 더 가까운 바운더리가 없는 모든 페이지의 렌더 예외를 잡아 한국어 폴백 + **다시 시도**(`unstable_retry`)로 회복. 루트 레이아웃 안쪽에서 렌더돼 헤더는 유지.
- **`app/global-error.tsx`**: 루트 레이아웃 자체(세션·알림 DB 호출 등)가 던지는 치명 예외의 최종 폴백 — 루트 레이아웃을 대체하므로 자체 `<html>/<body>` + `globals.css`를 렌더.
- 두 바운더리는 공유 폴백(`app/error-fallback.tsx`)으로 DRY. `<main>` 랜드마크·단일 `h1` 유지하고 메시지 영역만 `role="alert"`로 announce, 홈 링크는 라우터 트리가 끊긴 컨텍스트에서도 동작하도록 순수 `<a>`(하드 내비). 이 Next 버전은 회복 prop이 `reset`이 아니라 **`unstable_retry`**.

### 4.15 HTTP 보안 헤더 (CSP 등)

`next.config.ts`의 `headers()`로 전 경로에 보안 헤더를 적용(헤더 빌더는 `next.config.ts`에 인라인하고 named export로 테스트와 공유 — 런타임 이미지가 `lib/`를 복사하지 않아 config가 lib을 import하면 기동이 깨지기 때문).

- **헤더**: `Content-Security-Policy` + `X-Frame-Options: DENY` · `X-Content-Type-Options: nosniff` · `Referrer-Policy: strict-origin-when-cross-origin` · `Permissions-Policy`(카메라·마이크·위치 차단) · `Strict-Transport-Security`(prod 한정).
- **CSP 방식 선택**: nonce는 이 Next 버전에서 **전 페이지 동적 렌더를 강제**(정적 최적화·캐싱 포기)하므로 채택하지 않고, `script/style`은 `'unsafe-inline'`을 허용하되 **외부 스크립트 출처를 화이트리스트**(Turnstile `challenges.cloudflare.com`, Kakao SDK `t1.kakaocdn.net`)로 제한하고 `frame-ancestors 'none'`·`object-src 'none'`·`base-uri 'self'`·`form-action 'self'`로 클릭재킹·인젝션 표면을 차단. iframe은 `frame-src`로 Turnstile 위젯과 **YouTube 개인정보 보호 도메인(`www.youtube-nocookie.com`)만** 허용(일반 `youtube.com`·와일드카드 불허). 외부 https 이미지(본문·Neople·YouTube 썸네일)는 `img-src https:`로 허용, 폰트는 `next/font` self-host라 `font-src 'self'`. `upgrade-insecure-requests`·HSTS는 prod에만(로컬 http 깨짐 방지). 사용자 콘텐츠는 react-markdown이 raw HTML을 렌더하지 않아 잔여 인젝션 위험이 낮다.

### 4.16 SEO 구조화 데이터 (JSON-LD)

글 상세에 **schema.org JSON-LD**(`BlogPosting` + `BreadcrumbList`)와 명시적 **canonical**을 추가해 검색 리치 스니펫(작성자·발행/수정일·breadcrumb)을 노출.

- **빌더 분리**: `lib/structured-data.ts`(순수)가 `@graph`로 BlogPosting+Breadcrumb를 만들고 기존 `absoluteUrl`·`isoInstant`를 재사용. `datePublished=publishedAt ?? createdAt`, `dateModified=updatedAt`, 작성자는 회원이면 `Person`+`/u/{id}` URL·관리자면 이름만, `image`는 동적 OG 라우트, `publisher`는 사이트 Organization+로고.
- **게이팅**: **전체공개·게시 글만** JSON-LD 주입(OG 이미지와 동일 — 회원공개/비공개/초안은 미노출로 게이트 콘텐츠가 구조화 데이터로 새지 않음). canonical은 열람 가능한 글에 설정해 `?c=`·`?sort=` 쿼리 중복 인덱싱 방지.
- **안전 주입**: `dangerouslySetInnerHTML`로 인라인하되 직렬화 시 `<`를 `<`로 이스케이프해 제목/요약의 `</script>`가 마크업을 깨거나 주입되지 않게 함(CSP `script-src 'unsafe-inline'`라 nonce 불필요).
- **홈 사이트 식별**: 홈(`/`)엔 `buildSiteJsonLd()`로 **`WebSite` + `Organization`** `@graph`를 1회 주입(`@id`로 상호 참조). `WebSite.potentialAction`의 **`SearchAction`**(target `/feed?q={search_term_string}` — 기존 공개 검색 라우트)으로 구글 사이트링크 검색창 후보를 제공. 사이트명·설명은 `lib/share.ts` 공용 상수(`SITE_NAME`/`SITE_DESCRIPTION`)에서 가져와 글 상세 publisher와 일치시킴.

### 4.17 발견성 페이지 (인기 글·태그 인덱스)

쌓이던 조회수·태그를 공개적으로 탐색하게 하는 두 페이지(`/feed/popular`·`/feed/tags`)를 `app/feed/` 아래 두어 점검 모드 가드를 상속.

- **인기 글**: `getPublicTopFeeds(role)`가 누적 조회수순으로 게시·미숨김 글을 **뷰어 가시 범위**(`listableVisibilities`)로 반환 — admin 전용 `getTopFeeds`와 달리 visibility를 필터해 공개 노출에 안전. 카드 UI는 `FeedCardItem` 재사용.
- **태그 인덱스**: `getTagsWithCounts(role)`가 `feedTag.groupBy` + 관계 `where`(가시 글)로 글 수를 집계해, **가시 글이 1개 이상인 태그만** 글 수와 함께 내림차순 반환(비공개/숨김 전용 태그는 빈 링크가 되지 않게 제외).
- **태그 전용 라우트** `/feed/tags/[slug]`: 기존 `?tag=` 쿼리 필터 대신 **태그별 canonical URL + `CollectionPage`/`ItemList`/`BreadcrumbList` JSON-LD**(`buildTagJsonLd`)를 가진 SSR 라우트. `getFeedsByTag(slug, role)`가 해당 태그·뷰어 가시 글(관리자+회원)을 최신순 반환(태그 인덱스와 동일 범위라 클릭 시 404 없음; 가시 글 0 && 비admin → 404로 비공개 전용 태그 은닉), 카드·구조화 데이터 모두 `listableVisibilities(role)` 가시분만 노출. 태그 칩(카드·인덱스)을 이 라우트로 모아 내부 링크 집중, sitemap에 전체공개 태그 페이지 추가. `?tag=`는 하위호환 유지. **슬러그 정규화**: Next는 동적 `[slug]` 파라미터를 **URL 디코딩하지 않고** 넘기므로(한글은 퍼센트 인코딩 상태로 도착), 조회 측(`tagSlugVariants`)에서 **디코딩 + NFC·NFD 변형 매칭**을 수행 — 한글 태그가 404 나던 회귀를 마이그레이션 없이 해소. 저장 시 `slugifyTag`가 NFC로 통일해 신규 태그를 정규화하고, NFD(자모 분해형, macOS 입력 등)로 저장된 레거시 슬러그도 두 형태 매칭으로 함께 찾는다. **태그 OG 이미지**: 태그 페이지도 colocate된 `opengraph-image.tsx`로 동적 OG 카드(`#태그명` + 공개 글 수)를 생성 — 글 OG와 **공유 빌더 `lib/og.tsx ogImage(title, subtitle)`**(Pretendard·1200×630) 재사용, 글 수는 `countFeedsByTag(slug,"anon")`로 **공개 기준**(글 OG의 공개 게이팅과 동형), 없는 태그·공개 글 0개 태그는 기본 브랜드 카드로 폴백.
- **관리자 태그 관리(`/admin/tags`)**: 태그는 글 저장 때 slug로 upsert되고 지워지지 않아, 오타·표기 흔들림("Next.js"/"nextjs" — slug가 달라 별개 태그)과 글 없는 태그가 쌓였다. 목록(글 수 — 초안·숨김·회원 글 포함 전체 — 내림차순, `orderBy: feedTags._count`)과 태그별 **이름 변경**(slug가 같으면 표시명만, 바뀌면 함께 — 다른 태그와 겹치면 "합치기"로 안내하고 거부), **합치기**(대상은 이름 → slug로 찾음, 원본 글을 옮기되 이미 둘 다 붙은 글은 하나로, 원본 삭제 — 트랜잭션), **삭제**(글에서만 떼어 냄), **글 없는 태그 일괄 정리**. 모두 감사 로그 + 공개 화면(`/feed` 레이아웃·커뮤니티·sitemap)·RSS 캐시 갱신. 이름 변경으로 slug가 바뀌면 옛 태그 주소는 404(별칭 미보관 — 개인 블로그 규모에서 수용). 합칠 태그 입력은 `<datalist>` 자동완성, 관리 폼은 `<details>`로 접어 키보드로 열 수 있게.
- **프로필 댓글 딥링크**: `/u/[id]` 최근 댓글 클릭 시 `/feed/{slug}?c={commentId}`로 이동해 해당 댓글/대댓글로 스크롤·하이라이트(알림 딥링크와 동일 메커니즘 — `comment-item`이 대댓글이면 부모 스레드 자동 펼침).
- 진입은 nav 드로어·홈 둘러보기 카드·sitemap(전체공개 관리자 글이 있는 개별 태그 URL 포함)에 추가.

### 4.18 DB 자동 백업

`/data/prod.db`(WAL) 손상·실수 삭제·잘못된 마이그레이션에 대비한 **자격증명 없는 로컬 백업**.

- **스크립트**(`scripts/backup-db.sh`): sqlite **온라인 `.backup`**(쓰기 중에도 일관된 스냅샷, WAL 반영) → gzip → `find -mtime`으로 N일(`BACKUP_KEEP_DAYS`, 기본 14) 회전. 런타임 이미지에 `sqlite3` CLI를 추가하고 스크립트를 베이크(앱 의존성 그래프 무변경 — `next.config`의 lib import가 일으킨 502 교훈 반영해 self-contained 셸만).
- **스케줄**(`.github/workflows/backup.yml`): 매일 04:00 KST + 수동(`workflow_dispatch`). 기존 배포와 **동일 SSH 시크릿**으로 호스트에 접속해 `docker compose exec -T web sh scripts/backup-db.sh` 실행 — 상시 사이드카 없이(512MB 인스턴스 RAM 절약) 정확한 일정.
- 복원 가능성은 테스트로 가드(백업본 gunzip 후 `PRAGMA integrity_check`=ok·행 보존, 회전 동작).
- **보존 정리(`lib/retention.ts`)**: 조회 기록·알림·감사 로그·재설정 코드가 지워지지 않고 쌓이기만 했다(단일 SQLite·512MB). 읽는 쪽 범위를 기준으로 보존 기간을 정해 하루 1회 삭제 — 조회 기록 180일(통계·읽기 지표는 최대 30일, 중복 판정은 당일만, 글 누적 조회수는 `Feed.viewCount`라 무관), 읽은 알림 90일·안 읽은 알림 1년(알림 센터는 30개씩 페이지로 이전 알림까지 열람), 감사 로그 1년, 재설정 코드 1일. 삭제 후 `PRAGMA optimize`. 예약 발행과 같은 앱 내부 스케줄러(`instrumentation.ts`)로 돌되, 배포마다 재기동되므로 **부팅 10분 뒤** 첫 실행(기동·마이그레이션과 경합 회피). 결과는 `[retention] views=… notifications=…` 한 줄로 로그. 같은 실행에서 **고아 업로드**(`lib/upload-cleanup.ts`)도 정리 — 글·요약·수정 이력·소개·아바타·댓글·시리즈 설명 어디에서도 `/uploads/<이름>`을 참조하지 않고 **30일**(작성 중 초안의 localStorage 보관 7일보다 넉넉히) 지난 파일과 그 소유 기록을 삭제. 업로드 이름 형식(uuid)이 아닌 파일은 건드리지 않음.
- **오프사이트 사본(암호화 아티팩트)**: 같은 워크플로가 최신 백업을 SSH로 runner에 가져와 `gzip -t`로 손상을 검사한 뒤 **age 공개키**(`BACKUP_AGE_RECIPIENT`)로 암호화해 아티팩트로 **90일** 보관(인스턴스 유실 대비). 저장소가 공개라 아티팩트는 누구나 받을 수 있으므로 암호화는 필수이며, CI엔 공개키만 두어 **복호화 키가 GitHub에 존재하지 않음**(개인키는 운영자 보관). runner의 평문·SSH 키는 즉시 삭제. 시크릿 미설정 시 경고만 남기고 로컬 백업은 그대로 성공(점진 도입). 새 외부 계정·자격증명 없이 기존 SSH 시크릿만 재사용. 복원·검증 절차는 `docs/deploy/lightsail.md` 7-1. **업로드 이미지**는 DB에 경로만 있어 인스턴스를 잃으면 사라지므로, 같은 실행에서 서버의 `data/uploads`를 tar로 스트리밍해 목록 검사(`tar -t`) 후 같은 공개키로 암호화한 묶음을 별도 아티팩트로 보관. 묶기가 실패해도(권한 등) 경고만 남기고 DB 사본은 보관.
- **매일 백업 무결성 점검**: 오프사이트 단계는 `gzip -t`로 압축 손상만 봐서, 압축은 멀쩡하지만 안의 DB가 깨졌거나(디스크 오류 등) 실패한 마이그레이션이 기록된(복원하면 앱이 `P3009`로 못 뜨는) 백업도 "성공"으로 보관됐다. 암호화 직전 평문 단계에서 `scripts/verify-backup.sh`가 압축을 풀어 **`PRAGMA integrity_check`**(페이지·인덱스까지), 필수 테이블, `_prisma_migrations`의 미완료 행 없음을 확인하고, 실패하면 잡을 실패시켜 `[장애:backup]` 이슈로 이어진다(통과하면 마이그레이션·회원·글·댓글 수를 작업 요약에). 테스트는 실제 sqlite3·gzip으로 정상·SQLite 아님·페이지 손상·테이블 누락·실패 마이그레이션·압축 잘림을 만들어 확인하고, 실제 백업 스크립트가 만든 실 스키마 백업으로도 통과 확인.
- **장애 알림(GitHub 이슈)**: 배포·백업이 실패해도 Actions 실패 표시뿐이었고, 사이트·인증서는 아무도 보지 않았다. `scripts/incident.sh`가 라벨 `incident` 이슈를 **키별 하나**(`[장애:deploy|backup|site|cert]`)로 열고(저장소 주인 담당 → 메일·앱 알림), 같은 키가 다시 실패하면 댓글로 누적, 복구되면 댓글 후 닫는다. 배포·백업 워크플로엔 `needs` + `if: always()`인 `notify` 잡을 붙였고(자동 롤백돼도 배포는 실패로 알림), 하루 1회 `Ops Check`가 `/api/health`(3회 재시도)와 HTTPS 인증서(`openssl x509 -checkend` — 날짜 파싱 없이 14일 내 만료 판정)를 본다. 반복 점검은 이미 열린 이슈에 댓글을 달지 않는다(`INCIDENT_QUIET`). **분 단위 다운 감지는 GitHub 예약 실행으로 하지 않았다** — 이 레포의 매일 백업 예약이 실제로 5~14시간 늦게 실행된 기록을 확인해, 10분 간격 점검이 사실상 하루 몇 번 무작위로 돌 것이라서다. 대신 외부 감시 서비스(UptimeRobot 등)가 `/api/health`를 5분마다 보도록 배포 문서에 설정을 남겼다(서버 자체 다운도 감지). 스크립트는 가짜 `gh`·`curl`·`openssl`로 열기·누적·닫기·재시도·만료 판정을 테스트하고, 실제 운영 사이트·인증서로도 실행 확인.
- **자동 복구·디스크·백업 누락 감지**: ① Docker는 unhealthy만으로 컨테이너를 재시작하지 않아(재시작 정책은 프로세스 종료에만 반응) "프로세스는 살아 있지만 DB가 멈춘" 상태가 사람이 들어올 때까지 이어졌다 → 호스트 cron(1분)이 `scripts/autoheal.sh`로 unhealthy면 로그를 남기고 재시작. 배포 잠금(`.deploying`, `trap`으로 성공·실패 모두 해제)과 15분 재시작 간격으로 배포의 헬스 대기·자동 롤백과 겹치거나 재시작이 폭주하지 않게 했고, 설치는 배포가 스크립트를 base64로 넘겨 cron을 한 번만 등록(수동 설정 없음). ② 디스크 고갈 장애를 겪고도 디스크 경보가 없었다 → 매일 점검이 SSH `df`로 사용률을 읽어 85% 이상이면 `[장애:disk]`. ③ 백업 워크플로가 아예 돌지 않으면(예약 꺼짐 등) 실패도 없어 알림이 가지 않았다 → 매일 점검이 마지막 성공 백업 실행 시각을 읽어 48시간을 넘으면 `[장애:backup-stale]`. 자동 롤백이 남긴 실패 시점 DB도 백업과 같은 14일 회전에 포함. 가짜 docker·crontab·incident로 재시작·건너뛰기·잠금·cron 1회 등록(기존 항목 보존)·경보 열기/닫기를 테스트하고, 상태 조회식·백업 경과 조회식은 실제 Docker·GitHub 기록에서 확인.

### 4.19 읽기 경험 (이전/다음 글·진행바·맨 위로)

글 상세에 가벼운 읽기 보조 3종을 추가.

- **이전/다음 글**: `getAdjacentFeeds(feed, role)`가 시간순 인접 글 1건씩을 뷰어 가시 범위 + **같은 작성자 분류**(관리자 글↔관리자 글, 회원 글↔회원 글)로 조회 — 독자가 보던 컬렉션을 벗어나지 않게. 본문 푸터에 `RelatedFeeds` 스타일로 렌더(둘 다 없으면 미표시).
- **읽기 진행바**(`reading-progress-bar`): 뷰포트 상단 고정 바가 문서 스크롤 진행률 표시. passive 스크롤 + `requestAnimationFrame` 스로틀, 장식이라 `aria-hidden`.
- **맨 위로**(`back-to-top-button`): 임계 스크롤 초과 시 우하단에 등장(미표시 땐 DOM 미렌더 → 포커스 제외), 클릭 시 최상단으로.
- **인쇄·PDF 저장**: 인쇄하면 머리말·목차·공유·댓글·관련 글·버튼까지 그대로 찍히고, 기본 테마(brand)가 어두워 브라우저가 배경을 빼면 **밝은 글자가 흰 종이**에 남았다. 화면 전용 요소엔 `print:hidden`, 본문 서식은 `globals.css`의 `@media print`(쪽 여백, 외부 링크 뒤 주소 — `#` 링크 제외, 긴 코드 줄바꿈, 코드·그림·표·인용·콜아웃 쪽 나눔 회피, 제목 뒤 나눔 회피), 끝에 인쇄에서만 보이는 원문 주소. 색은 테마별 규칙이 여러 곳(`dark:` 변형·hljs·인용·콜아웃·보조 글씨 토큰)에 흩어져 있어 하나하나 덮는 대신 `PrintTheme`이 `beforeprint`에서 **라이트 테마로 잠깐 바꿨다가 `afterprint`에서 복원**(저장된 선택은 그대로, JS가 못 돌 때를 위해 기본 글자·배경 토큰도 인쇄 CSS에서 밝게 고정). PDF 저장 중 `beforeprint`가 한 번 더 와서 원래 테마를 덮어쓰는 문제를 실측으로 발견해, 인쇄 중엔 다시 저장하지 않게 했다. Chromium PDF 출력으로 결과 확인.
- **모션·포커스 a11y**: CSS 트랜지션·애니메이션·`scroll-behavior`는 `globals.css`의 `@media (prefers-reduced-motion: reduce)`가 중화하지만, **JS 스무스 스크롤은 미디어쿼리로 못 막으므로** 공용 `prefersReducedMotion()`(`lib/motion`)로 호출부에서 분기 — 맨 위로·댓글 알림 딥링크 스크롤이 동작 줄이기 선호 시 즉시 점프. 폼 입력의 box-shadow 포커스 링에 더해 **버튼·링크·summary에도 일관된 `:focus-visible` outline 링**을 전역 추가(브라우저 기본 대체, currentColor 기반 테마 정합).
- **자동 접근성 점검(axe-core) 일괄 보정**: 운영 빌드에 전 기능 샘플 글을 넣고 공개 16쪽×3테마·관리자 15쪽×2테마를 axe(WCAG 2.1 AA + best-practice)로 스캔. ① 기본(brand)·다크 테마에서 보조 글씨(`text-zinc-500`)가 3.69·4.1:1로 미달 → `text-zinc-500`이 글자색 전용임을 확인하고 어두운 테마에서 **`--color-zinc-500` 토큰을 zinc-400으로 교체**해 158곳 일괄 보정(호버·`dark:` 변형 유지), 밝은 테마의 단독 `text-zinc-400`(2.6:1) 38곳은 zinc-500으로. ② 관리자 글 폼 `Field`의 label이 입력과 미연결 → `htmlFor`/`id` + 오류 `aria-invalid`·`aria-describedby`, 여러 컨트롤 그룹(예약 발행)은 `fieldset`/`legend`. 관리자 닉네임 입력 label. ③ 마크다운 작업 목록 체크박스 이름("완료한/미완료 항목"). ④ 사이트 404가 Next 기본 화면(흰 배경·main 없음)이라 테마 대비 2.62:1 → 전역 `app/not-found.tsx`. ⑤ 신고 화면 h1. ⑥ 삭제 버튼·오류 문구의 `text-red-600`이 brand 배경 3.74:1 → 어두운 테마 `dark:text-red-400`(6.18:1) 47곳(배경용 `bg-red-600`이 있어 토큰 교체 대신 개별 지정). 재측정 결과 공개 16쪽×3테마·관리자 15쪽×2테마·오류 표시 상태까지 위반 0건. 스캔 중 사이트 자체 레이트 리밋(429)이 결과를 오염시켜 요청 간격을 두고 재측정.

### 4.20 코드 신택스 하이라이팅

마크다운 본문·미리보기 공유 렌더러(`MarkdownContent`)에 `rehype-highlight`(highlight.js)를 추가. **글 상세는 서버 컴포넌트라 하이라이트가 서버 렌더 시 1회 수행** → 공개 독자에겐 추가 클라이언트 JS 0(정적 HTML에 `hljs` 클래스). shiki 대신 highlight.js를 택해 번들·이미지 슬림화 기조 유지. 토큰 색은 단일 고정 테마 CSS 대신 `globals.css`에 **3테마(light/dark/brand) 정합**으로 직접 정의하고, 펜스 코드블록은 가로 스크롤·`font-mono`로, 인라인 code 배경이 블록에 새지 않게 `pre code`를 무력화. raw HTML 비허용은 그대로라 XSS 안전.

**본문 렌더 보강(코드 복사·헤딩 앵커·콜아웃·각주)**: 같은 렌더러에 독자 편의 요소를 더하되 서버 렌더 기조를 유지.

- **코드블록 상단 바**: 언어 라벨 + 복사 버튼. 복사 원문은 서버에서 hast 노드 텍스트(하이라이트 span 제거, 끝 개행 1개 제거)로 뽑아 prop으로 넘기므로 **클라이언트 섬은 버튼 하나**(DOM 탐색 없음). 결과는 버튼 문구와 `role="status"`로 안내, Clipboard API 부재(비보안 컨텍스트)·거부는 실패로 표시. 가로 스크롤 `pre`는 `tabIndex=0`으로 키보드 스크롤 가능.
- **헤딩 앵커**: h2·h3(목차 대상) 옆 `#` 딥링크를 **헤딩 밖 형제**로 둬 헤딩의 접근 가능한 이름을 오염시키지 않음. 호버·포커스 시 노출, `(hover: none)` 터치 기기는 상시 노출. id는 기존 `rehype-slug`(목차와 동일 슬러그).
- **콜아웃**: GitHub 문법 `> [!NOTE|TIP|IMPORTANT|WARNING|CAUTION]`을 의존성 없는 rehype 플러그인(`lib/markdown-plugins.ts`)으로 변환 — 인용이 아니라 보조 정보라 `blockquote` 대신 `role="note"` div + 한국어 제목. 표식이 없거나 미지원 종류면 일반 인용문 유지.
- **기본 요소 보정**: 모든 `li`에 `list-disc`가 걸려 번호 목록이 점으로 보이던 결함을 `ul`/`ol`별 스타일로 수정(작업 목록 항목은 마커 없음). 인용문·GFM 각주(라벨 "각주"·되돌아가기 이름 한국어화) 스타일 추가. 콜아웃 제목 색은 3테마 모두 옅은 틴트 배경 위 **6.5:1 이상**으로 산출해 고정.
- **이미지 확대·캡션**: 본문 이미지를 버튼으로 감싸 클릭 시 네이티브 `<dialog>.showModal()` 라이트박스(포커스 트랩·바깥 inert·Esc·닫힐 때 트리거로 포커스 복귀, 백드롭 클릭 닫기). 이미지는 문단 안에 올 수 있는데 `dialog`는 `p`의 자식이 될 수 없어 **열릴 때만 body로 포털**(마크업 유효성 + 큰 이미지 지연 로드). 링크 안 이미지는 `a` 안 `button` 중첩을 피하려 확대 없이 둔다 — 서버 컴포넌트라 context 대신 hast 단계에서 표시(`rehypeMarkLinkedImages`). 제목이 있는 단독 이미지(`![alt](src "캡션")`)는 `rehypeFigures`가 `figure`/`figcaption`으로 바꾸고 img의 title을 제거(alt와 캡션을 분리해 스크린리더 중복 낭독·툴팁 중복 방지). 같은 변환을 RSS 본문에도 적용.
- **문장 속 이미지 배치**: Tailwind preflight의 `img{display:block}`과 본문 이미지·확대 버튼의 블록 여백(`my-4`) 탓에 문장 속 이미지가 기준선 위로 14px 떠 보이고(문단 높이 100px), 링크 속 이미지는 줄이 끊겼다. `rehypeFigures`가 캡션 없는 단독 이미지도 `figure`로 바꿔 **블록/인라인을 구조로 구분**하고, 문단 안 이미지·확대 버튼은 `inline-block` + `vertical-align: middle` + 여백 0(`.md-content p img`)으로 글줄 가운데에 맞춤(실측: 중심 차 14→2px, 문단 68px).
- **YouTube 임베드(파사드)**: 단독 줄의 YouTube 링크(`https://youtu.be/…` 또는 `[제목](…)`)를 `rehypeEmbeds`가 임베드로 표시하고 `YouTubeEmbed`가 **썸네일 + 재생 버튼만** 먼저 렌더, 클릭 시에만 `youtube-nocookie` iframe(autoplay·start)을 로드 → 페이지 로드 시 플레이어 JS·추적 요청 0, `aspect-video` 상자로 CLS 0. URL은 `parseYouTube`가 https·정확한 호스트·11자 id만 인정(위장 호스트·채널 등 거부), `t=1m30s`류 시작 시각 해석. 재생 후 포커스를 iframe으로 옮기고, iframe `title`(링크 텍스트 또는 일반 명칭)·"YouTube에서 보기" 대체 링크 제공. 문장 속 링크는 그대로, RSS는 링크로 유지.
- **수식·다이어그램**: 수식은 remark-math + rehype-katex로 **서버에서 렌더**(HTML + 스크린리더용 MathML) → 글 상세 독자에게 추가 JS 0, RSS엔 CSS 없이 보이는 MathML만. 인라인은 `$$…$$`만 인정하고 한 개짜리 `$`는 꺼 "$5" 같은 금액 표기의 오인을 막음(블록은 `$$` 줄·``math). `trust:false`로 `\href` 등 링크/HTML 생성 명령 차단. rehype-katex·remark-math가 katex ^0.16을 고정해 0.16 계열 저심각 권고가 남아, 공개 API만 쓰는 점·0.17/0.18 breaking이 내부 API·CSS 클래스뿐임을 확인하고 **트리 전체를 katex 0.18로 override**(화면 CSS와 렌더 버전 일치). 다이어그램은 ``mermaid를 `MermaidDiagram`이 **화면 근처에 올 때만 동적 import**(다이어그램 없는 글은 로드 0)해 그리고 테마 토글 시 다시 그림. 회원 글에도 쓰일 수 있어 이중 방어 — `securityLevel:"strict"` + 라벨을 SVG 텍스트로(`htmlLabels:false`) + 완성 SVG를 DOMPurify로 재정화(스크립트·이벤트 핸들러·`foreignObject` 제거). 검증 중 기본 HTML 라벨이 정화로 사라지는 것을 발견해 SVG 텍스트 라벨로 전환. 그리기 전·실패 시엔 원문 코드, 렌더 후엔 "원문 보기" 접이식 제공. mermaid는 공개 2주 이상 지난 12.2.0으로 고정.

### 4.21 초안 자동저장 (localStorage, 누적/용량 안전)

작성 에디터(회원·관리자)에 새로고침·실수 이탈 시 작업 유실을 막는 localStorage 자동저장을 추가. 핵심은 **누적·용량 폭주를 막는 안전 스토어**(`lib/draft-store.ts`)다.

- **안전장치**: 글당 키 1개(`byjang-draft:<scope>:<id|new>`)로 **overwrite(append 아님)** → 항목 무한증식 방지. 저장본에 `savedAt`을 남겨 **7일 TTL**, 개수 상한(12)·만료를 마운트 시 `pruneDrafts()`로 스윕. 직렬화 길이 캡(1M 코드유닛) 초과는 스킵. `setItem`이 `QuotaExceededError`로 던지면 **정리 후 1회 재시도, 그래도 실패면 조용히 포기** — 자동저장은 best-effort라 타이핑·제출을 절대 막지 않음(`typeof window` 가드 + 전 구간 try/catch).
- **두 에디터**: 회원 에디터는 controlled state라 값으로 저장/복원, 관리자 폼은 uncontrolled라 `form onInput`으로 `FormData`를 읽어 저장하고 복원 시 `elements.namedItem`으로 값을 채움(이미지 삽입 후엔 합성 `input` 이벤트로 자동저장이 잡게). 저장본이 초기값과 다를 때만 `DraftRestoreBanner`로 **복원/무시**를 제안(자동 덮어쓰기 안 함).
- **수명주기**: 제출 시 키 삭제(성공은 리다이렉트로 종료). 검증 실패로 리다이렉트가 없으면 `state` 변화 effect가 현재 값을 **재저장**해 데이터 유실 창을 닫음.
- **댓글 박스**: 최상위 댓글 입력도 같은 `draft-store`로 자동저장(키 `member:comment:<feedId>`, 디바운스 600ms). 댓글은 짧아 배너 없이 마운트 시 **조용히 복원**, 제출 성공 시 삭제(답글 폼은 일시적이라 제외).

### 4.22 이미지 CLS 방지 + lazy-load

본문 이미지가 치수 없이 렌더돼 로드 시 레이아웃이 밀리던(CLS) 문제를 제거. nginx가 `/uploads/*`를 직접 서빙해 `next/image`가 부적합하므로 **plain `<img>` + 치수 속성**으로 해결.

- **업로드 시 치수 측정**: `uploadImage`가 버퍼를 `image-size`(헤더만 파싱)로 읽어 삽입 마크다운 URL에 `?w=&h=`를 실음(`lib/image-size.ts`는 `server-only` — `lib/upload.ts`가 클라에서도 쓰이므로 격리). 손상·미지원은 null → 쿼리만 생략(업로드는 계속).
- **렌더**: `MarkdownContent`의 커스텀 `img`가 src 쿼리에서 w/h를 파싱해 `width/height`를 부여 → 브라우저가 종횡비로 공간을 예약(시프트 0), `[&_img]:h-auto`로 반응형 유지. 모든 본문 이미지에 `loading="lazy" decoding="async"`. 쿼리 없는 외부 이미지는 lazy만. 쿼리는 nginx·dev 라우트가 무시(파일 그대로 서빙).
- **업로드 전 브라우저 축소**(`lib/resize-image.ts`): 원본(휴대폰 사진 수 MB·4000px급)이 그대로 저장·서빙돼 80px 아바타도 원본이 내려갔다. 서버에서 sharp로 줄이면 단일 컨테이너 메모리 부담이 커서, 업로드 공용 훅(`useImageUpload`)이 올리기 전에 `createImageBitmap`(EXIF 방향 반영) + canvas로 **긴 변을 본문 1600px·아바타 512px 이하로 줄이고 WebP(q 0.82)**로 인코딩. 이미 작고 가벼운 파일(400KB 이하·치수 그대로)은 재압축하지 않고, 결과가 더 크거나 WebP 인코딩 미지원·디코딩 실패면 원본 그대로(형식·크기 검증은 서버가 그대로 함). 축소 후 한도를 보므로 5MB 넘는 원본도 올라간다(실측 13.6MB·3000×2000 PNG → 본문 159KB·1600×1067, 아바타 20KB·512×341).

### 4.23 예약 발행

관리자가 미래 발행 시각을 지정하면 그때까지 숨겼다가 자동 게시. 게시 전이면 수정 화면에서 시각 변경·취소·바로 게시.

- **모델 재사용**: 예약 글 = `status:"draft"` + 새 `scheduledAt`. draft는 이미 모든 공개 표면(목록·검색·상세(작성자 외)·sitemap·RSS·태그·관련·인기·인접)에서 `status:"published"` 필터로 제외되므로 **공개 쿼리 변경 0건**. 도래 시 `draft→published`로만 뒤집고 `visibility`(작성 시 선택)는 그대로 라이브.
- **발행 트리거(앱 내부 스케줄러)**: 컨테이너(`next start`)가 항상 떠 있으므로 **Next `instrumentation.ts`**가 부팅 시 `startPublishScheduler`를 1회 시작 → **2분 간격**으로 `publishDueFeeds`(`updateMany`로 `status="draft" ∧ scheduledAt≤now` 일괄 게시·`scheduledAt` 비움)를 직접 호출. **외부 cron·시크릿 불필요**(GitHub Actions schedule은 저활동 레포에서 수 시간 지연돼 신뢰 불가 → 제거). 단일 프로세스라 인터벌 1개(globalThis 가드로 중복 방지), `updateMany`라 멱등. **수동 백업**: 같은 로직을 `/api/cron/publish-scheduled`(헤더 `CRON_SECRET` **상수시간 비교**, 미설정 401)로 노출하고 `publish-scheduled.yml`(`workflow_dispatch`)로 즉시 트리거 가능.
- **시각**: 입력은 **react-day-picker**(날짜) + time 입력 → `"YYYY-MM-DDTHH:MM"`(KST 벽시계)를 hidden input으로 제출, `kstWallClockToUtc`로 UTC 변환(브라우저 TZ 무관·달력 오버플로 거부). 과거/무효는 폼 에러. 작성 폼에 **사람이 읽는 미리보기**(`formatKstWallClock` → "6월 23일 (화) 오전 7:23 발행 예정") + **과거 시각 클라 경고**(`server-only`인 `decideSchedule` 대신 `lib/kst`로 판정). **수정 화면엔 예약 컨트롤 미노출**(생성 전용 보장: `updateFeed`는 `scheduledAt` 무시).
- **관리자 운영**: 목록에 "🕒 예약: {시각}" 배지 + **"예약 취소"**·**"지금 게시"**. 회원 임시저장(`scheduledAt` null)은 영향 없음.
- **예약 수정·취소**: 처음엔 예약을 생성 때만 정할 수 있어, 시각을 바꾸거나 취소하려면 지우고 다시 써야 했다. 게시 전(`status:"draft"`) 관리자 글의 수정 화면에 **"발행" 선택**(라디오 3개 — 예약 발행(기존 시각 `toKstWallClock`으로 채움)·초안으로 보관(예약 취소)·저장하면서 바로 게시)을 두고, 서버가 `decideRelease`(순수)로 해석한다 — 아는 값만 받고(그 외·없음은 그대로), 예약은 미래만. 적용 여부는 폼이 아니라 **DB의 현재 상태**로 정해, 폼을 연 사이 스케줄러가 게시했으면 무시하고 회원 글도 무시(예약은 관리자 전용). 예약 시각 오류면 본문까지 아무것도 저장하지 않는다. 예약 취소한 글은 "📝 초안(발행 안 함)"으로 남아 다시 예약하거나 목록의 "지금 게시"(이제 예약 없는 관리자 초안도 대상)로 게시. 모든 변경은 감사 로그. 실서버로 시각 변경·취소·목록 취소·지금 게시를 확인하고, UI에서 3분 뒤로 다시 예약한 글을 **앱 스케줄러가 그 시각에 게시**하는 것까지 확인.
- **게시일 기준 정렬(`publishedAt` 불변식)**: 공개 목록·검색·태그·아카이브·RSS·llms.txt·이전/다음·상세 날짜가 모두 **작성일(`createdAt`)** 기준이라, 9월에 써 둔 글을 11월에 예약 발행하면 9월 위치에 **묻히고** RSS `pubDate`도 9월이 됐다(관리자 즉시 게시 글엔 `publishedAt`이 아예 없었음). 공개 "게시일"을 `publishedAt` 하나로 통일 — 마이그레이션이 기존 게시 글을 작성 시각으로 백필하고, **SQLite 트리거**(FTS와 같은 방식)가 "게시 상태인 글은 `publishedAt`이 항상 있다"를 보장(삽입 시 비면 작성 시각, 게시로 바뀔 때 비면 현재 시각, 명시 값은 유지). 어느 코드 경로·테스트 픽스처도 놓치지 않는다. 정렬은 `[publishedAt desc, createdAt desc]`(FTS 원시 SQL은 `COALESCE`), 표시는 `postedAt()` 헬퍼, 목록 인덱스를 `(status, visibility, publishedAt)`으로 교체, 목록 카드의 날짜 필드는 `date`(게시일)로 이름 변경.

### 4.24 발견성·구독 보강 (수정일·RSS 전문·아카이브·소개·llms.txt)

- **수정일(`Feed.editedAt`)**: `updatedAt`(`@updatedAt`)은 조회수 증가·숨김·시리즈 정렬 등 **모든 update에 갱신**돼, 기존 JSON-LD `dateModified`·sitemap `lastmod`가 사실상 "마지막 조회 시각"을 내보내고 있었다. 게시 글의 제목·요약·본문이 **실제로 바뀐 저장에서만** 기록하는 `editedAt`을 추가(관리자 `updateFeed`·회원 `publishPost` 수정 경로, 비교는 순수 `bodyChanged` — 공개범위·태그만 바꾼 저장·초안/예약 글 편집·임시저장→게시 전환은 제외). 화면엔 표시 날짜와 **KST 날짜가 다른 수정만** "· 수정 {날짜}"(`<time>`)로 노출(당일 오타 정정 생략), 검색엔진용은 `feedLastModified = editedAt ?? publishedAt ?? createdAt`. 기존 행은 NULL로 시작(마이그레이션은 컬럼 추가만).
- **RSS 전문(`content:encoded`)**: 전체·시리즈 RSS에 본문 HTML을 CDATA로 수록(본문 속 `]]>`는 구간 분할). 변환은 unified(remark-parse·gfm → remark-rehype → rehype-stringify)로 화면 렌더러와 **같은 GFM·콜아웃 규칙**을 쓰되 하이라이트·복사 버튼·앵커는 뺀 순수 HTML. raw HTML은 버리고 링크·이미지 URL엔 화면과 같은 `defaultUrlTransform` 스킴 정책(`javascript:`·`data:` 제거, `rehypeSafeUrls`)을 적용해 XSS 정책 동일, 리더는 사이트 밖에서 렌더하므로 `/uploads/…`·`/feed/…` 상대 경로를 **절대 URL로 재작성**(`rehypeAbsoluteUrls`). 시리즈 RSS는 가시성 필터를 통과한 id로만 본문을 1쿼리 추가 조회.
- **아카이브(`/archive`)**: `/feed`와 같은 범위(관리자 글)의 게시·미숨김·뷰어 가시 글을 **KST 연→월**로 묶은 전체 목록(`groupByYearMonth` — UTC 12/31 15:00 = KST 새해 경계 테스트). 연 `section`/h2 → 월 h3 → `ul`, 날짜는 `<time>`. 내비 드로어·sitemap에 추가.
- **소개(`/about`, 관리자 편집)**: 본문 마크다운을 싱글톤 `SiteConfig`(`aboutContent`·`aboutUpdatedAt`)에 저장하고 `/admin/about`에서 작성/미리보기 탭(회원 에디터 패턴)·관리자 이미지 업로드 재사용으로 편집. 저장은 `verifySession` + zod 길이 상한(2만 자) + 감사 로그(`site.about`) + 레이아웃 재검증. **비우면 비공개**: `/about`은 404, 내비 링크·sitemap·llms.txt에서 빠진다 — 레이아웃이 매 요청 확인하므로 본문을 읽지 않는 `count` 조회(`hasAbout`)로 가볍게. 공개 페이지는 점검 모드 가드, `AboutPage` JSON-LD(사이트 `Organization` @id 참조)와 평문 요약 메타 설명.
- **`/llms.txt`**: llmstxt.org 형식(H1 사이트명 → 인용 요약 → 주요 페이지·최근 글 링크)으로 AI 검색·에이전트용 안내. RSS·sitemap과 같은 공개 범위(전체공개·게시·미숨김) 최근 50개, 링크 텍스트의 대괄호 이스케이프.

### 4.25 글별 읽기 지표 (완독률·읽은 시간, 익명·일 단위)

조회수만으로는 "열어 보고 바로 나간 글"과 "끝까지 읽힌 글"을 구분할 수 없어, 글별 **완독률·평균 읽은 시간**을 `/admin/stats`에 표로 노출.

- **저장(새 식별자 없음)**: 조회 트래킹이 만든 `View` 행(방문자 쿠키·글·KST 일 유니크)에 `scrollDepth`(최대 깊이 %)·`activeSeconds`(누적 활성 초) 두 컬럼만 덧붙인다. 새 쿠키·행을 만들지 않으며, 오늘의 조회 기록이 없으면 비콘은 무시(`recordRead`). 깊이는 최댓값, 시간은 누적하되 방문자·글·하루당 3600초 상한.
- **측정(클라이언트 `ReadTracker`)**: 깊이는 문서가 아닌 **본문(article) 기준**(화면 아랫단이 본문 몇 %에 닿았나 — 댓글 길이 영향 없음, 한 화면 글은 100). 시간은 5초 틱으로, 탭이 보이고 마지막 상호작용(스크롤·키·포인터)이 30초 이내일 때만 적립(방치 탭 제외).
- **전송**: `visibilitychange`(hidden)·`pagehide`·언마운트(사이트 내 이동) 시 `navigator.sendBeacon`으로 `/api/read`에 text/plain JSON(프리플라이트 없음). 헤드리스 검증에서 **문서 언로드 순간의 비콘이 유실되는 경우**를 확인해, 활성 시간이 30초 쌓일 때마다 페이지가 살아 있는 동안에도 보내도록 보강(유실 상한 30초).
- **수신 보호**: 방문자 쿠키(`vid`)는 SameSite=Lax라 타 사이트발 POST엔 실리지 않음 → 외부에서 남의 지표 조작 불가. zod로 깊이 0~100·비콘당 증분 ≤ 600초 검증, 쿠키 없으면 204 무시.
- **집계**: 최근 30일 조회 상위 글별로 측정(비콘 수신) 조회를 분모로 완독(깊이 ≥ 90%) 비율·평균 활성 시간(`getReadStats`, Prisma `groupBy` 3회). 측정 도입 전 조회·비콘이 오지 않은 조회는 분모에서 빠지므로 "조회 / 측정"을 함께 표시, 미측정은 "—". 표는 열·행 머리글(`th scope`) 시맨틱.

### 4.26 글 수정 이력 (리비전·비교·되돌리기)

관리자 글을 실수로 덮어써도 복구할 수 있도록 저장 직전 버전을 남긴다.

- **스냅샷**: `updateFeed`가 제목·요약·본문이 실제로 바뀐 저장(`bodyChanged`)에서만 **바뀌기 직전 버전**을 `FeedRevision`에 남긴다. 저장과 **같은 트랜잭션**이라 slug 중복 등으로 저장이 실패하면 이력도 남지 않는다. 공개범위·태그만 바꾼 저장은 제외. 글당 최근 20개만 보존(초과분 정리), 글 삭제 시 CASCADE.
- **비교**: `/admin/[id]/revisions`(최신순 목록) → 한 건을 고르면 "이 버전 → 현재"의 제목·요약 변화와 본문 **줄 단위 diff**(jsdiff, 바뀐 줄 앞뒤 3줄만 남기고 긴 동일 구간은 접음). 추가·삭제는 `<ins>`/`<del>` + 보조기술용 "추가/삭제" 라벨 + 색에 의존하지 않는 `+`/`−` 기호.
- **글 저장 원자성**: 관리자 글 작성·수정이 글 저장 뒤 태그·시리즈 연결을 트랜잭션 밖에서 따로 했고 모든 실패를 "slug 중복"으로 안내했다 — 태그·시리즈 단계에서 실패하면 글은 이미 만들어졌는데 slug 오류가 떠, 다시 제출하면 이번엔 진짜 slug 충돌이 났다(원인 로그도 없음). 글·수정 이력·태그·시리즈를 **한 트랜잭션**으로 묶고(`setFeedTags`·`assignFeedSeries`가 트랜잭션 클라이언트를 받음), **slug 유일 제약 위반(P2002 — 드라이버 어댑터에선 `meta.driverAdapterError.cause.constraint.fields`)만** slug 오류로, 나머지는 원인을 로그(`swallow`)에 남기고 일반 안내. 시리즈 저장도 같은 분류.
- **되돌리기**: 확인 모달 후 `restoreRevision`이 **현재 버전을 먼저 이력으로 남기고** 같은 트랜잭션에서 교체 → 되돌리기도 되돌릴 수 있다. 게시 글이면 수정일(`editedAt`) 갱신, 감사 로그 `feed.restore`.
- **줄바꿈 정규화(검증 중 발견)**: 브라우저는 폼 제출 시 textarea 값을 **CRLF**로 보내, 다른 경로(LF)로 저장된 본문과 비교하면 모든 줄이 바뀐 것으로 보였다. `bodyChanged`·diff 모두 CRLF/LF와 마지막 줄 끝 개행 차이를 같은 내용으로 취급하도록 정규화(불필요한 이력·수정일 방지).
- **관리자 랜드마크**: 관리자 레이아웃에 `main` 랜드마크가 없던 것을 함께 보강(페이지 본문을 `<main>`으로). 같은 제목의 이력이 여럿일 수 있어 목록 링크 이름에 시각·길이를 포함해 링크 목록에서 구별되게 했다.

### 4.27 응답 캐시·SQLite 튜닝

측정 기반으로 반복 계산·불필요한 쓰기를 줄였다(단일 컨테이너라 프로세스 메모리 캐시로 충분).

- **공용 TTL 캐시(`lib/ttl-cache.ts`)**: 만료 + 개수 상한(LRU), 진행 중 계산 Promise 공유(동시 요청 1회 계산), 실패는 저장 안 함.
- **RSS**: 완성 XML을 5분 캐시 + `Cache-Control: public, max-age=300`. 글 20개 마크다운→HTML 변환이 요청마다 돌던 것(로컬 실측 89ms → 3ms). 관리자 글 저장·삭제·공개 범위 변경·시리즈 변경·예약 발행 때 비워 바로 반영. 점검 모드 검사는 캐시보다 먼저.
- **OG 이미지**: 출력이 (제목, 부제)로만 정해지므로 PNG를 키별로 캐시(104ms → 3ms) + `max-age=3600`. 글 OG는 본문 없이 공개 판정 필드만 조회.
- **편집기 미리보기 지연 로드**: `MarkdownContent`(KaTeX·하이라이트, 약 600KB)를 `next/dynamic`으로 미리보기 탭을 열 때만 받음.
- **SQLite `synchronous=NORMAL`**: WAL 권장값. 기본 FULL은 커밋마다 fsync — better-sqlite3가 동기라 그동안 메인 스레드가 멈췄다.
- **중복 인덱스 제거**: 고유 인덱스의 접두 열과 같은 일반 인덱스 3개(View·FeedReaction·CommentReaction) 삭제 — 쿼리 계획이 고유 인덱스를 커버링 인덱스로 사용함을 `EXPLAIN QUERY PLAN`으로 확인.
- **조회 중복 제거**: generateMetadata와 페이지가 각각 부르던 조회(시리즈·태그 slug, 공개 프로필, 가시 시리즈 여부)를 React `cache()`로 요청당 1회.
- **고아 업로드 정리**: 모든 글·수정 이력 본문을 메모리에 올리던 것을, 유예 기간 지난 후보 파일만 골라 파일마다 SQL `instr` 한 번으로 참조 확인.

### 4.28 로딩 화면 (loading.tsx) — 즉시 반응 vs 상태 코드

느린 연결에서 링크를 눌러도 서버 응답이 올 때까지 이전 화면이 그대로라 "눌렸는지" 알 수 없었다(로딩 화면은 피드 목록 하나뿐). 글 상세·피드 목록·인기·태그·커뮤니티·팔로잉·아카이브·시리즈·프로필·계정·알림·던파·관리자에 **실제 화면과 같은 폭의 뼈대**를 둔다(공용 `app/ui/page-loading.tsx`).

- 링크 미리받기(prefetch)에 로딩 화면이 포함돼, 데이터 요청을 3초 지연시킨 실측에서 **클릭 후 약 0.1초에 뼈대**, 3.3초에 본문으로 교체.
- 접근성: 화면 낭독기엔 `role="status"`로 "○○ 불러오는 중…"만, 뼈대는 `aria-hidden`. 가짜 제목·링크 없음, `main` 랜드마크 하나(관리자는 레이아웃의 `main` 안), 움직임 줄이기면 깜빡임 정지. 13개 화면을 같은 표로 검사.
- **트레이드오프(실측 후 결정)**: 로딩 화면이 먼저 나가면 응답이 200으로 확정돼, 그 아래 페이지의 `notFound()`·`redirect()`는 상태 코드를 바꾸지 못한다. 없는 글·시리즈·태그는 404 → **200 + `noindex`**(검색엔진은 소프트 404로 보고 색인 제외, Googlebot·Bingbot도 동일), 비로그인 계정·알림은 307 → **200 + 화면 안 이동**. 사용자 화면은 같고, 가장 많이 보는 글 상세의 즉시 반응을 택했다.
- 지켜야 하는 307은 **로딩 경계 밖(레이아웃)**에서: 관리자 인증(레이아웃 `verifySession`)과 점검 모드(레이아웃 `guardPublicAccess`)는 그대로 307. 커뮤니티만 가드가 페이지에만 있어 레이아웃을 추가했고, "로딩 화면이 있는 라우트에서 페이지가 점검 가드를 쓰면 위쪽 레이아웃에도 있어야 한다"를 구조 테스트로 고정(새 로딩 화면이 생기면 자동 검사).
- 프로덕션 빌드에서 상태 코드(정상 200·없는 글 200+noindex·비로그인 이동·관리자 307·점검 중 10개 라우트 307)와 실제 브라우저 표시·움직임 줄이기를 확인.

## 5. 성과 요약

- 런타임 이미지 **2.05GB → 876MB (−57%)**, 배포 첫 pull **10분 32초 → 37초**
- 운영 장애(디스크 고갈·OOM) 원인 규명 및 해소 → 배포 성공률·안정성 확보
- Prisma 7 드라이버 어댑터 도입으로 런타임 엔진 바이너리 제거
- 단일 관리자 → 가입·승인 회원 + 댓글·좋아요·알림·신고·모더레이션·PWA로 커뮤니티 기능 확장(역할 유니온 세션·공용 접근 제어)
- 통합 테스트 도입(17 → 1291), CI에서 타입체크·린트·테스트·이미지 빌드 게이트
- 기능 단위 PR + 자동 배포 + pre-1.0 semver 버전 관리로 변경 이력 정리
