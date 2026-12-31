"use client";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
} from "react";
import { INPUT_CLASS, PRIMARY_BTN } from "@/lib/ui";
import type { FormState } from "@/lib/form-state";
import { addSetAction, searchExercisesAction } from "./actions";

type Found = { name: string; weightKg: number; reps: number };
const FIELD = `${INPUT_CLASS} w-full focus:border-black/50 focus:shadow-none focus-visible:shadow-none dark:focus:border-white/50`;

// 운동 세트 추가: 종목·무게(맨몸은 비움)·횟수. 추가해도 값이 그대로 남아 같은 세트는 버튼만 다시 누르면 된다.
// 종목을 치면 전에 한 종목이 뜨고, 고르면 지난번 마지막 세트의 무게·횟수가 채워진다(고쳐서 추가 가능).
// 제출 이벤트에서 직접 불러 폼 초기화(React 19)로 값이 사라지지 않게.
export default function WorkoutForm({ date }: { date: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    addSetAction.bind(null, date),
    undefined,
  );
  const [v, setV] = useState({ exercise: "", weightKg: "", reps: "" });
  const [found, setFound] = useState<Found[]>([]);
  const [picked, setPicked] = useState("");
  const seq = useRef(0);

  // 종목이 바뀌면 잠깐 기다렸다가 전에 한 종목을 찾는다(늦게 온 이전 결과는 버림).
  useEffect(() => {
    const q = v.exercise.trim();
    if (!q || q === picked) return;
    const my = ++seq.current;
    const t = setTimeout(async () => {
      const res = await searchExercisesAction(q);
      if (my === seq.current) setFound(res);
    }, 200);
    return () => clearTimeout(t);
  }, [v.exercise, picked]);

  const shown = v.exercise.trim() && v.exercise !== picked ? found : [];
  const err = (k: string) => state?.errors?.[k]?.[0];
  const control = (k: "exercise" | "weightKg" | "reps") => ({
    id: `set-${k}`,
    name: k,
    value: v[k],
    "aria-invalid": err(k) ? (true as const) : undefined,
    "aria-describedby": err(k) ? `set-${k}-error` : undefined,
    className: FIELD,
  });
  const errorText = (k: string) =>
    err(k) && (
      <p
        id={`set-${k}-error`}
        role="alert"
        className="text-xs text-red-600 dark:text-red-400"
      >
        {err(k)}
      </p>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="mt-3 flex flex-col gap-3"
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_7rem_6rem]">
        <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
          <label htmlFor="set-exercise" className="text-sm font-medium">
            종목
          </label>
          <input
            {...control("exercise")}
            onChange={(e) => {
              setPicked("");
              setV({ ...v, exercise: e.target.value });
            }}
            maxLength={40}
            autoComplete="off"
          />
          {errorText("exercise")}
          <p aria-live="polite" className="sr-only">
            {shown.length > 0 ? `전에 한 종목 ${shown.length}개` : ""}
          </p>
          {shown.length > 0 && (
            <ul
              aria-label="전에 한 종목"
              className="flex flex-col rounded-md border border-black/15 text-sm dark:border-white/20"
            >
              {shown.map((f) => (
                <li key={f.name}>
                  <button
                    type="button"
                    onClick={() => {
                      setPicked(f.name);
                      setV({
                        exercise: f.name,
                        weightKg: f.weightKg > 0 ? String(f.weightKg) : "",
                        reps: String(f.reps),
                      });
                      setFound([]);
                      document.getElementById("set-weightKg")?.focus();
                    }}
                    className="flex w-full justify-between gap-3 px-3 py-1.5 text-left hover:bg-black/[.04] dark:hover:bg-white/[.06]"
                  >
                    <span className="truncate">{f.name}</span>
                    <span className="shrink-0 text-zinc-500 tabular-nums">
                      {f.weightKg > 0 ? `${f.weightKg}kg × ` : ""}
                      {f.reps}회
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="set-weightKg" className="text-sm font-medium">
            무게(kg)
          </label>
          <input
            {...control("weightKg")}
            onChange={(e) => setV({ ...v, weightKg: e.target.value })}
            inputMode="decimal"
            placeholder="맨몸은 비움"
          />
          {errorText("weightKg")}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="set-reps" className="text-sm font-medium">
            횟수
          </label>
          <input
            {...control("reps")}
            onChange={(e) => setV({ ...v, reps: e.target.value })}
            inputMode="numeric"
          />
          {errorText("reps")}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className={`${PRIMARY_BTN} w-fit`}
        >
          {pending ? "추가 중…" : "세트 추가"}
        </button>
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-300">
          {state?.message ?? ""}
        </p>
      </div>
    </form>
  );
}
