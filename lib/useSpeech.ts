"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Web Speech API の最小限の型（TypeScript標準の型定義に含まれないため）
type SpeechRecognitionResultLike = { isFinal: boolean; 0: { transcript: string } };
type SpeechRecognitionEventLike = { resultIndex: number; results: ArrayLike<SpeechRecognitionResultLike> };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
};

export type SpeechStatus = "unsupported" | "idle" | "listening" | "denied";

/** 認識エンジンの状態（内部用） */
type Phase = "idle" | "starting" | "running" | "stopping";

const SILENCE_MS = 1600; // 話し終わってからこの時間で1件として確定
const PAUSE_TO_STOP_MS = 3 * 60 * 1000; // 一時停止がこれだけ続いたら本当にマイクを止める（電池対策）
const START_FALLBACK_MS = 4000; // 開始の通知が来ない場合に待つ上限
const MIN_HEALTHY_SESSION_MS = 5000; // これより短く切れたセッションは異常扱い（再読み込みループ防止）
const RELOAD_KEY = "kakeibo.micReloads";
const MAX_RELOADS_PER_MIN = 3;

function getCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null;
}

/** 直近1分の再読み込み回数を確認して、上限内なら記録して true */
function allowReload(): boolean {
  try {
    const now = Date.now();
    const list = (JSON.parse(sessionStorage.getItem(RELOAD_KEY) ?? "[]") as number[]).filter((t) => now - t < 60000);
    if (list.length >= MAX_RELOADS_PER_MIN) return false;
    sessionStorage.setItem(RELOAD_KEY, JSON.stringify([...list, now]));
    return true;
  } catch {
    return false;
  }
}

/**
 * 連続音声認識フック。
 * 1回マイクをオンにすると、話す → 少し黙る → onSegment(テキスト) を繰り返し呼ぶ。
 *
 * iPhone(iOS 18)対策：
 *   同じページ内で2回目以降に開始した音声認識は、マイクが動いていても音を拾わない不具合がある。
 *   そのため
 *   - 「停止」ボタンは認識を本当に止めず「一時停止」（聞こえた内容を無視するだけ）にする
 *   - どうしても新しい認識が必要なとき（長時間停止後・iOSが自動で切った後）は
 *     ページを再読み込みして「1回目の認識」としてやり直す
 */
