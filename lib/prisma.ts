import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/app/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Prisma 7 dropped the built-in query engine — a driver adapter is now required.
// Local SQLite (DATABASE_URL="file:./dev.db") is served by better-sqlite3.
// timeout = busy_timeout(ms). better-sqlite3 기본도 5000이지만 의도를 명시한다.

// 프로세스 전역 단일 클라이언트(=SQLite 연결 하나). 개발의 HMR 재평가뿐 아니라 운영에서도 고정한다 —
// 운영 빌드는 이 모듈을 계층(instrumentation·라우트 핸들러·페이지/서버 액션)마다 따로 평가해, 예전엔
// 연결이 셋이었다. 그러면 한 연결이 쓰기 잠금을 쥔 대화형 트랜잭션 동안 다른 연결의 쓰기가 busy_timeout(5초)
// 만큼 동기로 이벤트 루프를 멈추고(잠금 쥔 쪽도 커밋하지 못해) 결국 SQLITE_BUSY로 실패할 수 있었다.
// 연결이 하나면 어댑터가 트랜잭션을 차례로 실행한다(lib/events·lib/sse와 같은 globalThis 패턴).
export const prisma = (globalForPrisma.prisma ??= new PrismaClient({
  adapter: new PrismaBetterSqlite3({
    url: process.env.DATABASE_URL!,
    timeout: 5000,
  }),
}));

// WAL 모드: 쓰기(조회수 트래킹·댓글·좋아요)가 읽기를 막지 않아 동시 처리량↑.
// 파일 레벨 영구 설정이라 1회 적용으로 충분(이후 -wal/-shm로 유지). 연결 전/빌드 실패는 무시.
void prisma.$executeRawUnsafe("PRAGMA journal_mode = WAL").catch(() => {});
// synchronous=NORMAL: WAL에서 권장값. 기본 FULL은 커밋마다 fsync — better-sqlite3는 동기라 그동안
// 메인 스레드가 멈춘다(조회 기록 등 쓰기가 잦음). NORMAL은 손상 위험 없이 정전 시 마지막 커밋 몇 개만
// 잃을 수 있다. 연결 단위 설정이지만 어댑터 연결이 하나라 1회면 충분.
void prisma.$executeRawUnsafe("PRAGMA synchronous = NORMAL").catch(() => {});
