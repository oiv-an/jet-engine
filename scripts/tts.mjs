// Text to speech through the ElevenLabs API. The key comes from the environment only.
// ELEVENLABS_API_URL replaces the address for a compatible proxy.
import { writeFileSync } from "node:fs";

const API = process.env.ELEVENLABS_API_URL || "https://api.elevenlabs.io";

export async function speak(text, voice, file, settings = {}) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set");
  const url = `${API}/v1/text-to-speech/${voice}?output_format=mp3_44100_128`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      model_id: "eleven_v4",
      language_code: "ru",
      text,
      voice_settings: { stability: 0.45, similarity_boost: 0.8, ...settings },
    }),
    signal: AbortSignal.timeout(90000),
  });
  if (!response.ok)
    throw new Error(
      `TTS ${response.status}: ${(await response.text()).slice(0, 300)}`,
    );
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  return file;
}
