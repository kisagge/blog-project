# Lightsail 배포 가이드

Next.js 16 + Prisma 7(SQLite) 앱을 AWS Lightsail VPS에 Docker로 배포하고, `main` push 시 GitHub Actions로 자동 배포한다.

- 인스턴스: **Ubuntu 24.04, x86_64**
- 고정 IP(public): **3.34.242.252** (SSH·도메인·외부 접속 대상)
- private IP: 172.26.15.33 (AWS 내부용, 이번 경로 미사용)
- 이미지: `ghcr.io/kisagge/blog-project` (**public**)
- 앱 포트: 3010 (loopback 바인딩, nginx만 접근)

---

## 1. Lightsail 인스턴스 준비 (1회)

1. Lightsail에서 Ubuntu 24.04 인스턴스 생성(2GB RAM 이상 권장).
2. **고정 IP** 생성 후 인스턴스에 연결 → `3.34.242.252`.
3. 방화벽(Networking): TCP **22, 80, 443** 허용.
4. 도메인 DNS의 A 레코드 → `3.34.242.252`.

## 2. 서버 패키지 설치 (SSH 접속 후)

```bash
sudo apt update && sudo apt install -y nginx
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER     # 적용 위해 재로그인
sudo apt install -y certbot python3-certbot-nginx
```

## 3. 앱 디렉토리 + 시크릿

```bash
sudo mkdir -p /srv/byjang/data && sudo chown -R $USER:$USER /srv/byjang
cd /srv/byjang
# 레포의 compose.yaml 내용을 이 위치에 복사 (scp 또는 붙여넣기) — 최초 1회. 이후엔 배포가 자동으로 레포 버전에 맞춘다(7. 운영)
#   scp compose.yaml ubuntu@3.34.242.252:/srv/byjang/

# 중요: 컨테이너는 비루트 유저(nextjs, uid 999)로 돈다. SQLite 파일(/data/prod.db)을
# 쓰려면 호스트 data 디렉토리를 그 uid로 넘겨야 한다(안 하면 migrate가
# "unable to open database file: /data/prod.db"로 실패).
sudo chown -R 999:999 /srv/byjang/data

# 런타임 시크릿(.env) — DATABASE_URL/NODE_ENV는 compose가 지정하므로 여기엔 둘만
cat > .env <<EOF
ADMIN_PASSWORD=원하는_관리자_비밀번호
SESSION_SECRET=$(openssl rand -base64 32)
EOF
chmod 600 .env
```

## 4. 배포용 SSH 키 (GitHub Actions → 서버)

```bash
# 서버에서 생성
ssh-keygen -t ed25519 -f ~/deploy_key -N ""
cat ~/deploy_key.pub >> ~/.ssh/authorized_keys
cat ~/deploy_key            # 이 개인키 전체를 복사해 GitHub Secret SSH_KEY로 등록
```

GitHub 저장소 → Settings → Secrets and variables → Actions에 등록:

| Secret     | 값                                         |
| ---------- | ------------------------------------------ |
| `SSH_HOST` | `3.34.242.252`                             |
| `SSH_USER` | `ubuntu`                                   |
| `SSH_KEY`  | `deploy_key` 개인키 전체(`-----BEGIN ...`) |

> GHCR 이미지가 public이라 서버 레지스트리 로그인은 불필요하다.

## 5. 첫 배포

1. `main`에 push(또는 Actions 탭에서 `Deploy` 워크플로 `Run workflow`).
2. `test` → `build-and-push`(GHCR로 이미지) → `deploy`(서버 SSH) 순서로 실행.
3. **이미지 가시성 public 전환** (최초 1회): GitHub 프로필/조직 → Packages → `blog-project` → Package settings → Change visibility → **Public**.
   - 이전에 push된 이미지가 private면 서버 `docker compose pull`이 실패하므로 public 전환 후 재실행.
4. 서버에서 컨테이너 확인:
   ```bash
   cd /srv/byjang && docker compose ps && docker compose logs --tail=30 web
   curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3010/feed   # 200
   ```

### 5-1. main 브랜치 보호

