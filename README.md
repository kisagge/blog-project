# BY Playground

생각과 기록을 남기는 개인 블로그. 공개 피드·던파 캐릭터 쇼케이스와 회원 커뮤니티(댓글·좋아요·알림), 관리자 CMS를 갖춘 Next.js 앱이며, Docker로 AWS Lightsail에 배포되고 `main` push 시 GitHub Actions로 자동 배포된다.

> 아키텍처·엔지니어링 결정·성과는 **[기술 개요(docs/tech-spec.md)](docs/tech-spec.md)** · [English](docs/tech-spec.en.md) 참고.

## 주요 기능

- **사이트 전체 검색**(`/search`, 헤더 검색 아이콘): 블로그·커뮤니티 글, 시리즈·태그, 회원(회원에게만)을 한 번에 — 볼 수 있는 것만, 숨긴 회원 글 제외, 검색어 강조·더보기
- **공개 피드**(`/feed`): 관리자 글 목록 + 상세(마크다운 렌더), **전문 검색(SQLite FTS5 — 제목·내용·요약, 관련도 랭킹)**, **무한스크롤(10개 단위)**, 조회수 집계, **관련 글 추천**(상세 하단, 같은 태그)
- **태그·가독성**: 글 태그(최대 5개) + 태그별 필터(`/feed?tag=`), 본문 상단 **읽는 시간 · 목차(TOC)**, 본문 **코드블록 언어 라벨·복사 버튼 · 헤딩 섹션 링크(#) · 콜아웃(`> [!NOTE]` 등 5종) · 각주 · 이미지 클릭 확대(라이트박스) · 캡션(`![설명](url "캡션")`) · 단독 줄 YouTube 링크 임베드(클릭 시 로드) · 수식(KaTeX, `$$x^2$$`) · 다이어그램(```mermaid)**, **인쇄·PDF 저장용 화면**(본문만·라이트 테마·외부 링크 주소·원문 주소)
- **커뮤니티**(`/community`): 회원이 작성한 글 목록(회원 전용 — 비회원은 안내 페이지) + **검색 필터 바**(정렬 최신/인기 토글 · 인기 태그 칩 · 본문 검색). 회원은 **임시저장(동시 ≤3) → 회원공개**로 글을 작성(게시한 글은 **게시 취소**로 다시 임시저장 — 댓글은 남음, 이미지는 **직접 올린 것만** — 다른 사이트 이미지는 독자 IP 보호를 위해 링크로)(`/account`에서 관리), 본문은 마크다운+외부 이미지 URL. 작성 화면에 **작성/미리보기 탭 + 마크다운 문법 도움말** 제공
- **공개 범위 3단계**: 전체공개 / 회원공개 / 비공개(초안). 피드·던파 공용, 단건·목록 모두 접근 제어. 관리자는 비공개 초안도 열람
- **던파 쇼케이스**: Neople OpenAPI로 캐릭터 정보(스탯·장비 등) 표시, 관리자 등록·정렬(드래그)
- **회원**: 가입 신청 → **이메일 인증**(6자리 코드, SMTP 설정 시) → 관리자 승인 → 로그인(JWT 세션, **로그인 뒤 보던 화면으로**), 비밀번호 재설정(이메일 6자리 코드), **비밀번호 변경**(`/account/password` — 현재 비밀번호 확인, 다른 기기 로그아웃, 변경 안내 메일), **내 정보(닉네임 수정·중복검사, 다른 모든 기기에서 로그아웃)**, **가입 결과 메일**(승인·거절, 관리자에겐 새 신청 알림·대기 배지), **회원 탈퇴**(`/account/withdraw` — 개인정보는 지우고 글·댓글은 "탈퇴한 회원"으로 보존, 원하면 글도 삭제. 차단 회원은 관리자가 대행하고 같은 이메일 재가입 차단)
- **회원 프로필**(`/u/[id]`, `/me`): 회원 공개 프로필(작성 글·최근 댓글·팔로워/팔로잉 수). 글·댓글·피드 카드의 회원 작성자 닉네임에서 링크(프로필은 회원 전용이라 **비회원 뷰어에겐 평문**으로 노출)
- **팔로우 + 활동 피드**(`/following`, 회원 전용): 다른 회원을 팔로우하고 팔로잉한 회원의 새 글을 모아보기. 팔로우 시 상대에게 알림, **팔로우한 회원이 새 글을 게시하면 알림**(인앱·푸시, 각각 설정에서 on/off)
- **블로그 새 글 알림**: 관리자 글이 게시돼 회원이 볼 수 있게 되면 회원에게 인앱·푸시 알림(글마다 한 번, 바로 게시·예약 발행 등 어느 경로든). 알림 설정에서 끌 수 있음
- **알림 묶기**: 읽지 않은 같은 종류·대상의 알림(내 글 댓글·답글·멘션·팔로우, 관리자의 가입 신청·신고)을 한 항목으로 — "철수님 외 2명이 …", "댓글 3개". 갱신되면 맨 위로, 푸시도 기기에서 이전 알림을 교체
- **회원 숨기기(뮤트)**: 프로필의 "숨기기"로 특정 회원의 댓글을 접고(보기로 펼침), 커뮤니티 글 목록에서 빼고, 그 회원 때문에 생기는 알림을 받지 않음. 상대는 알 수 없음. 내 계정 "숨긴 회원" 탭에서 목록·해제
- **댓글·좋아요·리액션**: 2뎁스 댓글(답글) + 댓글/피드 좋아요(연타는 디바운스로 1요청), **댓글 이모지 리액션**(👍 😂 😮 😢 🎉 다중 반응, ♥ 좋아요와 별개), **본인 댓글 수정**(“(수정됨)” 표시), **@멘션**(댓글에서 회원 멘션 시 알림+본문 강조), 비회원은 로그인 유도 모달. **실시간(SSE)**: 같은 글을 보는 다른 사용자에게 새 댓글·수정·삭제·**좋아요·리액션 수**가 새로고침 없이 반영
- **북마크(저장)**: 회원이 글을 저장하고 **저장한 글**(`/account/saved`)에서 최신순으로 모아보기(개인용 — 공개 카운트·실시간 없음)
- **신고·모더레이션**: 회원이 댓글·회원 글·**프로필(닉네임·소개·사진 — 관리자가 초기화하거나 기각)**을 사유와 함께 신고 → 관리자 큐(`/admin/reports`)에서 **숨김(복구 가능)·기각**, 회원 글은 상세에서 바로 숨김도 가능. 숨김·해제 시 작성자에게, **숨김·기각 시 신고한 회원에게 처리 결과** 알림. 숨김 콘텐츠는 목록·상세·프로필에서 가려지고 관리자만 검토 열람
- **로딩 화면**: 글 상세·목록·커뮤니티·프로필·계정·알림·던파·관리자에서 링크를 누르면 즉시 실제 화면 모양의 뼈대 표시(화면 낭독기엔 "불러오는 중" 안내, 움직임 줄이기 존중)
- **닉네임 정규화·중복 방지**: 보이지 않는 문자·분해형 한글·전각·대소문자·띄어쓰기만 다른 닉네임은 같은 닉네임으로 보고 거부(관리자 닉네임 포함), 보이지 않는 문자는 지우고 저장, 동시 가입도 DB 유일 제약으로 차단
- **업로드 보호**: 업로드한 사진(JPEG·PNG·WebP)의 촬영 위치(GPS)·기기·시각 정보를 저장 전에 제거(화질 그대로, 세로 사진 방향 유지), 회원별 업로드 용량 상한(최근 24시간 50MB·전체 1GB, 관리자 제외)
- **알림**: 인앱 알림 센터(**누른 알림만 읽음·모두 읽음·전체/안읽음 보기**·딥링크 하이라이트) + **웹 푸시**(댓글/답글·신고 접수 — 회원·관리자, 권한이 막혔으면 허용 방법 안내) + **실시간(SSE)**: 열린 탭의 헤더 벨 배지가 새로고침 없이 즉시 갱신 + **환경설정**(알림 센터의 "알림 설정"에서 알림 종류별 on/off·이 기기 푸시, 관리자는 관리자 설정에서 글 댓글 알림 on/off)
- **PWA**: 설치형(manifest·아이콘) + 서비스 워커(정적 자산만 캐시, 오프라인 시 안내 페이지 — 개인 화면은 기기에 저장하지 않음)
- **SNS 공유**: X · 카카오톡 · 네이티브 공유 · URL 복사 (og:image 포함)
- **구독·SEO**: `/rss.xml` 전체 RSS 피드 + **시리즈별 RSS**(`/series/[slug]/rss.xml`) + **태그별 RSS**(`/feed/tags/[slug]/rss.xml`) — **본문 전문 포함**(`content:encoded`), 글·태그별 **동적 OG 이미지**, `sitemap.xml`·`robots`, AI 검색용 **`/llms.txt`**
- **아카이브**(`/archive`): 전체 글을 KST 연·월별로 모아보기
- **소개**(`/about`): 관리자가 `/admin/about`에서 마크다운(작성/미리보기·이미지 첨부)으로 편집. 비워 두면 페이지·메뉴 링크가 숨겨짐
- **문의**(`/contact`): 관리자 설정의 **문의 이메일**을 안내(버튼을 눌러야 주소가 보임 — 봇 수집 방지). 메뉴, 로그인·가입·점검 화면 아래, 가입 거절 메일에도 표시. 비워 두면 모두 숨겨짐
- **수정일**: 게시 후 본문을 고친 글은 상단에 "수정 {날짜}" 표시(JSON-LD `dateModified`·sitemap에도 반영)
- **관리자 CMS**: 글·던파 캐릭터 CRUD(**글 상태 필터** — 초안·예약·전체 공개·회원 공개·비공개), 회원 승인/거절(**일괄 승인**·**거절 탭에서 대기로 되돌리기**)·차단·검색·**회원 상세**(`/admin/members/[id]` — 활동 요약·받은 신고, 글·댓글 목록에서 바로 숨김), **태그 관리**(`/admin/tags` — 이름 변경·합치기·삭제·글 없는 태그 정리), 신고 처리(숨김/기각), 본문 이미지 업로드, 공개 범위 모달, 점검 모드, **메일 발송 상태·테스트 메일**(설정에서 SMTP 설정 요약 확인·테스트 발송), **관리자 세션 관리**(설정에서 다른 모든 기기 로그아웃, 관리자 비밀번호·인증 시크릿을 바꾸면 기존 로그인 자동 종료), **예약 발행**(발행 시각 지정 → 앱 스케줄러 자동 게시, 게시 전이면 수정 화면에서 **시각 변경·예약 취소(초안 보관)·바로 게시**, 목록에서 "예약 취소"·"지금 게시"), **글 수정 이력**(본문이 바뀐 저장마다 직전 버전 보관·줄 단위 비교·되돌리기, 글당 최근 20개), **최근 댓글**(`/admin/comments` — 사이트 전체 새 댓글을 훑고 바로 숨김), **통계 대시보드**(`/admin/stats` — 조회·가입 추이·인기글·**글별 읽기 지표**(완독률·평균 읽은 시간, 익명·일 단위))
- **어뷰징 방지**: `proxy`에서 IP당 전역 요청 속도 제한(429, 링크 프리페치는 별도 예산) + 가입·로그인·비밀번호 재설정에 **Cloudflare Turnstile CAPTCHA**(무료, 키 설정 시 활성)
- **점검 모드**: 관리자가 공개 사이트를 외부 방문자에게 on/off (비어드민은 `/maintenance`로)

## 기술 스택

- **Next.js 16** (App Router, Server Actions, `proxy.ts` 미들웨어) · **React 19**
- **Prisma 7** + **SQLite** (드라이버 어댑터 `@prisma/adapter-better-sqlite3` — 런타임 쿼리 엔진 바이너리 불필요)
- **Tailwind CSS v4**
- 인증: **jose**(JWT) · 마크다운: react-markdown + remark-gfm(+ remark-math·rehype-katex 수식, mermaid 다이어그램) · 검증: zod · 드래그 정렬: @dnd-kit
- 알림: **web-push**(VAPID) · 메일: **nodemailer**(SMTP)
- 테스트: **Vitest**
- 배포: **Docker** + **AWS Lightsail** + **GitHub Actions** + nginx

## 개발 시작

```bash
pnpm install
cp .env.example .env          # 값 채우기(아래 표 참고)
pnpm prisma migrate dev       # 로컬 SQLite(dev.db) 스키마 적용
pnpm dev                      # http://localhost:3010
```

> 참고: 전문 검색용 FTS5 가상테이블·트리거(`feed_fts`)는 `schema.prisma` 밖 raw SQL(마이그레이션에 직접 작성)이라, 이후 다른 모델 변경으로 `migrate dev`를 돌리면 Prisma가 이를 모르고 **drop 마이그레이션을 제안**할 수 있다. `--create-only`로 생성 후 그 drop 구문을 제거하면 된다. 배포(`migrate deploy`)·CI는 기존 마이그레이션만 적용하므로 영향 없음.

### 환경 변수 (`.env`, 전체 예시는 `.env.example`)

| 변수                                                            | 필수 | 설명                                                                                                                                                                   |
| --------------------------------------------------------------- | :--: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                  |  ✓   | SQLite 경로 (예: `file:./dev.db`)                                                                                                                                      |
| `ADMIN_PASSWORD`                                                |  ✓   | 관리자 로그인 비밀번호(평문)                                                                                                                                           |
| `SESSION_SECRET`                                                |  ✓   | 세션 JWT 서명 키 (`openssl rand -base64 32`)                                                                                                                           |
| `ADMIN_TOTP_SECRET`                                             |      | 관리자 2FA(Google Authenticator) — 설정 시 OTP 요구(같은 코드 재사용 불가)                                                                                             |
| `UPLOAD_DIR`                                                    |      | 업로드 저장 디렉토리 (기본 `data/uploads`)                                                                                                                             |
| `NEOPLE_API_KEY`                                                |      | 던파 OpenAPI 키 (없으면 `/df` 비활성)                                                                                                                                  |
| `KAKAO_JS_KEY`                                                  |      | 카카오 JS 키 (없으면 카카오 공유 버튼 비노출)                                                                                                                          |
| `VAPID_PUBLIC_KEY` / `_PRIVATE_KEY` / `_SUBJECT`                |      | 웹 푸시 알림 키 (`npx web-push generate-vapid-keys`)                                                                                                                   |
| `SMTP_HOST` / `_PORT` / `_USER` / `_PASS` / `_FROM` / `_SECURE` |      | 비밀번호 재설정·변경 안내·**가입 이메일 인증 코드**·가입 승인/거절 결과 메일 발송(미설정 시 콘솔 로그, 가입 이메일 인증도 생략). 관리자 설정에서 상태 확인·테스트 발송 |
| `TURNSTILE_SITE_KEY` / `_SECRET_KEY`                            |      | Cloudflare Turnstile CAPTCHA(무료, 미설정 시 비활성)                                                                                                                   |
| `CRON_SECRET`                                                   |      | (선택) 예약 발행 수동 백업 엔드포인트 인증 — 정시 발행은 앱 내부 스케줄러가 처리                                                                                       |

## 스크립트

| 명령                            | 설명                        |
| ------------------------------- | --------------------------- |
| `pnpm dev`                      | 개발 서버(:3010, turbopack) |
| `pnpm build` / `pnpm start`     | 프로덕션 빌드 / 기동(:3010) |
| `pnpm test` / `pnpm test:watch` | Vitest 실행 / 워치          |
| `pnpm lint` / `pnpm format`     | ESLint / Prettier           |
| `pnpm studio`                   | Prisma Studio               |
| `pnpm totp:setup`               | 관리자 2FA 시크릿·QR 생성   |
| `pnpm pack:config`              | 비추적 설정 파일 압축(이관) |

변경 이력은 **[CHANGELOG.md](CHANGELOG.md)** 참고.

## 테스트

Vitest. 순수 로직과 함께 DB 로직은 임시 SQLite로 실제 쿼리를 검증한다(헬퍼: `lib/test-db.ts` — 스키마는 실제 마이그레이션으로 만든 템플릿을 복사). 공용 테스트 픽스처는 `test/helpers.ts`.

```bash
pnpm test
```

## 배포

Docker 이미지를 GHCR에 푸시하고 Lightsail에서 `docker compose`로 기동한다. nginx가 `/`를 앱(:3010)으로, `/uploads/`를 볼륨에서 직접 서빙한다. 절차·서버 설정은 **[docs/deploy/lightsail.md](docs/deploy/lightsail.md)** 참고.

```
GitHub Actions: test → build-and-push(GHCR, :sha) → deploy(SSH: scripts/deploy-remote.sh — 커밋 이미지 pull → 배포 전 DB 백업 → up(+migrate) → 헬스 대기 → 실패 시 이전 버전으로 자동 롤백)
```

DB는 매일 04:00 KST `DB Backup` 워크플로가 서버에 백업(14일 회전)하고, **age 공개키로 암호화한 사본을 GitHub 아티팩트로 90일 보관**한다(공개키 시크릿 `BACKUP_AGE_RECIPIENT`, 복원 절차는 배포 문서 7-1). 계속 쌓이는 기록(조회 180일·알림·감사 로그 1년·재설정 코드 1일)은 앱이 하루 1회 정리한다(`lib/retention.ts`).

**장애 알림**: 배포·백업 실패, 하루 1회 점검(`Ops Check` — 사이트 헬스·HTTPS 인증서 14일 내 만료)의 문제는 라벨 `incident` GitHub 이슈로 열리고(저장소 주인 담당 → 메일·앱 알림) 복구되면 자동으로 닫힌다(`scripts/incident.sh`). 분 단위 다운 감지는 외부 감시 서비스(UptimeRobot 등)로 — 설정은 배포 문서 7-2.

## 프로젝트 구조

```
app/          라우트
  feed/(list), feed/[slug]        공개 피드(목록·상세·댓글·OG)
  community                       회원 글 목록(회원 전용)
  df, df/[server]/[characterId]   던파 쇼케이스
  signup, signin, login           회원 가입·로그인 / 관리자 로그인
  account, account/posts/*        내 정보 · 회원 글 작성(작성/미리보기)
  u/[id], me                      회원 공개 프로필
  forgot-password/*               비밀번호 재설정(이메일 코드)
  report/*                        콘텐츠 신고(모달·액션)
  notifications                   인앱 알림 센터
  admin/*                         관리자 CMS(글·던파·회원·신고·소개·설정)
  rss.xml, series/[slug]/rss.xml, feed/tags/[slug]/rss.xml  구독(전체·시리즈·태그별 RSS, 본문 전문)
  archive                         연·월별 전체 글
  about                           소개(관리자 편집)
  sitemap.ts, robots.ts, llms.txt SEO · AI 검색 안내
  maintenance, uploads/[name]     점검 안내, 업로드 서빙
  ui/                             공용 UI 부품·훅(FormField·TabList·KstTime·AuthorName·LinkTabs, useImageUpload·useDraft·useOptimisticToggle·useServerEvent)
lib/          도메인 로직 (feeds, df-characters, users, member-posts, comments,
              likes, reports, tags, content, notifications, push, mailer,
              visibility, turnstile, rate-limit, dal, session …)
prisma/       schema.prisma + migrations
public/       manifest·service worker·아이콘
deploy/       nginx 배포 중 안내 페이지(배포가 서버에 배치)
docs/deploy/  배포 런북   ·   docs/plans/  구현 계획(완료분은 archive/)
```

## 버전 규칙

pre-1.0 semver: **feat → minor**(0.x.0), **fix → patch**(0.0.x). 기능 추가 시 `package.json` 버전을 올린다.
