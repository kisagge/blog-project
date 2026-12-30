"use client";
import { useEffect, useRef, useState } from "react";

type Point = { date: string; kg: number };

const DAY_MS = 86_400_000;
const label = (date: string) =>
  `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`;
const time = (date: string) => Date.parse(`${date}T00:00:00Z`);

// 체중 추이: 측정값(옅은 점·가는 선)과 7일 이동평균(글자색 2px 선 — 실제 추세), 세로선이 가까운 날짜에 붙어
// 값 표시(마우스·터치·키보드 ←/→). 그래프는 이름(요약)으로 읽히고, 같은 값을 표로도 볼 수 있다.
// 두 줄이면 범례(점·선 모양으로 구별 — 색만으로 구별하지 않음). average는 points와 같은 날짜 순서.
export default function WeightChart({
  points,
  average,
  from,
  to,
}: {
  points: Point[];
  average?: Point[];
  from: string;
  to: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);
  // 화면 읽기 안내는 키보드로 옮길 때만 — 마우스를 움직일 때마다 바꾸면 안내가 쏟아진다.
  const [announced, setAnnounced] = useState<number | null>(null);
  const moveTo = (i: number | null) => {
    setActive(i);
    setAnnounced(i);
  };

  // 칸 너비에 맞춰 다시 그린다(viewBox로 늘리면 글자·점이 같이 작아져 휴대폰에서 안 보임).
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = 160;
  const pad = { l: 36, r: 12, t: 12, b: 22 };
  const kgs = points.map((p) => p.kg);
  // 세로 범위는 값에 딱 붙지 않을 만큼만 여유(넓으면 선이 납작해져 변화가 안 보임), 최소 1kg 폭.
  const lo = Math.floor(Math.min(...kgs) - 0.2);
  const hi = Math.max(Math.ceil(Math.max(...kgs) + 0.2), lo + 1);
  const t0 = time(from);
  const span = Math.max(time(to) - t0, DAY_MS);
  const x = (d: string) =>
    pad.l + ((time(d) - t0) / span) * (width - pad.l - pad.r);
  const y = (kg: number) =>
    pad.t + ((hi - kg) / (hi - lo)) * (H - pad.t - pad.b);
  const ticks = hi - lo > 1 ? [lo, Math.round((lo + hi) / 2), hi] : [lo, hi];
  const days = Math.round((time(to) - t0) / DAY_MS) + 1;
  const first = points[0];
  const last = points[points.length - 1];
  const avgLast = average?.[average.length - 1];
  const name = `최근 ${days}일 체중: ${first.kg}kg에서 ${last.kg}kg, 최저 ${Math.min(...kgs)}kg · 최고 ${Math.max(...kgs)}kg${avgLast ? `, 7일 평균 ${avgLast.kg}kg` : ""}`;
  const cur = active === null ? null : points[active];
  const curAvg = active === null ? undefined : average?.[active];
  // 점이 많으면(긴 기간) 작게 — 겹쳐 선이 안 보이지 않게
  const dotR = points.length > 60 ? 2.5 : 4;
  const valueText = (i: number) =>
    `${label(points[i].date)} ${points[i].kg}kg${average?.[i] ? `, 7일 평균 ${average[i].kg}kg` : ""}`;

  function nearest(px: number) {
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.date) - px) < Math.abs(x(points[best].date) - px))
        best = i;
    });
    return best;
  }

  return (
    <div className="flex flex-col gap-2">
      {/* 키보드·이름은 묶음(group)이 맡고 그림은 장식 — img 역할 안의 요소는 조작 대상이 될 수 없다 */}
      <div
        ref={box}
        role="group"
        aria-label={name}
        aria-describedby="weight-chart-hint"
        tabIndex={0}
        className="relative w-fit max-w-full rounded"
        onFocus={() => moveTo(points.length - 1)}
        onBlur={() => moveTo(null)}
        onKeyDown={(e) => {
          const i = active ?? points.length - 1;
          const next =
            e.key === "ArrowLeft"
              ? Math.max(0, i - 1)
              : e.key === "ArrowRight"
                ? Math.min(points.length - 1, i + 1)
                : e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? points.length - 1
                    : null;
          if (next === null) return;
          e.preventDefault();
          moveTo(next);
        }}
      >
        <svg
          aria-hidden="true"
          width={width}
          height={H}
          className="block max-w-full touch-pan-y text-zinc-800 dark:text-zinc-100"
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setActive(nearest(e.clientX - r.left));
          }}
          onPointerLeave={() => setActive(null)}
        >
          {/* 눈금선(1px, 옅게)과 kg 눈금 */}
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={pad.l}
                x2={width - pad.r}
                y1={y(t)}
                y2={y(t)}
                className="stroke-black/10 dark:stroke-white/15"
                strokeWidth={1}
              />
              <text
                x={pad.l - 6}
                y={y(t)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-zinc-600 text-[11px] dark:fill-zinc-300"
              >
                {t}
              </text>
            </g>
          ))}
          {/* 기간 양 끝 날짜 */}
          {[from, to].map((d, i) => (
            <text
              key={d}
              x={i === 0 ? pad.l : width - pad.r}
              y={H - 4}
              textAnchor={i === 0 ? "start" : "end"}
              className="fill-zinc-600 text-[11px] dark:fill-zinc-300"
            >
              {label(d)}
            </text>
          ))}
          {cur && (
            <line
              x1={x(cur.date)}
              x2={x(cur.date)}
              y1={pad.t}
              y2={H - pad.b}
              className="stroke-zinc-400 dark:stroke-zinc-500"
              strokeWidth={1}
            />
          )}
          {/* 측정값: 평균선이 있으면 옅게(추세는 평균선이 보여 줌) */}
          <g className={average ? "text-zinc-400 dark:text-zinc-500" : ""}>
            <polyline
              points={points.map((p) => `${x(p.date)},${y(p.kg)}`).join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth={average ? 1.5 : 2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {points.map((p, i) => (
              <circle
                key={p.date}
                data-point
                cx={x(p.date)}
                cy={y(p.kg)}
                r={active === i ? dotR + 1.5 : dotR}
                fill="currentColor"
                className="stroke-background"
                strokeWidth={2}
              />
            ))}
          </g>
          {average && (
            <polyline
              data-average
              points={average.map((p) => `${x(p.date)},${y(p.kg)}`).join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
        </svg>
        {cur && (
          <div
            aria-hidden="true"
            className="bg-background pointer-events-none absolute top-0 rounded border border-black/15 px-2 py-0.5 text-xs whitespace-nowrap tabular-nums shadow-sm dark:border-white/20"
            // 오른쪽 절반의 점은 오른쪽 기준으로 붙인다 — 값 글자 길이(평균 포함)와 상관없이 칸 밖으로 넘치지 않게
            style={
              x(cur.date) > width / 2
                ? { right: Math.max(width - x(cur.date) - 40, 0) }
                : { left: Math.max(x(cur.date) - 40, 0) }
            }
          >
            {label(cur.date)} <strong>{cur.kg}kg</strong>
            {curAvg && <> · 평균 {curAvg.kg}kg</>}
          </div>
        )}
      </div>
      {average && (
        <ul
          aria-hidden="true"
          className="flex gap-4 text-xs text-zinc-600 dark:text-zinc-300"
        >
          <li className="flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full bg-zinc-400 dark:bg-zinc-500" />
            측정값
          </li>
          <li className="flex items-center gap-1.5">
            <span className="bg-foreground inline-block h-0.5 w-4 rounded" />
            7일 평균
          </li>
        </ul>
      )}
      <p
        id="weight-chart-hint"
        className="text-xs text-zinc-600 dark:text-zinc-300"
      >
        그래프에 포커스한 뒤 ←/→ 키로 날짜별 값을 볼 수 있습니다.
      </p>
      <p role="status" className="sr-only">
        {announced === null ? "" : valueText(announced)}
      </p>
      <details className="text-sm">
        <summary className="w-fit text-zinc-600 dark:text-zinc-300">
          표로 보기
        </summary>
        <table className="mt-2 w-full max-w-xs text-left tabular-nums">
          <caption className="sr-only">날짜별 체중</caption>
          <thead>
            <tr className="text-zinc-600 dark:text-zinc-300">
              <th scope="col" className="font-normal">
                날짜
              </th>
              <th scope="col" className="font-normal">
                체중
              </th>
              {average && (
                <th scope="col" className="font-normal">
                  7일 평균
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {points.map((p, i) => (
              <tr key={p.date}>
                <td>{label(p.date)}</td>
                <td>{p.kg}kg</td>
                {average && <td>{average[i]?.kg}kg</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