`main`은 브랜치 보호 규칙으로 **필수 검사 `test`·`build-and-push` 통과 + 최신 main 기준(strict)** 이어야 머지된다(관리자 포함, 강제 push·삭제 금지). CI가 실패한 PR이나 오래된 main 위에서만 통과한 PR이 실수로 머지되는 것을 막는다. PR은 문서만 바뀌어도 검사를 돌린다(경로 필터로 건너뛰면 필수 검사가 "대기 중"으로 남아 머지 불가) — 배포는 `main` push에서만, 문서 전용 변경은 배포 생략.

```bash
gh api repos/kisagge/blog-project/branches/main/protection \
  -q '{strict: .required_status_checks.strict, checks: [.required_status_checks.checks[].context], admins: .enforce_admins.enabled}'
```

> 의존성 PR 여러 개를 이어 머지할 때 `pnpm-lock.yaml`이 겹치면 GitHub의 "Update branch"(서버 측 텍스트 병합)를 쓰지 말 것 — 잠금 파일이 깨질 수 있다(`ERR_PNPM_LOCKFILE_MISSING_DEPENDENCY`). 로컬에서 main을 합친 뒤 `pnpm install --no-frozen-lockfile`로 재생성해 push한다.

## 6. nginx 리버스 프록시 + HTTPS

`/etc/nginx/sites-available/byjang`:

```nginx
server {
  server_name your-domain.com;
  # 업로드 이미지는 볼륨에서 직접 서빙 (앱을 거치지 않음)
  location /uploads/ {
    alias /srv/byjang/data/uploads/;
    expires 30d;
    access_log off;
  }
  location / {
    proxy_pass http://127.0.0.1:3010;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
  }
  # 앱이 응답하지 않을 때(배포·자동 재시작의 마이그레이션·기동 몇 초) 맨 502 대신 정적 안내 페이지를
  # 503 + Retry-After로(검색엔진도 일시 장애로 본다). 페이지는 배포가 /srv/byjang/nginx-down.html에 둔다.
  error_page 502 504 =503 /__byjang_down.html;
  location = /__byjang_down.html {
    internal;
    alias /srv/byjang/nginx-down.html;
    default_type text/html;
    add_header Retry-After 10 always;
    add_header Cache-Control "no-store" always;
  }
}
```

> **배포 중 안내 페이지(1회 설정)**: 위 `error_page`·`location = /__byjang_down.html` 블록을 기존 설정의 `server` 안에 추가하고 `sudo nginx -t && sudo systemctl reload nginx`. 안내 페이지(`deploy/nginx-down.html`, 외부 자원 없는 정적 HTML·10초 뒤 자동 재시도)는 배포가 매번 앱 디렉터리에 둔다. 앱은 종료 신호에 열린 실시간 연결(SSE)을 닫아 바로 내려가고(예전엔 연결이 끝나지 않아 docker가 10초 뒤 강제 종료), 브라우저는 다시 뜬 앱에 스스로 다시 연결한다.

> **클라이언트 IP 판별 전제**: 앱은 `X-Forwarded-For`의 **마지막 항목**(nginx `$proxy_add_x_forwarded_for`가 덧붙인 실제 원격 주소)을 IP로 쓴다(`lib/forwarded-ip.ts`). 첫 항목은 클라이언트가 위조할 수 있기 때문. 이 전제는 **nginx 1홉 + 앱 포트 loopback 바인딩**(`127.0.0.1:3010`)에서만 성립하므로, 앞단에 Cloudflare 프록시·CDN·로드밸런서를 추가하면 모든 사용자가 그 프록시 IP 하나로 묶인다 — 그때는 nginx `real_ip`(set_real_ip_from)로 실제 IP를 복원하거나 판별 로직을 함께 바꿀 것.

> **실시간 알림(SSE, `/api/events`)**: nginx 추가 설정 불필요. 앱이 응답에 `X-Accel-Buffering: no`를 보내 버퍼링을 끄고 25초 하트비트로 idle 타임아웃을 피한다. (장시간 SSE가 끊기면 `proxy_read_timeout`을 늘릴 수 있으나 하트비트로 충분.) 단일 컨테이너 인메모리 버스라 다중 인스턴스로 확장 시엔 외부 pub/sub 필요.