export function useSpeech(onSegment: (text: string) => void) {
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [transcript, setTranscript] = useState("");
  const [log, setLog] = useState<string[]>([]);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const phaseRef = useRef<Phase>("idle");
  const sessionsRef = useRef(0); // このページで実際に動き出した認識の回数
  const wantRef = useRef(false); // ユーザーが「聞いていてほしい」状態か
  const pausedRef = useRef(false); // 認識は動いているが結果を無視している状態
  const autoRef = useRef(false); // 自動開始による試行か
  const fullRef = useRef(""); // セッション内の認識テキスト全体
  const committedRef = useRef(""); // そのうち登録済み（または破棄済み）の部分
  const sessionStartedAt = useRef(0);
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pauseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSegmentRef = useRef(onSegment);
  onSegmentRef.current = onSegment;

  const addLog = useCallback((msg: string) => {
    const d = new Date();
    const t = `${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}.${String(
      Math.floor(d.getMilliseconds() / 100),
    )}`;
    setLog((l) => [...l.slice(-39), `${t} ${msg}`]);
  }, []);

  useEffect(() => {
    if (!getCtor()) setStatus("unsupported");
  }, []);

  const clearTimer = (r: React.MutableRefObject<ReturnType<typeof setTimeout> | null>) => {
    if (r.current) clearTimeout(r.current);
    r.current = null;
  };

  const pending = () => {
    const full = fullRef.current;
    const done = committedRef.current;
    return (full.startsWith(done) ? full.slice(done.length) : full.slice(Math.min(done.length, full.length))).trim();
  };

  /** 未確定の発話を1件として送る */
  const flush = useCallback(() => {
    clearTimer(silenceTimer);
    const seg = pending();
    committedRef.current = fullRef.current;
    setTranscript("");
    if (seg) onSegmentRef.current(seg);
  }, []);

  /** いま話しかけ中の内容を捨てる */
  const discard = useCallback(() => {
    clearTimer(silenceTimer);
    committedRef.current = fullRef.current;
    setTranscript("");
  }, []);

  const beginRef = useRef<() => void>(() => {});

  /** 新しい認識が必要だがこのページではもう使えない → 再読み込みでやり直す */
  const reloadForFreshMic = useCallback(() => {
    if (!allowReload()) {
      addLog("再読み込みの上限に達したため停止");
      wantRef.current = false;
      setStatus("idle");
      return false;
    }
    addLog("マイクを作り直すため再読み込み");
    window.location.reload();
    return true;
  }, [addLog]);

  const getRec = useCallback((): SpeechRecognitionLike | null => {
    if (recRef.current) return recRef.current;
    const Ctor = getCtor();
    if (!Ctor) return null;
    const rec = new Ctor();
    rec.lang = "ja-JP";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      addLog("onstart");
      clearTimer(fallbackTimer);
      phaseRef.current = "running";
      sessionsRef.current += 1;
      sessionStartedAt.current = Date.now();
      if (!pausedRef.current) setStatus("listening");
    };
    rec.onaudiostart = () => addLog("onaudiostart");
    rec.onspeechstart = () => addLog("onspeechstart");
    rec.onresult = (e) => {
      let full = "";
      for (let i = 0; i < e.results.length; i++) full += e.results[i][0].transcript;
      fullRef.current = full;
      if (pausedRef.current || phaseRef.current !== "running") {
        committedRef.current = full; // 一時停止中に聞こえた内容は登録しない
        return;
      }
      const p = pending();
      addLog(`onresult「${p.slice(-20)}」`);
      setTranscript(p);
      clearTimer(silenceTimer);
      silenceTimer.current = setTimeout(flush, SILENCE_MS);
    };
    rec.onerror = (e) => {
      addLog(`onerror ${e.error}${e.message ? ` (${e.message})` : ""}`);
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        wantRef.current = false;
        recRef.current = null; // 許可後に作り直せるように
        setStatus(autoRef.current ? "idle" : "denied");
      }
    };
    rec.onend = () => {
      addLog("onend");
      clearTimer(fallbackTimer);
      clearTimer(pauseTimer);
      const wasRunning = phaseRef.current === "running";
      const lasted = Date.now() - sessionStartedAt.current;
      phaseRef.current = "idle";
      if (wasRunning && !pausedRef.current) flush(); // 切れる直前の発話も取りこぼさない

      if (!wantRef.current || pausedRef.current || document.visibilityState !== "visible") {
        setStatus((s) => (s === "denied" ? s : "idle"));
        return;
      }
      // 聞き取り中に iOS が自動で切った → 正常に動いていたセッションなら作り直す
      if (wasRunning && lasted >= MIN_HEALTHY_SESSION_MS) {
        beginRef.current();
      } else {
        addLog("すぐに切れたため停止");
        wantRef.current = false;
        setStatus((s) => (s === "denied" ? s : "idle"));
      }
    };

    recRef.current = rec;
    return rec;
  }, [addLog, flush]);

  /** 聞き取りを開始／再開 */
  const begin = useCallback(() => {
    if (!wantRef.current) return;
    const phase = phaseRef.current;

    // 認識が動いたまま（一時停止中）なら、無視をやめるだけで即再開
    if (phase === "running" || phase === "starting") {
      clearTimer(pauseTimer);
      if (pausedRef.current) {
        pausedRef.current = false;
        discard(); // 一時停止中の内容は捨てる
        addLog("再開（認識は継続中）");
      }
      if (phase === "running") setStatus("listening");
      return;
    }
    if (phase === "stopping") return; // onend の後で判断

    pausedRef.current = false;
    // このページで2回目以降の認識は iOS で音を拾わないので、再読み込みして1回目として始める
    if (sessionsRef.current >= 1) {
      reloadForFreshMic();
      return;
    }

    const rec = getRec();
    if (!rec) return;
    fullRef.current = "";
    committedRef.current = "";
    phaseRef.current = "starting";
    addLog("start()");
    try {
      rec.start();
    } catch (err) {
      addLog(`start失敗 ${(err as Error).name}`);
      phaseRef.current = "idle";
      wantRef.current = false;
      setStatus("idle");
      return;
    }
    clearTimer(fallbackTimer);
    fallbackTimer.current = setTimeout(() => {
      if (phaseRef.current !== "starting") return;
      addLog("開始通知が来ないため停止");
      try {
        rec.abort();
      } catch {
        /* noop */
      }
      phaseRef.current = "idle";
      wantRef.current = false;
      setStatus("idle");
    }, START_FALLBACK_MS);
  }, [getRec, addLog, discard, reloadForFreshMic]);
  beginRef.current = begin;

  /** 聞き取り開始（連続モード） */
  const start = useCallback(
    (opts?: { auto?: boolean }) => {
      autoRef.current = !!opts?.auto;
      wantRef.current = true;
      addLog(opts?.auto ? "自動開始" : "タップで開始");
      begin();
    },
    [begin, addLog],
  );

  /** 一時停止（認識は止めずに結果を無視する） */
  const pause = useCallback(
    (keepText: boolean) => {
      wantRef.current = false;
      if (keepText) flush();
      else discard();
      setStatus((s) => (s === "listening" ? "idle" : s));
      const phase = phaseRef.current;
      if (phase !== "running" && phase !== "starting") return;
      pausedRef.current = true;
      addLog("一時停止（マイクは待機中）");
      // 長く使わなければ電池のために本当に止める（次回は再読み込みで再開）
      clearTimer(pauseTimer);
      pauseTimer.current = setTimeout(() => {
        if (!pausedRef.current || !recRef.current) return;
        addLog("一時停止が長いのでマイクを停止");
        phaseRef.current = "stopping";
        try {
          recRef.current.stop();
        } catch {
          phaseRef.current = "idle";
        }
      }, PAUSE_TO_STOP_MS);
    },
    [flush, discard, addLog],
  );

  /** 聞き取り終了（話しかけ中の内容は登録する） */
  const stop = useCallback(() => {
    addLog("タップで停止");
    pause(true);
  }, [pause, addLog]);

  /** 聞き取りを止めて内容も捨てる（編集中など） */
  const abort = useCallback(() => pause(false), [pause]);

  useEffect(
    () => () => {
      wantRef.current = false;
      clearTimer(silenceTimer);
      clearTimer(pauseTimer);
      clearTimer(fallbackTimer);
      try {
        recRef.current?.abort();
      } catch {
        /* noop */
      }
    },
    [],
  );

  return { status, transcript, start, stop, discard, abort, log };
}
