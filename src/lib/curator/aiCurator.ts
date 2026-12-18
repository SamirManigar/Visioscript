import fs from "fs";
import path from "path";
import { downloadAndEncodeClip, extractUrlMetadata, UniversalClipMetadata } from "@/core/downloader/videoDownloader";
import { getWritableDownloadDir } from "@/lib/mediaStorage";

// Multi-key helper for Gemini
export function getGeminiApiKeys(): string[] {
  const keysStr = process.env.GOOGLE_GENERATIVE_AI_API_KEYS || process.env.GOOGLE_GENERATIVE_AI_API_KEY || "";
  return keysStr.split(",").map(k => k.trim()).filter(Boolean);
}

// Multi-key helper for ElevenLabs
export function getElevenLabsApiKeys(): string[] {
  const keysStr = process.env.ELEVENLABS_API_KEYS || process.env.ELEVENLABS_API_KEY || "";
  return keysStr.split(",").map(k => k.trim()).filter(Boolean);
}

export interface CuratedClipResult {
  id: string;
  sourceUrl: string;
  localVideoUrl: string;
  title: string;
  startSeconds: number;
  endSeconds: number;
  rank: number;
  overlayText: string;
  narrationScript: string;
  narrationAudioUrl?: string;
  channelTitle: string;
  thumbnailUrl: string;
}

/**
 * Generate Voiceover via ElevenLabs using key rotation
 */
export async function generateNarrationAudio(
  clipId: string,
  text: string,
  voiceId: string = "pNInz6obpgDQGcFmaJgB" // Adam / default natural voice
): Promise<string | null> {
  const apiKeys = getElevenLabsApiKeys();
  if (apiKeys.length === 0 || !text.trim()) return null;

  const audioFileName = `narration_${clipId}.mp3`;
  const audioFilePath = path.join(getWritableDownloadDir(), audioFileName);

  if (fs.existsSync(audioFilePath)) {
    return `/api/file?f=${audioFileName}`;
  }

  for (const apiKey of apiKeys) {
    try {
      console.log(`🎙️ [curator] Generating TTS narration for clip ${clipId} with ElevenLabs...`);
      const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify({
          text,
          model_id: "eleven_turbo_v2_5",
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.75,
          },
        }),
      });

      if (!response.ok) {
        console.warn(`❌ [curator] ElevenLabs key ending in ...${apiKey.slice(-4)} failed: ${response.status}`);
        continue;
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      fs.writeFileSync(audioFilePath, buffer);
      console.log(`✅ [curator] Narration audio saved to ${audioFileName}`);
      return `/api/file?f=${audioFileName}`;
    } catch (err) {
      console.error(`❌ [curator] Network error with ElevenLabs key:`, err);
    }
  }

  return null;
}

import { execFile } from "child_process";
import { promisify } from "util";
const execFileAsync = promisify(execFile);

/**
 * Extracts 4 keyframes from a local video using FFmpeg for visual AI analysis
 */
export async function extractKeyframesForClip(
  filePath: string,
  duration: number
): Promise<Array<{ timestamp: number; base64: string }>> {
  if (!fs.existsSync(filePath) || duration <= 0) return [];
  const ffmpegBin = path.join(
    process.cwd(),
    "node_modules",
    "ffmpeg-static",
    process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"
  );
  if (!fs.existsSync(ffmpegBin)) return [];

  const timestamps = [
    Math.max(0.4, Math.round(duration * 0.15 * 10) / 10),
    Math.max(0.8, Math.round(duration * 0.40 * 10) / 10),
    Math.max(1.2, Math.round(duration * 0.65 * 10) / 10),
    Math.max(1.6, Math.min(duration - 0.4, Math.round(duration * 0.85 * 10) / 10)),
  ];

  const frames: Array<{ timestamp: number; base64: string }> = [];

  for (const t of timestamps) {
    const tmpFrame = path.join(
      getWritableDownloadDir(),
      `f_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`
    );
    try {
      await execFileAsync(ffmpegBin, [
        "-y",
        "-ss", t.toString(),
        "-i", filePath,
        "-vframes", "1",
        "-vf", "scale=480:-1",
        "-q:v", "4",
        tmpFrame,
      ]);
      if (fs.existsSync(tmpFrame)) {
        const buf = fs.readFileSync(tmpFrame);
        frames.push({
          timestamp: t,
          base64: buf.toString("base64"),
        });
        fs.unlinkSync(tmpFrame);
      }
    } catch {
      if (fs.existsSync(tmpFrame)) {
        try { fs.unlinkSync(tmpFrame); } catch {}
      }
    }
  }

  return frames;
}

