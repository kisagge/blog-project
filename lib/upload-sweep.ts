import "server-only";
import {
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  utimes,
  writeFile,
} from "fs/promises";
import { join } from "path";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { uploadPath, sniffImageType } from "@/lib/save-image";
import { stripMetadata } from "@/lib/strip-metadata";

// 기존 업로드 1회 정리. 업로드 시 메타데이터 제거(0.131.5) 이전 파일엔 촬영 위치(GPS)·기기 정보가 남아 있고,
// 크기 기록(Upload.size) 이전 업로드는 0으로 계산돼 회원 용량 합산에서 빠진다 → 한 번 훑어
// ① 메타데이터를 지우고(파일 교체는 임시 파일 → rename으로 원자적, 수정 시각은 원래대로 — 고아 정리 유예 유지)
// ② 크기가 0인 기록을 실제 크기로 채운다. 끝나면 완료 표시를 남겨 다시 돌지 않는다(이후 업로드는 이미 깨끗).
// 파일 하나라도 실패하면 표시를 남기지 않아 다음 날 보존 정리 때 다시 시도(이미 처리된 파일은 그대로 통과 — 멱등).
// 오프사이트 백업(DB Backup 워크플로)이 업로드 폴더도 매일 보관하므로 되돌릴 지점이 있다.

export const SWEEP_MARKER = ".metadata-sweep-done";
const NAME_RE = /^[0-9a-f-]{36}\.(?:jpg|png|webp)$/;
const TMP_SUFFIX = ".sweep-tmp";

export type SweepResult =
  | { skipped: true }
  | {
      files: number;
      stripped: number;
      savedBytes: number;
      sizesFilled: number;
      unreadable: string[]; // 구조를 해석하지 못해 그대로 둔 파일
      failed: number; // 읽기·쓰기 오류(다음에 다시 시도)
    };

export async function sweepLegacyUploads(
  dir: string = uploadPath(""),
): Promise<SweepResult> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return { skipped: true }; // 업로드 폴더가 아직 없음
  }
  if (entries.includes(SWEEP_MARKER)) return { skipped: true };

  // 이전 실행이 중단되며 남긴 임시 파일
  for (const f of entries.filter((e) => e.endsWith(TMP_SUFFIX)))
    await unlink(join(dir, f)).catch(() => {});

  const files = entries.filter((e) => NAME_RE.test(e));
  const sizes = new Map<string, number>();
  const unreadable: string[] = [];
  let stripped = 0;
  let savedBytes = 0;
  let failed = 0;
  for (const name of files) {
    const path = join(dir, name);
    try {
      const raw = await readFile(path);
      const kind = sniffImageType(raw);
      const clean = kind ? stripMetadata(raw, kind) : null;
      if (!clean) {
        unreadable.push(name);
        sizes.set(name, raw.length);
        continue;
      }
      if (!clean.equals(raw)) {
        const { atime, mtime } = await stat(path);
        const tmp = path + TMP_SUFFIX;
        await writeFile(tmp, clean);
        await utimes(tmp, atime, mtime);
        await rename(tmp, path);
        stripped++;
        savedBytes += raw.length - clean.length;
      }
      sizes.set(name, clean.length);
    } catch (e) {
      failed++;
      console.error(
        `[upload-sweep] ${name}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  // 크기 기록이 없는(0) 업로드만 채운다 — 파일이 없는 기록은 그대로.
  const zero = await prisma.upload.findMany({
    where: { size: 0 },
    select: { name: true },
  });
  let sizesFilled = 0;
  for (const { name } of zero) {
    const size = sizes.get(name);
    if (!size) continue;
    await prisma.upload.update({ where: { name }, data: { size } });
    sizesFilled++;
  }

  const result = {
    files: files.length,
    stripped,
    savedBytes,
    sizesFilled,
    unreadable,
    failed,
  };
  if (failed === 0) {
    await writeFile(
      join(dir, SWEEP_MARKER),
      JSON.stringify({ at: new Date().toISOString(), ...result }),
    );
    await logAudit({
      action: "site.upload-sweep",
      targetType: "site",
      summary:
        `기존 업로드 정리: 파일 ${files.length}개 중 ${stripped}개에서 위치·기기 정보 제거` +
        `(${Math.round(savedBytes / 1024)}KB 감소), 크기 기록 ${sizesFilled}건` +
        (unreadable.length
          ? `, 해석 불가로 그대로 둔 파일 ${unreadable.length}개(${unreadable.slice(0, 5).join(", ")})`
          : ""),
    });
  }
  return result;
}