```bash
# 최초 1회: 업로드 디렉토리 생성 + 컨테이너 uid(999=nextjs)에 소유권 부여
sudo mkdir -p /srv/byjang/data/uploads
sudo chown -R 999:999 /srv/byjang/data/uploads

sudo ln -s /etc/nginx/sites-available/byjang /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d your-domain.com    # Let's Encrypt 발급 + 자동 갱신(systemd timer)
```

> `/uploads` location을 추가했다면 **반드시 `nginx -t && systemctl reload nginx`**. 빠지면 업로드 이미지가 404.

**요청 본문 크기·동시 연결 (필수)** — nginx 기본값은 본문 **1MB**라 앱 한도(이미지 5MB, 서버 액션 6MB)보다 작아 1MB 넘는 사진 업로드가 nginx에서 413으로 막힌다. 실시간 연결(SSE)은 연결당 nginx 연결 2개(클라이언트·앱)를 쓰므로 기본 `worker_connections 768`이면 동시 접속 약 380명에서 한계.

```bash
echo 'client_max_body_size 8m;' | sudo tee /etc/nginx/conf.d/byjang-upload.conf   # http 블록에 포함(conf.d/*.conf)
sudo cp /etc/nginx/nginx.conf /etc/nginx/nginx.conf.bak-$(date +%F)
sudo sed -i 's/worker_connections 768;/worker_connections 2048;/' /etc/nginx/nginx.conf
sudo nginx -t && sudo systemctl reload nginx
sudo nginx -T 2>/dev/null | grep -nE "client_max_body_size|worker_connections"   # 확인
```

> 앱도 실시간 연결을 **IP당 20개**, 전체는 **글 실시간(공개) 400개·회원 알림 300개**로 나눠 제한한다(`lib/sse.ts`, 넘으면 429) — 요청 수 제한만으로는 열어 둔 연결 수를 막지 못하기 때문. 둘 다 차도 nginx 연결은 약 1,400개라 `worker_connections 2048` 안.

### 6-1. HTTP/2 활성화 (필수)

certbot이 만드는 443 블록은 `listen 443 ssl;`뿐이라 **HTTP/1.1로 서빙**된다. 글 상세는 SSE 연결 2개(알림 `/api/events`·실시간 댓글 `/api/feed-events`)를 유지하므로, HTTP/1.1에선 브라우저의 **호스트당 6연결 한도**에 글 탭 3개 정도면 닿아 다음 탭·요청이 "Loading"에서 멈춘다. HTTP/2는 연결 하나에 요청을 다중화해 이 한도가 사실상 사라진다(앱↔nginx 구간은 `proxy_http_version 1.1` 그대로 — 로컬 연결이라 무관).

```bash
# sites-enabled 항목은 심볼릭 링크 → grep은 -R(대문자)로, sed는 링크가 아닌 실제 파일에(링크를 덮어쓰지 않게)
sudo grep -Rn "listen.*443\|http2" /etc/nginx/sites-enabled/
F=$(readlink -f /etc/nginx/sites-enabled/byjang)
sudo cp "$F" "$F.bak-$(date +%F)"

# nginx < 1.25.1 (Ubuntu 22.04의 1.18, 24.04의 1.24): listen 지시어에 http2
sudo sed -i -E 's/(listen\s+(\[::\]:)?443\s+ssl)([ ;])/\1 http2\3/' "$F"
# nginx ≥ 1.25.1이면 위 대신 443 server 블록에 `http2 on;` 한 줄 추가

grep -n "listen.*443\|http2" "$F"      # → listen 443 ssl http2; # managed by Certbot
sudo nginx -t && sudo systemctl reload nginx
curl -sI --http2 https://your-domain.com -o /dev/null -w '%{http_version}\n'   # 2
```

- certbot 자동 갱신은 `listen` 줄을 다시 쓰지 않으므로 한 번만 하면 된다.
- 되돌리기: `sudo cp "$F.bak-<날짜>" "$F" && sudo nginx -t && sudo systemctl reload nginx`.
- SSE는 HTTP/2에서도 추가 설정 없이 동작(아래 버퍼링·하트비트 설명과 동일).

### 6-2. 정적 파일(JS·CSS) 캐시 (권장)

