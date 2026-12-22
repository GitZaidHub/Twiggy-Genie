import { GoogleGenAI } from "@google/genai";

// Dedicated v1beta client for audio transcription & TTS (SDK 3.0+ defaults to v1).
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/mp3",
]);

function normalizeAudioMimeType(raw?: string): string {
  const base = (raw ?? "audio/webm").split(";")[0].trim().toLowerCase();
  if (ALLOWED_AUDIO_MIME_TYPES.has(base)) {
    if (base === "audio/x-m4a" || base === "audio/m4a") return "audio/mp4";
    if (base === "audio/x-wav") return "audio/wav";
    return base;
  }
  return "audio/webm";
}

function mimeToExtension(mimeType: string): string {
  switch (mimeType) {
    case "audio/mp4":
      return "m4a";
    case "audio/ogg":
      return "ogg";
    case "audio/wav":
      return "wav";
    case "audio/mpeg":
    case "audio/mp3":
      return "mp3";
    default:
      return "webm";
  }
}

function redactSecrets(text: string): string {
  return text.replace(
    /\b(sk-[a-zA-Z0-9_-]{8,}|gsk_[a-zA-Z0-9_-]{8,}|AIza[a-zA-Z0-9_-]{8,})\b/g,
    "[REDACTED]"
  );
}

async function transcribeWithGroqWhisper(
  audioBuffer: Buffer,
  mimeType: string
): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Groq fallback is not configured.");
  }

  const ext = mimeToExtension(mimeType);
  const form = new FormData();
  const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
  form.append("file", blob, `order.${ext}`);
  form.append("model", "whisper-large-v3-turbo");
  form.append("response_format", "json");
  form.append(
    "prompt",
    "Indian food ordering in English or Hinglish. Terms: biryani, dosa, paneer, Jain, veg, eggetarian, masala, mild, spicy, peanut, dairy, gluten, rupees."
  );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Whisper error (${res.status}): ${redactSecrets(text.slice(0, 200))}`);
    }
    const json = JSON.parse(text) as { text?: string };
    return (json.text ?? "").trim();
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeAudioClip(params: {
  audioBase64: string;
  mimeType?: string;
}): Promise<{ text: string; provider: "gemini" | "groq" }> {
  const mimeType = normalizeAudioMimeType(params.mimeType);
  const cleanedBase64 = params.audioBase64.replace(/^data:audio\/[^;]+;base64,/, "").trim();
  if (!cleanedBase64) {
    throw new Error("Empty audio recording received.");
  }
  const buffer = Buffer.from(cleanedBase64, "base64");
  if (buffer.byteLength < 250) {
    throw new Error("Recording was too short. Hold or speak for at least a second.");
  }
  if (buffer.byteLength > 6 * 1024 * 1024) {
    throw new Error("Audio clip is too large (max 6 MB).");
  }

  let geminiError: string | null = null;

  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const interaction = await audioAi.interactions.create({
        model: "gemini-3.5-transcribe",
        input: [
          {
            type: "audio",
            data: cleanedBase64,
            mime_type: mimeType,
          },
          {
            type: "text",
            text: "Transcribe this food ordering request verbatim in Latin script (English or Hinglish). Return only the spoken words with no extra commentary.",
          },
        ],
        store: false,
      });
      const transcript = (interaction.output_text ?? "").trim();
      if (transcript) {
        return { text: transcript, provider: "gemini" };
      }
      return { text: "", provider: "gemini" };
    } catch (err) {
      geminiError = redactSecrets(err instanceof Error ? err.message : String(err));
      console.warn("Gemini transcription fallback triggered:", geminiError);
    }
  }

  if (process.env.GROQ_API_KEY?.trim()) {
    const transcript = await transcribeWithGroqWhisper(buffer, mimeType);
    return { text: transcript, provider: "groq" };
  }

  throw new Error(
    geminiError
      ? `Voice transcription failed: ${geminiError}`
      : "No voice transcription provider is configured on the server."
  );
}

export async function synthesizeSpeech(params: {
  text: string;
}): Promise<{ audioBase64: string; mimeType: string }> {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    throw new Error("Gemini TTS is not configured on the server.");
  }

  const cleaned = params.text
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/#+\s*/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);

  if (!cleaned) {
    throw new Error("Nothing to speak.");
  }

  const interaction = await audioAi.interactions.create({
    model: "gemini-3.8-flash-lite-tts",
    input: [
      {
        type: "text",
        text: cleaned,
        annotations: [
          {
            type: "speech_metadata",
            style: "Warm, natural, concise food ordering assistant",
          },
        ],
      },
    ],
    response_format: { type: "audio" },
    generation_config: {
      speech_config: [
        {
          language: "en-IN",
          voice: "Kore",
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error("TTS returned no audio data.");
  }

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || "audio/wav",
  };
}