/**
 * Analyze clips with Gemini 2.5 Flash using multimodal frame analysis,
 * niche-aware context instructions, and decoupled commentary bodies.
 */
export async function analyzeClipsWithGemini(
  clips: Array<UniversalClipMetadata & { localPath?: string }>,
  niche?: string,
  subNiche?: string,
  topic?: string
): Promise<Array<{
  clipIndex: number;
  startSeconds: number;
  endSeconds: number;
  rank: number;
  overlayText: string;
  commentaryBody: string;
}>> {
  const apiKeys = getGeminiApiKeys();
  if (apiKeys.length === 0) {
    console.warn("[curator] No Gemini API keys configured. Using fallback highlight cuts.");
    return clips.map((c, i) => ({
      clipIndex: i + 1,
      startSeconds: 0,
      endSeconds: Math.min(15, c.durationSeconds),
      rank: clips.length - i,
      overlayText: c.title.slice(0, 30),
      commentaryBody: c.title.slice(0, 60),
    }));
  }

  // Extract keyframes for all clips in parallel to give Gemini real visual context
  console.log(`📸 [curator] Extracting keyframe snapshots across ${clips.length} clips for visual analysis...`);
  const clipFrames = await Promise.all(
    clips.map(c => c.localPath ? extractKeyframesForClip(c.localPath, c.durationSeconds) : Promise.resolve([]))
  );

  const clipDescriptions = clips
    .map((c, i) => `Clip ${i + 1} (Title: "${c.title}", Platform: ${c.platform}, Duration: ${c.durationSeconds}s)`)
    .join("\n");

  // Determine Niche Guidance for Accurate Tone & Commentary
  const fullContext = `${niche || ""} ${subNiche || ""} ${topic || ""}`.toLowerCase();
  let nicheGuidance = "";

  if (
    fullContext.includes("gadget") ||
    fullContext.includes("tech") ||
    fullContext.includes("invention") ||
    fullContext.includes("product") ||
    fullContext.includes("edc") ||
    fullContext.includes("car") ||
    fullContext.includes("mod") ||
    fullContext.includes("tool")
  ) {
    nicheGuidance = `
NICHE DETECTED: Gadgets, Future Tech & Innovative Inventions
- ⚠️ ABSOLUTELY DO NOT write fail, roast, or comedy commentary!
- This is a showcase of cool products, genius engineering, or custom mods.
- Explain WHAT the product or invention is, HOW it works, and WHY viewers are amazed by it (e.g. "This hydrochromic jacket reveals a hidden pattern the instant water touches it", "This car door projector illuminates an ultra-sharp anime crest whenever the door opens").
- Highlight the satisfying visuals, aesthetics, and clever functionality.`;
  } else if (fullContext.includes("fail") || fullContext.includes("wipeout") || fullContext.includes("gym")) {
    nicheGuidance = `
NICHE DETECTED: Fails & Viral Accidents
- Focus on the humorous build-up and the sudden, unexpected fail climax.
- Keep commentary witty, energetic, and funny.`;
  } else if (fullContext.includes("game") || fullContext.includes("streamer") || fullContext.includes("gta") || fullContext.includes("twitch")) {
    nicheGuidance = `
NICHE DETECTED: Streamers & Gaming Highlights
- Focus on the clutch gameplay, insane reflexes, or hilarious streamer reaction.`;
  } else if (fullContext.includes("comedy") || fullContext.includes("heckler") || fullContext.includes("stand-up")) {
    nicheGuidance = `
NICHE DETECTED: Stand-Up Comedy & Crowd Work
- Focus on the comedian's rapid-fire comeback, the destroyed heckler, and audience reaction.`;
  } else {
    nicheGuidance = `
NICHE: Viral Showcase
- Inspect the attached visual keyframes closely to determine what is ACTUALLY happening in each clip.
- If the video shows a product or tool: describe how it works with curiosity and hype.
- If the video shows a person making a mistake: comment on the funny reaction.
- NEVER hallucinate or guess details that conflict with the visual frames.`;
  }

  const promptText = `You are an expert video director and viral narrator analyzing clips for a top countdown compilation.
${nicheGuidance}

Here are the ${clips.length} clips in this compilation:
${clipDescriptions}

For EACH clip:
1. Identify the PEAK highlight moment and specify EXACT 'start_seconds' and 'end_seconds' to cut and trim.
   - The highlight cut MUST be between 7 and 13 seconds long.
   - Cut out boring intros, silence, or logos. Keep ONLY the climax.
   - 'start_seconds' must be >= 0, and 'end_seconds' must never exceed the clip's duration.
2. Critically evaluate and rank all clips from 1 to ${clips.length}:
   - Rank 1 MUST be the undisputed best, most jaw-dropping viral moment (#1 grand finale climax).
   - Rank ${clips.length} is the opening countdown hook.
   - Ensure every clip has a strictly UNIQUE rank from 1 to ${clips.length} (no duplicates!).
3. Provide a punchy 'overlay_text' (2 to 4 words, uppercase style, e.g. "COLOR-CHANGING JACKET", "SELF-BALANCING BIKE", "DEMON SLAYER LIGHT").
4. Write a captivating, natural 'commentary_body' (1-2 sentences):
   - ⚠️ CRITICAL RULE: NEVER mention any rank numbers, countdown words, or phrases like "At number 4", "Coming in at number 2", "Kicking us off at number 5", or "Top spot" in 'commentary_body'!
   - ONLY describe what is happening in the video or what makes this item/moment mindblowing.
   - The rank countdown intro will be added programmatically by our pipeline to guarantee 100% sync.

Return ONLY a valid JSON array of ${clips.length} objects in this exact format:
[
  {
    "clip_index": 1,
    "start_seconds": 2.5,
    "end_seconds": 12.0,
    "rank": 3,
    "overlay_text": "SELF-BALANCING BIKE",
    "commentary_body": "This miniature electric bike uses active gyroscopic stabilization to balance entirely on its own, even at a complete standstill."
  }
]`;

  // Build multimodal parts with prompt text and attached keyframes
  const parts: any[] = [{ text: promptText }];

  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const frames = clipFrames[i] || [];
    if (frames.length > 0) {
      parts.push({
        text: `\n[Visual Keyframes for Clip ${i + 1}: "${c.title}" (Total Duration: ${c.durationSeconds}s)]:`
      });
      for (const f of frames) {
        parts.push({
          text: `Sample frame at timestamp ${f.timestamp}s:`
        });
        parts.push({
          inlineData: {
            mimeType: "image/jpeg",
            data: f.base64
          }
        });
      }
    }
  }

  for (const apiKey of apiKeys) {
    try {
      console.log(`🤖 [curator] Calling Gemini 2.5 Flash multimodal with key ending in ...${apiKey.slice(-4)}`);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: "application/json",
            },
          }),
        }
      );

      if (!res.ok) {
        console.warn(`⚠️ [curator] Gemini key ...${apiKey.slice(-4)} failed with status ${res.status}`);
        continue;
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) continue;

      const parsed = JSON.parse(rawText);
      if (Array.isArray(parsed) && parsed.length === clips.length) {
        console.log(`✅ [curator] Successfully analyzed ${clips.length} clips with Gemini 2.5 Flash!`);
        return parsed.map((item: any, i: number) => {
          const clipIdx = Number(item.clip_index ?? item.clipIndex ?? (i + 1)) - 1;
          const targetClip = clips[clipIdx] || clips[i];
          const rawStart = Number(item.start_seconds ?? item.startSeconds ?? 0);
          const rawEnd = Number(item.end_seconds ?? item.endSeconds ?? Math.min(15, targetClip?.durationSeconds || 15));
          const maxDur = targetClip?.durationSeconds || 15;
          const start = Math.max(0, Math.min(rawStart, Math.max(0, maxDur - 6)));
          const end = Math.min(maxDur, Math.max(start + 5, rawEnd));

          const rawCommentary = String(item.commentary_body || item.commentary || item.narration_script || item.narrationScript || targetClip?.title || "Check out this incredible moment.");

          return {
            clipIndex: Number(item.clip_index ?? item.clipIndex ?? (i + 1)),
            startSeconds: Math.round(start * 10) / 10,
            endSeconds: Math.round(end * 10) / 10,
            rank: Number(item.rank ?? (clips.length - i)),
            overlayText: String(item.overlay_text || item.overlayText || targetClip?.title?.slice(0, 30) || "VIRAL MOMENT"),
            commentaryBody: rawCommentary,
          };
        });
      }
    } catch (err) {
      console.error(`❌ [curator] Error calling Gemini:`, err);
    }
  }

  // Fallback
  return clips.map((c, i) => ({
    clipIndex: i + 1,
    startSeconds: 0,
    endSeconds: Math.min(15, c.durationSeconds),
    rank: clips.length - i,
    overlayText: c.title.slice(0, 30),
    commentaryBody: c.title.slice(0, 60),
  }));
}
