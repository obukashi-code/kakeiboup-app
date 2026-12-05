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
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

export type SpeechStatus = "unsupported" | "idle" | "listening" | "denied";

const SILENCE_MS = 1600; // 話し終わってからこの時間で1件として確定
const RESTART_DELAY_MS = 250;
const MAX_QUICK_RESTARTS = 4; // 短時間に何度も切れる場合は無限ループを避けて停止

function getCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null;
}

/**
 * 連続音声認識フック。
 * 1回マイクをオンにすると、話す → 少し黙る → onSegment(テキスト) を繰り返し呼ぶ。
 * 認識セッションをできるだけ使い回すので、マイク許可の確認が出る回数も最小限になる。
 */
export function useSpeech(onSegment: (text: string) => void) {
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [transcript, setTranscript] = useState("");

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const wantRef = useRef(false); // ユーザーが「聞いていてほしい」状態か
  const autoRef = useRef(false); // 自動開始による試行か
  const fullRef = useRef(""); // セッション内の認識テキスト全体
  const committedRef = useRef(""); // そのうち登録済み（または破棄済み）の部分
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quickEnds = useRef<number[]>([]);
  const onSegmentRef = useRef(onSegment);
  onSegmentRef.current = onSegment;

  useEffect(() => {
    if (!getCtor()) setStatus("unsupported");
  }, []);

  const pending = () => {
    const full = fullRef.current;
    const done = committedRef.current;
    return (full.startsWith(done) ? full.slice(done.length) : full.slice(Math.min(done.length, full.length))).trim();
  };

  /** 未確定の発話を1件として送る */
  const flush = useCallback(() => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    silenceTimer.current = null;
    const seg = pending();
    committedRef.current = fullRef.current;
    setTranscript("");
    if (seg) onSegmentRef.current(seg);
  }, []);

  /** 古い認識セッションを確実に切り離す（iOSは終了通知が来ないことがあるので待たない） */
  const detach = useCallback((mode: "stop" | "abort") => {
    const old = recRef.current;
    recRef.current = null;
    if (!old) return;
    old.onstart = old.onresult = old.onerror = old.onend = null;
    try {
      if (mode === "stop") old.stop();
      else old.abort();
    } catch {
      /* すでに止まっている */
    }
  }, []);

  const openSession = useCallback(
    (retry = 0) => {
      const Ctor = getCtor();
      if (!Ctor) return;
      if (recRef.current) detach("abort"); // 残っている古いセッションは捨てて作り直す

      const rec = new Ctor();
      rec.lang = "ja-JP";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      fullRef.current = "";
      committedRef.current = "";
      const startedAt = Date.now();
      const alive = () => recRef.current === rec; // 自分が今のセッションか

      rec.onstart = () => alive() && setStatus("listening");
      rec.onresult = (e) => {
        if (!alive()) return;
        let full = "";
        for (let i = 0; i < e.results.length; i++) full += e.results[i][0].transcript;
        fullRef.current = full;
        setTranscript(pending());
        if (silenceTimer.current) clearTimeout(silenceTimer.current);
        silenceTimer.current = setTimeout(flush, SILENCE_MS);
      };
      rec.onerror = (e) => {
        if (!alive()) return;
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          wantRef.current = false;
          // 自動開始の失敗はタップ待ちに戻すだけ（iOSはタップ操作が必要なことがある）
          setStatus(autoRef.current ? "idle" : "denied");
        }
      };
      rec.onend = () => {
        if (!alive()) return;
        recRef.current = null;
        flush(); // 切れる直前の発話も取りこぼさない
        if (!wantRef.current || document.visibilityState !== "visible") {
          setStatus((s) => (s === "denied" ? s : "idle"));
          return;
        }
        // iOS は一定時間で認識が切れるので自動で再開する（短時間に切れ続ける場合は停止）
        const now = Date.now();
        if (now - startedAt < 3000) {
          quickEnds.current = [...quickEnds.current.filter((t) => now - t < 15000), now];
          if (quickEnds.current.length > MAX_QUICK_RESTARTS) {
            wantRef.current = false;
            quickEnds.current = [];
            setStatus("idle");
            return;
          }
        }
        restartTimer.current = setTimeout(() => openSession(), RESTART_DELAY_MS);
      };

      recRef.current = rec;
      try {
        rec.start();
      } catch {
        // 前のセッションがまだ閉じきっていない等。少し待ってやり直す
        recRef.current = null;
        if (retry < 3 && wantRef.current) {
          restartTimer.current = setTimeout(() => openSession(retry + 1), 300);
        } else {
          setStatus((s) => (s === "listening" ? "idle" : s));
        }
      }
    },
    [flush, detach],
  );

  /** 聞き取り開始（連続モード） */
  const start = useCallback(
    (opts?: { auto?: boolean }) => {
      autoRef.current = !!opts?.auto;
      wantRef.current = true;
      quickEnds.current = [];
      if (restartTimer.current) clearTimeout(restartTimer.current);
      openSession();
    },
    [openSession],
  );

  /** 聞き取り終了（話しかけ中の内容は登録する）。終了通知を待たずにすぐ止まった状態にする */
  const stop = useCallback(() => {
    wantRef.current = false;
    if (restartTimer.current) clearTimeout(restartTimer.current);
    flush();
    detach("abort"); // 内容は flush 済みなので即座に解放して次のタップに備える
    setStatus((s) => (s === "listening" ? "idle" : s));
  }, [flush, detach]);

  /** いま話しかけ中の内容だけ捨てる（聞き取りは続ける） */
  const discard = useCallback(() => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    committedRef.current = fullRef.current;
    setTranscript("");
  }, []);

  /** 完全停止（内容も捨てる） */
  const abort = useCallback(() => {
    wantRef.current = false;
    if (restartTimer.current) clearTimeout(restartTimer.current);
    discard();
    detach("abort");
    setStatus((s) => (s === "listening" ? "idle" : s));
  }, [discard, detach]);

  // アプリが裏に回ったら止め、戻ってきたら（聞き取り中だったなら）再開
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && wantRef.current && !recRef.current) openSession();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [openSession]);

  useEffect(
    () => () => {
      wantRef.current = false;
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      if (restartTimer.current) clearTimeout(restartTimer.current);
      recRef.current?.abort();
    },
    [],
  );

  return { status, transcript, start, stop, discard, abort };
}