`/_next/static/*`(파일 이름에 내용 해시가 붙은 JS·CSS)은 앱(Node)이 요청마다 **gzip으로 다시 압축**해 보낸다 — 압축 결과를 저장하지 않아, 첫 방문마다 수백 KB를 매번 압축한다(234KB 파일 기준 요청당 약 5.8ms CPU, 로컬 실측 — 서버는 더 느림). 파일 이름이 내용마다 달라 지울 일이 없으므로 nginx가 압축된 응답을 저장해 두고 내준다. 배포 직후 옛 화면이 요청하는 이전 버전 파일도 캐시에서 나가 덤으로 404가 줄어든다.

```bash
# ① http 블록(conf.d) — 캐시 저장소와 압축 방식 정규화(브라우저마다 Accept-Encoding이 달라 사본이 늘지 않게 gzip/없음 둘로)
sudo tee /etc/nginx/conf.d/byjang-static-cache.conf >/dev/null <<'NGX'
proxy_cache_path /var/cache/nginx/byjang levels=1:2 keys_zone=byjang_static:10m max_size=300m inactive=30d use_temp_path=off;
map $http_accept_encoding $byjang_ae {
  ~*gzip  gzip;
  default "";
}
NGX
```

② `server`(443) 블록 안, `location /` **위에** 추가:

```nginx
  location /_next/static/ {
    proxy_pass http://127.0.0.1:3010;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header Accept-Encoding $byjang_ae;
    proxy_cache byjang_static;
    proxy_cache_key "$host$request_uri|$byjang_ae";
    proxy_cache_valid 200 30d;     # 200만 — 404(배포 직전 잠깐)는 저장하지 않음
    proxy_ignore_headers Vary;     # 압축 방식은 키에 넣었으니 Vary로 사본을 더 쪼개지 않게
    proxy_cache_lock on;           # 같은 파일 첫 요청이 몰려도 앱엔 한 번만
    add_header X-Cache-Status $upstream_cache_status always;
  }
```

```bash
F=$(readlink -f /etc/nginx/sites-enabled/byjang); sudo cp "$F" "$F.bak-$(date +%F)"
sudo nano "$F"                                   # ② 붙여 넣기
sudo nginx -t && sudo systemctl reload nginx
# 확인: 같은 파일을 두 번 — 두 번째가 HIT
JS=$(curl -s https://your-domain.com/ | grep -o '/_next/static/chunks/[^"]*\.js' | head -1)
for i in 1 2; do curl -s -o /dev/null -D - -H 'Accept-Encoding: gzip' "https://your-domain.com$JS" | grep -i x-cache-status; done   # MISS → HIT
```

- 도커 nginx(1.27)에 같은 설정으로 실측: gzip 요청 MISS → HIT, br까지 받는 브라우저도 같은 gzip 사본 HIT, 압축 없는 요청은 별도 사본.
- 되돌리기: `sudo cp "$F.bak-<날짜>" "$F" && sudo rm /etc/nginx/conf.d/byjang-static-cache.conf && sudo nginx -t && sudo systemctl reload nginx`. 캐시 비우기는 `sudo rm -rf /var/cache/nginx/byjang/*`.

확인: `https://your-domain.com/feed` 200, `https://your-domain.com/admin` 로그인 동작
(HTTPS 종단이라 세션 쿠키 `secure:true` 정상).

## 7. 운영

