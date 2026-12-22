import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";

export type VoicePhase = "idle" | "listening" | "transcribing" | "speaking";

interface UseVoiceOrderOptions {
  token: string | null;
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
}

function pickAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read recorded audio."));
    reader.readAsDataURL(blob);
  });
}

function explainMicError(err: unknown): string {
  const domErr = err as { name?: string; message?: string };
  switch (domErr?.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Microphone permission was blocked. Allow microphone access in your browser bar (or open the app directly in a new tab) and try again.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "No microphone was found on this device.";
    case "NotReadableError":
    case "TrackStartError":
      return "Your microphone is busy in another app. Close it and try again.";
    case "SecurityError":
      return "Microphone capture requires HTTPS or localhost.";
    default:
      return domErr?.message || "Could not start the microphone.";
  }
}

export function useVoiceOrder({ token, onTranscript, onError }: UseVoiceOrderOptions) {
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const maxTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const shouldSendRef = useRef(true);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);
  const tokenRef = useRef(token);

  onTranscriptRef.current = onTranscript;
  onErrorRef.current = onError;
  tokenRef.current = token;

  const cleanupCapture = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (maxTimeoutRef.current) {
      clearTimeout(maxTimeoutRef.current);
      maxTimeoutRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    recorderRef.current = null;
    setAudioLevel(0);
    setElapsedSec(0);
  }, []);

  const stopSpeaking = useCallback(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.src = "";
      activeAudioRef.current = null;
    }
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
    setSpeakingMessageId(null);
    setPhase((prev) => (prev === "speaking" ? "idle" : prev));
  }, []);

  const stopListening = useCallback((send = true) => {
    shouldSendRef.current = send;
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        cleanupCapture();
        setPhase("idle");
      }
    } else {
      cleanupCapture();
      setPhase("idle");
    }
  }, [cleanupCapture]);

  const startListening = useCallback(async () => {
    if (!tokenRef.current) {
      onErrorRef.current("Session is still loading. Try again in a second.");
      return;
    }
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      onErrorRef.current("Audio recording is not supported in this browser.");
      return;
    }

    stopSpeaking();
    chunksRef.current = [];
    shouldSendRef.current = true;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      onErrorRef.current(explainMicError(err));
      setPhase("idle");
      return;
    }

    streamRef.current = stream;
    const mimeType = pickAudioMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
    } catch {
      recorder = new MediaRecorder(stream);
    }
    recorderRef.current = recorder;

    const effectiveMime = (recorder.mimeType || mimeType || "audio/webm")
      .split(";")[0]
      .trim();

    recorder.ondataavailable = (evt) => {
      if (evt.data && evt.data.size > 0) {
        chunksRef.current.push(evt.data);
      }
    };

    recorder.onstop = () => {
      const sendNow = shouldSendRef.current;
      const recordedChunks = chunksRef.current.slice();
      chunksRef.current = [];
      cleanupCapture();

      if (!sendNow || recordedChunks.length === 0) {
        setPhase("idle");
        return;
      }

      const authToken = tokenRef.current;
      if (!authToken) {
        setPhase("idle");
        return;
      }

      const blob = new Blob(recordedChunks, { type: effectiveMime });
      if (blob.size < 400) {
        onErrorRef.current("Did not catch that. Please try speaking a little longer.");
        setPhase("idle");
        return;
      }

      setPhase("transcribing");
      void (async () => {
        try {
          const base64 = await blobToBase64(blob);
          const result = await api.transcribeVoice(authToken, base64, effectiveMime);
          const text = result.text.trim();
          if (!text) {
            onErrorRef.current("Could not hear any speech. Please try again.");
            setPhase("idle");
            return;
          }
          setPhase("idle");
          onTranscriptRef.current(text);
        } catch (err) {
          onErrorRef.current(
            err instanceof Error ? err.message : "Voice transcription failed."
          );
          setPhase("idle");
        }
      })();
    };

    recorder.start(200);
    setPhase("listening");

    const startedAt = Date.now();
    timerRef.current = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);

    // Safety cap at 25 seconds per voice utterance
    maxTimeoutRef.current = setTimeout(() => {
      stopListening(true);
    }, 25_000);

    // Live audio level meter + hands-free auto-stop on silence
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);

        let heardSpeech = false;
        let speechMs = 0;
        let lastSoundAt = Date.now();
        let lastFrameAt = Date.now();

        const tick = () => {
          if (!recorderRef.current || recorderRef.current.state !== "recording") return;
          analyser.getByteTimeDomainData(samples);
          let sumSq = 0;
          for (let i = 0; i < samples.length; i++) {
            const norm = (samples[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / samples.length);
          const level = Math.min(1, rms * 5.5);
          setAudioLevel(level);

          const now = Date.now();
          const dt = now - lastFrameAt;
          lastFrameAt = now;

          if (rms > 0.032) {
            speechMs += dt;
            lastSoundAt = now;
            if (speechMs >= 260) {
              heardSpeech = true;
            }
          }

          // Automatically finish once the user pauses for 1.6s after speaking
          if (heardSpeech && now - lastSoundAt > 1600) {
            stopListening(true);
            return;
          }

          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }
    } catch {
      // Metering is optional; user can still stop manually
    }
  }, [cleanupCapture, stopListening, stopSpeaking]);

  const speak = useCallback(
    async (text: string, messageId?: string) => {
      const clean = text
        .replace(/\*\*/g, "")
        .replace(/`/g, "")
        .replace(/#+\s*/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!clean) return;

      stopSpeaking();
      if (messageId) setSpeakingMessageId(messageId);
      setPhase("speaking");

      const authToken = tokenRef.current;
      if (authToken) {
        try {
          const res = await api.synthesizeVoice(authToken, clean);
          const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
          activeAudioRef.current = audio;
          audio.onended = () => {
            if (activeAudioRef.current === audio) {
              activeAudioRef.current = null;
            }
            setSpeakingMessageId(null);
            setPhase((p) => (p === "speaking" ? "idle" : p));
          };
          audio.onerror = () => {
            if (activeAudioRef.current === audio) {
              activeAudioRef.current = null;
            }
            setSpeakingMessageId(null);
            setPhase((p) => (p === "speaking" ? "idle" : p));
          };
          await audio.play();
          return;
        } catch {
          // Gracefully fall through to browser speechSynthesis
        }
      }

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          const utterance = new SpeechSynthesisUtterance(clean.slice(0, 600));
          utterance.lang = "en-IN";
          const voices = window.speechSynthesis.getVoices();
          const preferred =
            voices.find((v) => v.lang.toLowerCase() === "en-in") ||
            voices.find((v) => v.lang.toLowerCase().startsWith("en-")) ||
            null;
          if (preferred) utterance.voice = preferred;
          utterance.onend = () => {
            setSpeakingMessageId(null);
            setPhase((p) => (p === "speaking" ? "idle" : p));
          };
          utterance.onerror = () => {
            setSpeakingMessageId(null);
            setPhase((p) => (p === "speaking" ? "idle" : p));
          };
          window.speechSynthesis.speak(utterance);
          return;
        } catch {
          // ignore
        }
      }

      setSpeakingMessageId(null);
      setPhase("idle");
      onErrorRef.current("Voice playback is unavailable right now.");
    },
    [stopSpeaking]
  );

  useEffect(() => {
    return () => {
      cleanupCapture();
      stopSpeaking();
    };
  }, [cleanupCapture, stopSpeaking]);

  return {
    phase,
    audioLevel,
    elapsedSec,
    speakingMessageId,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
