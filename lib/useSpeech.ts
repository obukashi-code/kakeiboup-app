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
const RESTART_DELAY_MS = 300;
const STOP_FALLBACK_MS = 1500; // 停止の完了通知が来ない場合に待つ上限
const START_FALLBACK_MS = 4000; // 開始の通知が来ない場合に待つ上限
const MAX_QUICK_RESTARTS = 4; // 短時間に何度も切れる場合は無限ループを避けて停止

function getCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null;
}

/**
 * 連続音声認識フック。
 * 1回マイクをオンにすると、話す → 少し黙る → onSegment(テキスト) を繰り返し呼ぶ。
 *
 * iPhone 対策:
 * - 認識オブジェクトは1つを使い回す（作り直すとiOSで音が拾えなくなることがある）
 * - 停止 → 再開時は、前回の停止が完全に終わってから開始する（終わらなければ一定時間後に強制）
 */
export function useSpeech(onSegment: (text: string) => void) {
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [transcript, setTranscript] = useState("");
  const [log, setLog] = useState<string[]>([]);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const phaseRef = useRef<Phase>("idle");
  const wantRef = useRef(false); // ユーザーが「聞いていてほしい」状態か
  const autoRef = useRef(false); // 自動開始による試行か
  const fullRef = useRef(""); // セッション内の認識テキスト全体
  const committedRef = useRef(""); // そのうち登録済み（または破棄済み）の部分
  const sessionStartedAt = useRef(0);
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quickEnds = useRef<number[]>([]);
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

  // 循環参照を避けるため、開始処理は ref 経由で呼ぶ
  const beginRef = useRef<() => void>(() => {});

  /** 認識オブジェクトを1つだけ作ってイベントを設定 */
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
      if (phaseRef.current === "stopping") return; // 開始直後に止められた
      phaseRef.current = "running";
      sessionStartedAt.current = Date.now();
      setStatus("listening");
    };
    rec.onaudiostart = () => addLog("onaudiostart");
    rec.onspeechstart = () => addLog("onspeechstart");
    rec.onresult = (e) => {
      if (phaseRef.current !== "running") return; // 停止後に届いた結果は無視（二重登録防止）
      let full = "";
      for (let i = 0; i < e.results.length; i++) full += e.results[i][0].transcript;
      fullRef.current = full;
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
        recRef.current = null; // 許可が出た後は新しい認識オブジェクトで始める
        phaseRef.current = "idle";
        // 自動開始の失敗はタップ待ちに戻すだけ（iOSはタップ操作が必要なことがある）
        setStatus(autoRef.current ? "idle" : "denied");
      }
    };
    rec.onend = () => {
      addLog("onend");
      clearTimer(fallbackTimer);
      const wasRunning = phaseRef.current === "running";
      phaseRef.current = "idle";
      if (wasRunning) flush(); // 切れる直前の発話も取りこぼさない

      if (!wantRef.current || document.visibilityState !== "visible") {
        setStatus((s) => (s === "denied" ? s : "idle"));
        return;
      }
      // 停止→再開の途中、または iOS が自動で切った場合はここで開始し直す
      const now = Date.now();
      if (wasRunning && now - sessionStartedAt.current < 3000) {
        quickEnds.current = [...quickEnds.current.filter((t) => now - t < 15000), now];
        if (quickEnds.current.length > MAX_QUICK_RESTARTS) {
          addLog("連続で切れたため停止");
          wantRef.current = false;
          quickEnds.current = [];
          setStatus("idle");
          return;
        }
      }
      clearTimer(restartTimer);
      restartTimer.current = setTimeout(() => beginRef.current(), RESTART_DELAY_MS);
    };

    recRef.current = rec;
    return rec;
  }, [addLog, flush]);

  /** 認識を開始（すでに動いている／止まりかけの場合は適切に待つ） */
  const begin = useCallback(() => {
    const rec = getRec();
    if (!rec || !wantRef.current) return;
    const phase = phaseRef.current;
    if (phase === "running" || phase === "starting") return;
    if (phase === "stopping") {
      // 前回の停止が終わったら onend から再開される。来なければ強制的にやり直す
      addLog("停止完了を待っています");
      clearTimer(fallbackTimer);
      fallbackTimer.current = setTimeout(() => {
        addLog("停止完了が来ないので強制リセット");
        try {
          rec.abort();
        } catch {
          /* noop */
        }
        phaseRef.current = "idle";
        beginRef.current();
      }, STOP_FALLBACK_MS);
      return;
    }

    fullRef.current = "";
    committedRef.current = "";
    phaseRef.current = "starting";
    addLog("start()");
    try {
      rec.start();
    } catch (err) {
      addLog(`start失敗 ${(err as Error).name}`);
      phaseRef.current = "idle";
      clearTimer(restartTimer);
      restartTimer.current = setTimeout(() => beginRef.current(), 400);
      return;
    }
    // 開始通知が来ないまま固まった場合の保険
    clearTimer(fallbackTimer);
    fallbackTimer.current = setTimeout(() => {
      if (phaseRef.current !== "starting") return;
      addLog("開始通知が来ないので作り直し");
      try {
        rec.abort();
      } catch {
        /* noop */
      }
      recRef.current = null; // 次回は新しい認識オブジェクトで
      phaseRef.current = "idle";
      beginRef.current();
    }, START_FALLBACK_MS);
  }, [getRec, addLog]);
  beginRef.current = begin;

  /** 聞き取り開始（連続モード） */
  const start = useCallback(
    (opts?: { auto?: boolean }) => {
      autoRef.current = !!opts?.auto;
      wantRef.current = true;
      quickEnds.current = [];
      clearTimer(restartTimer);
      addLog(opts?.auto ? "自動開始" : "タップで開始");
      begin();
    },
    [begin, addLog],
  );

  /** 停止の共通処理 */
  const halt = useCallback(
    (keepText: boolean) => {
      wantRef.current = false;
      clearTimer(restartTimer);
      if (keepText) flush();
      else {
        clearTimer(silenceTimer);
        committedRef.current = fullRef.current;
        setTranscript("");
      }
      setStatus((s) => (s === "listening" ? "idle" : s));
      const rec = recRef.current;
      const phase = phaseRef.current;
      if (!rec || phase === "idle" || phase === "stopping") return;
      phaseRef.current = "stopping";
      addLog("stop()");
      try {
        rec.stop();
      } catch {
        phaseRef.current = "idle";
        return;
      }
      // 停止完了通知が来ない場合の保険
      clearTimer(fallbackTimer);
      fallbackTimer.current = setTimeout(() => {
        if (phaseRef.current !== "stopping") return;
        addLog("停止完了が来ないので強制リセット");
        try {
          rec.abort();
        } catch {
          /* noop */
        }
        phaseRef.current = "idle";
        if (wantRef.current) beginRef.current();
      }, STOP_FALLBACK_MS);
    },
    [flush, addLog],
  );

  /** 聞き取り終了（話しかけ中の内容は登録する） */
  const stop = useCallback(() => {
    addLog("タップで停止");
    halt(true);
  }, [halt, addLog]);

  /** 完全停止（内容も捨てる） */
  const abort = useCallback(() => halt(false), [halt]);

  /** いま話しかけ中の内容だけ捨てる（聞き取りは続ける） */
  const discard = useCallback(() => {
    clearTimer(silenceTimer);
    committedRef.current = fullRef.current;
    setTranscript("");
  }, []);

  // アプリに戻ってきたら（聞き取り中だったなら）再開
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && wantRef.current) beginRef.current();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(
    () => () => {
      wantRef.current = false;
      clearTimer(silenceTimer);
      clearTimer(restartTimer);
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