- **로그**: `docker compose logs -f web` — 지금 컨테이너의 로그만(배포로 컨테이너가 다시 만들어지면 docker 로그도 지워진다). 배포·자동 롤백 직전 컨테이너의 로그는 `/srv/byjang/logs/web-<시각>-deploy|failed.log.gz`에 **최근 20개**(`DEPLOY_LOG_KEEP`)를 남긴다 — 예: `zcat logs/web-*.log.gz | grep -E 'scheduler|retention'`.
- **자동 배포 흐름**: `main` push → Deploy 워크플로가 SSH로 [`scripts/deploy-remote.sh`](../../scripts/deploy-remote.sh)를 서버에서 실행한다. ① 이번 커밋 이미지 `:<sha>` pull ② 실행 중 컨테이너에서 **배포 전 DB 백업**(`backups/prod-*.db.gz`, 실패 시 배포 중단) ③ 그 이미지를 로컬 `:latest`로 지정 ④ `docker compose up -d`(엔트리포인트가 `migrate deploy`) ⑤ healthcheck가 `healthy`가 될 때까지 최대 3분 대기(실패 시 최근 로그 80줄 출력 후 **자동 롤백** — 아래) ⑥ 기동 로그(마이그레이션 출력) 40줄 기록. 끝으로 러너가 `https://<도메인>/api/health`를 확인한다.
  - 배포는 동시에 하나만(`concurrency: production-deploy`). 연속 머지로 이전 커밋 배포가 늦게 돌면, 그 뒤에 코드 변경 커밋이 있을 때는 건너뛴다(그 커밋의 배포가 담당). 뒤 커밋이 문서뿐이면 그대로 배포.
  - 서버 `compose.yaml`은 계속 `:latest`를 가리키면 된다(배포가 로컬 `:latest`를 커밋 이미지로 바꾼다 — 레지스트리 `:latest`를 끌어오지 않아 동시 빌드 경합이 없다).
  - **`compose.yaml` 자동 동기화**: 배포마다 레포의 `compose.yaml`을 받아 `docker compose config`로 검증한 뒤, 서버 파일과 다르면 `compose.yaml.bak-<시각>`으로 백업하고 **diff를 배포 로그에 남긴 뒤** 교체한다(같으면 그대로, 검증 실패면 아무것도 바꾸지 않고 중단). 서버에서 compose를 직접 고치면 다음 배포에 레포 버전으로 되돌아가므로 **변경은 레포에서** 할 것. 레포 compose에는 healthcheck, `UPLOAD_DIR=/data/uploads`(볼륨), 로그 회전(`json-file` 10MB×3)이 들어 있다. 서버 `.env`의 `UPLOAD_DIR`이 상대 경로(`.env.example` 그대로)여도 compose의 `environment`가 우선한다.
- **수동 업데이트(특정 커밋)**: `cd /srv/byjang && DEPLOY_SHA=<sha> sh -c "$(curl -fsSL https://raw.githubusercontent.com/kisagge/blog-project/main/scripts/deploy-remote.sh)"` — 또는 GitHub에서 Deploy 워크플로 수동 실행(main 최신).
- **자동 롤백**: 새 버전이 헬스체크를 통과하지 못하면(unhealthy·종료·3분 초과) 배포 스크립트가 **배포 직전 컨테이너의 이미지**로 되돌린다 — ① 새 컨테이너 중지 ② 이전 이미지를 로컬 `:latest`로 ③ 배포 전 백업과 DB의 **마이그레이션 기록(`_prisma_migrations`) 비교**: 같으면 DB 그대로, 다르면(새 마이그레이션 적용 또는 실패 기록 — 실패 기록이 남으면 옛 버전이 `P3009`로 기동 불가) 현재 DB를 `data/backups/failed-deploy-<시각>.db`로 **보존**한 뒤 배포 전 백업으로 복원(WAL 제거 포함) ④ 이전 버전 기동·헬스 대기. 롤백에 성공해도 **배포 잡은 실패**로 끝난다(알림 대상).
  - 로그에서 확인: `::error::<sha> 배포 실패 → 이전 버전으로 롤백했습니다`, DB 단계 `[rollback] 마이그레이션 기록 같음 — DB 유지` 또는 `[rollback] 배포 전 백업으로 DB 복원 — 실패 시점 DB: …`.
  - 복원했다면 배포~롤백 사이(보통 수 분, 새 버전이 응답하지 못한 구간)에 쓰인 데이터는 `failed-deploy-*.db`에만 있다 — 필요하면 거기서 옮긴다.
  - **롤백도 실패**(`::error::롤백도 실패`)하거나 첫 배포라 이전 이미지가 없으면 자동 복구 없이 멈춘다 → 아래 수동 롤백. 배포 전 백업을 못 만든 경우(컨테이너가 꺼져 있었음)는 이미지만 되돌린다.
