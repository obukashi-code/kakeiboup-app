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

const SILENCE_MS = 1800; // 話し終わってからこの時間で自動確定
const MAX_MS = 20000; // 1回の最大録音時間

function getCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null;
}

/**
 * 音声認識フック。話し終わると onFinal(テキスト) を1回呼ぶ。
 * iOS Safari では continuous が不安定なため、1発話ごとに認識を開始する。
 */
export function useSpeech(onFinal: (text: string) => void) {
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [transcript, setTranscript] = useState("");
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const textRef = useRef("");
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  useEffect(() => {
    if (!getCtor()) setStatus("unsupported");
  }, []);

  const clearTimers = () => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    if (maxTimer.current) clearTimeout(maxTimer.current);
    silenceTimer.current = maxTimer.current = null;
  };

  const stop = useCallback(() => {
    recRef.current?.stop();
  }, []);

  const cancel = useCallback(() => {
    textRef.current = "";
    setTranscript("");
    recRef.current?.abort();
  }, []);

  const start = useCallback((opts?: { auto?: boolean }) => {
    const auto = !!opts?.auto;
    const Ctor = getCtor();
    if (!Ctor || recRef.current) return;

    const rec = new Ctor();
    rec.lang = "ja-JP";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    textRef.current = "";
    setTranscript("");

    rec.onstart = () => {
      setStatus("listening");
      maxTimer.current = setTimeout(() => rec.stop(), MAX_MS);
    };
    rec.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      textRef.current = text;
      setTranscript(text);
      // 新しい言葉が来るたびに無音タイマーをリセット
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      silenceTimer.current = setTimeout(() => rec.stop(), SILENCE_MS);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        // 自動開始の失敗はタップ待ちに戻すだけ（iOSはタップ操作が必要なことがある）
        setStatus(auto ? "idle" : "denied");
      }
      // no-speech / aborted などは onend で idle に戻る
    };
    rec.onend = () => {
      clearTimers();
      recRef.current = null;
      setStatus((s) => (s === "denied" ? s : "idle"));
      const text = textRef.current.trim();
      textRef.current = "";
      setTranscript("");
      if (text) onFinalRef.current(text);
    };

    recRef.current = rec;
    try {
      rec.start();
    } catch {
      recRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      clearTimers();
      recRef.current?.abort();
    },
    [],
  );

  return { status, transcript, start, stop, cancel };
}