- **수동 롤백**: 위 수동 업데이트를 이전 커밋 sha로 실행(배포 전 백업도 함께 남음). 스키마를 되돌려야 하면 배포 직전 백업(`data/backups/prod-<시각>.db.gz`)으로 7-1 복원 절차의 서버 교체 단계를 따른다.
- **마이그레이션 작성 원칙**: 롤백은 "DB를 배포 전으로 되돌리거나, 마이그레이션이 없었으면 그대로"라서, 새 마이그레이션은 **추가 위주**(열·테이블 추가)로 쓰고 열 삭제·이름 변경은 코드가 더 이상 쓰지 않게 된 다음 배포로 미룬다(옛 코드가 새 스키마에서도 돌게).
- **DB 백업**: 매일 04:00 KST `DB Backup` 워크플로가 서버 로컬 백업(`/srv/byjang/data/backups`, 14일 회전)을 만들고, **암호화한 사본을 GitHub 아티팩트로 90일 보관**(오프사이트 — 아래 7-1). 업로드 이미지(`data/uploads`)도 같은 공개키로 암호화한 묶음을 별도 아티팩트(`uploads-backup-…`)로 함께 보관. 즉석 수동 백업: `cd /srv/byjang && docker compose exec -T web sh scripts/backup-db.sh` — 온라인 `.backup`이라 쓰기 중에도 안전(`cp`로 DB 파일만 복사하면 WAL에 남은 최근 기록이 빠질 수 있음). 배포 직전에도 자동으로 `predeploy-<시각>.db.gz`를 만들고 **최근 10개만** 남긴다(하루 백업 `prod-*`과 따로 — 오프사이트 사본은 `prod-*`만). 업로드 묶음 크기는 백업 실행의 작업 요약에 남고, 1GB(`UPLOADS_WARN_MB`)를 넘으면 경고, 묶기에 실패하면 잡이 실패해 `[장애:backup]` 이슈가 열린다.
- **보존 정리**: 앱이 하루 1회(배포 후 10분 뒤 첫 실행) 오래된 조회 기록(180일)·알림(읽음 90일·안 읽음 1년)·감사 로그(1년)·재설정 코드(1일)를 지운다. 확인: `docker compose logs web | grep retention` → `[retention] views=… notifications=… auditLogs=… resetCodes=… orphanUploads=…`. 기간은 `lib/retention.ts`의 `RETENTION_DAYS`. 같은 실행에서 **어디에서도 참조하지 않고 30일 지난 업로드 파일**(작성 취소·본문에서 뺀 이미지)도 지운다(`lib/upload-cleanup.ts`).
- **기존 업로드 1회 정리**: 보존 정리가 처음 돌 때(배포 10분 뒤) 이미 올라간 사진의 위치·기기 정보를 지우고 업로드 크기 기록을 채운다. 결과는 관리자 **감사 로그**에 "기존 업로드 정리: …"로 남고, 끝나면 `data/uploads/.metadata-sweep-done`이 생겨 다시 돌지 않는다. 다시 돌리려면 이 파일을 지우면 된다. 해석하지 못한 파일은 손대지 않고 이름을 감사 로그에 남긴다.

### 7-1. 오프사이트 백업 (암호화 아티팩트)

저장소가 **공개**라 아티팩트는 로그인한 누구나 받을 수 있다 → [age](https://age-encryption.org) **공개키로 암호화**해 올리고, 복호화용 **개인키는 운영자만** 보관한다(CI엔 공개키만 있음).

**최초 1회 — 키 만들기·등록** (로컬 PC):

```bash
brew install age                              # macOS (리눅스: apt install age)
age-keygen -o ~/byjang-backup-key.txt         # 개인키 파일 생성 — 비밀번호 관리자·오프라인 저장소에 따로 보관
grep '^# public key:' ~/byjang-backup-key.txt # → age1... (공개키)
gh secret set BACKUP_AGE_RECIPIENT --body 'age1...'   # 공개키만 GitHub Secret으로
gh workflow run backup.yml                    # 즉시 1회 실행해 확인
```

> 개인키를 잃으면 모든 오프사이트 사본을 열 수 없다. **개인키를 서버나 저장소에 두지 말 것.** 시크릿이 없으면 워크플로는 경고만 남기고 서버 로컬 백업은 정상 수행한다.

**복원**:

```bash
gh run list --workflow backup.yml --limit 5   # 원하는 날짜의 실행 ID
gh run download <run-id> -D restore/          # restore/db-backup-prod-YYYYMMDD-HHMMSS.db.gz/…​.age
age -d -i ~/byjang-backup-key.txt -o prod.db.gz restore/*/prod-*.db.gz.age
gunzip prod.db.gz && sqlite3 prod.db 'PRAGMA integrity_check;'   # → ok
# 서버 교체: docker compose stop web → /srv/byjang/data/prod.db 덮어쓰기(+ -wal/-shm 삭제) → docker compose start web

# 업로드 이미지(같은 실행의 uploads-backup-… 아티팩트)
age -d -i ~/byjang-backup-key.txt -o uploads.tar.gz restore/uploads-*/uploads-*.tar.gz.age
tar -tzf uploads.tar.gz | head                                    # uploads/<uuid>.png …
# 서버 교체: tar -xzf uploads.tar.gz -C /srv/byjang/data   (→ /srv/byjang/data/uploads/, 가린 글 이미지는 uploads-hidden/)
```

- **매일 자동 무결성 점검**: `DB Backup` 워크플로가 최신 백업을 암호화하기 전에 `scripts/verify-backup.sh`로 압축을 풀어 `PRAGMA integrity_check`(=ok)·필수 테이블(User·Feed·Comment·_prisma_migrations)·실패한 마이그레이션 기록 없음까지 확인한다. 실패하면 백업 잡이 실패해 `[장애:backup]` 이슈가 열린다. 결과 요약(마이그레이션 수·회원·글·댓글 수)은 실행의 작업 요약(Summary)에 남는다.
- **자동 복구(autoheal)**: Docker는 healthcheck가 unhealthy가 돼도 컨테이너를 재시작하지 않는다(재시작 정책은 프로세스 종료에만 반응). 그래서 배포가 `scripts/autoheal.sh`를 앱 디렉터리에 두고 호스트 cron(1분)을 한 번만 등록한다 — unhealthy면 직전 로그 40줄을 남기고 `docker compose restart web`. 배포 중(`.deploying` 잠금, 30분 이내)이거나 최근 15분 안에 재시작했으면 건너뛴다(재시작으로 안 고쳐지는 장애는 외부 감시가 알림). 기록: `/srv/byjang/autoheal.log`. 확인: `crontab -l | grep autoheal`. 끄려면 그 줄을 지우면 된다(다음 배포가 다시 등록하니 영구히 끄려면 워크플로의 `DEPLOY_AUTOHEAL_B64`도 뺄 것).
- 정기 점검: 분기마다 한 번 위 복원 절차로 **암호화 사본을 실제로 복호화**해 열리는지 확인 권장(자동 점검은 복호화 전 평문 단계까지만 — 개인키는 CI에 없음).
- **마이그레이션**: 새 마이그레이션이 포함된 이미지가 뜨면 컨테이너 entrypoint의 `prisma migrate deploy`가 자동 적용.

### 7-2. 장애 알림

**GitHub 이슈 알림 (설정 불필요)** — 문제가 생기면 저장소에 라벨 `incident` 이슈가 **저장소 주인을 담당자로** 열려 메일·GitHub 앱 푸시로 온다. 제목은 `[장애:<키>] …`라 같은 장애는 한 이슈에 모이고(다시 실패하면 댓글로 누적), 복구되면 댓글을 남기고 자동으로 닫힌다. 스크립트: `scripts/incident.sh`.

| 키             | 언제 열림                                                                                              | 언제 닫힘                    | 워크플로                  |
| -------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------- | ------------------------- |
| `deploy`       | main 배포의 test·build·deploy 중 하나라도 실패(자동 롤백돼도 실패로 봄)                                | 다음 배포 성공               | `Deploy`의 `notify` 잡    |
| `backup`       | 매일 DB 백업 실패                                                                                      | 다음 백업 성공               | `DB Backup`의 `notify` 잡 |
| `site`         | 하루 1회 점검에서 `/api/health`가 3회 연속 실패                                                        | 다음 점검 정상               | `Ops Check`               |
| `cert`         | HTTPS 인증서가 **14일 안에 만료**(또는 인증서를 못 받음)                                               | 갱신 확인                    | `Ops Check`               |
| `disk`         | 매일 점검에서 서버 디스크 사용률 **85% 이상**(SSH `df`)                                                | 다음 점검에서 기준 미만      | `Ops Check`               |
| `backup-stale` | 마지막으로 성공한 DB 백업이 **48시간보다 오래됨**(백업 워크플로가 아예 안 돌면 실패 알림도 없어서)     | 다음 점검에서 최근 백업 확인 | `Ops Check`               |
| `scheduler`    | 앱 내부 예약 작업(예약 발행·보존 정리)이 기준 시간 동안 성공하지 못함(`/api/health`의 `jobs: "stale"`) | 다음 점검에서 `jobs: "ok"`   | `Ops Check`               |
| `offsite`      | 오프사이트 백업 공개키(`BACKUP_AGE_RECIPIENT`)가 없어 백업이 서버 안에만 있음                          | 키 설정 후 다음 백업         | `DB Backup`               |

- 알림이 오는지 확인: `gh workflow run ops-check.yml -R kisagge/blog-project -f test=true` → `[장애:test] 알림 테스트` 이슈가 열렸다가 바로 닫힌다(메일·앱 알림 확인).
- **GitHub 예약 실행은 이 레포에서 5~14시간 늦게 돈다**(실측: 04:00 KST 예정 백업이 오후~밤에 실행). 그래서 `Ops Check`는 인증서 만료처럼 **며칠 단위 점검용**이고, 분 단위 다운 감지는 아래 외부 감시가 맡는다. 또한 공개 저장소의 예약 워크플로는 **60일간 저장소 활동이 없으면 GitHub이 꺼 버린다** — 오래 커밋이 없으면 Actions 탭에서 다시 켤 것.

**외부 감시 서비스 (분 단위 다운 감지, 1회 설정)** — 서버가 통째로 죽거나 네트워크가 끊겨도 알 수 있도록 서버 밖에서 감시한다. 예: [UptimeRobot](https://uptimerobot.com) 무료 플랜.

1. 가입 후 **Add New Monitor** → 유형 **HTTP(s)**
2. URL `https://by-jang-blog.xyz/api/health`, 간격 **5분**
   - 이 경로는 DB 핑·**디스크 여유(1GB·2% 미만이면 full)·실제 쓰기**까지 확인해, DB가 죽거나 디스크가 거의 찼거나 쓰기가 실패하면 503을 돌려준다(본문에 `disk`·`write` 상태). 앱의 요청 제한(proxy)·방문 기록에서 제외돼 있어 감시 요청이 통계나 한도에 섞이지 않는다.
   - 컨테이너 healthcheck·자동 복구·배포 헬스 대기는 `?shallow=1`(DB 핑만)을 쓴다 — 디스크가 찼다고 재시작하면 고쳐지지 않고 재시작만 반복하므로.
3. 알림 연락처(Alert Contacts)에 메일, 필요하면 모바일 앱 푸시 추가
4. (선택) 같은 서비스의 SSL 만료 알림을 켜도 된다 — `Ops Check`의 `cert`와 겹쳐도 무방

## 트러블슈팅

- `deploy` job만 실패: `SSH_HOST/SSH_USER/SSH_KEY` 시크릿 누락/오타, 또는 서버 방화벽 22 차단 확인.
- `docker compose pull` 권한 오류: 이미지가 아직 private → 5-3 public 전환.
- 로그인 후 바로 로그아웃됨: HTTPS 미적용 상태에서 `secure` 쿠키가 안 붙는 경우 → nginx+certbot로 HTTPS 적용 필요.
- 컨테이너가 migrate에서 종료: `.env`의 권한/값, `/srv/byjang/data` 쓰기 권한 확인.
- 글 탭을 여러 개 열면 새 탭이 "Loading"에서 멈춤: HTTP/1.1 서빙으로 SSE 연결이 호스트당 6연결 한도를 채운 상태 → 6-1 HTTP/2 활성화. 확인: `curl -sI https://your-domain.com -o /dev/null -w '%{http_version}\n'`이 `2`.
