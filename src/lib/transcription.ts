import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createClient } from '@deepgram/sdk';
import {
  findStoredDownloadFile,
  getWritableDownloadDir,
  writeDataUrlToTempFile,
} from '@/lib/mediaStorage';

const execFileAsync = promisify(execFile);

const AUDIO_DIR = path.join(process.cwd(), 'public', 'audio');

export interface WordTiming {
  word: string;
  start: number;
  end: number;
}

export interface CaptionSegment {
  start: number;
  end: number;
  text: string;
  words: WordTiming[];
}

export function getFfmpegPath(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ff = require('ffmpeg-static');
    if (ff && fs.existsSync(ff)) return ff;
  } catch {
    // ignore
  }
  return path.join(
    process.cwd(),
    'node_modules',
    'ffmpeg-static',
    process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  );
}

export function resolveLocalMediaPath(urlOrPath: string): string | null {
  if (!urlOrPath) return null;
  if (path.isAbsolute(urlOrPath) && fs.existsSync(urlOrPath)) return urlOrPath;

  const clean = urlOrPath.replace(/\\/g, '/');
  let filename = '';
  if (clean.includes('/api/file?f=')) {
    filename = clean.split('/api/file?f=')[1].split('&')[0];
  } else if (clean.includes('/downloads/')) {
    filename = clean.split('/downloads/')[1].split('?')[0];
  } else if (clean.includes('/audio/')) {
    const audioName = clean.split('/audio/')[1].split('?')[0];
    const p = path.join(AUDIO_DIR, path.basename(audioName));
    if (fs.existsSync(p)) return p;
  }

  if (filename) {
    const p = findStoredDownloadFile(filename);
    if (p) return p;
  }
  return null;
}

export function getGeminiKeys(): string[] {
  const raw = process.env.GOOGLE_GENERATIVE_AI_API_KEYS || process.env.GOOGLE_GENERATIVE_AI_API_KEY || '';
  return raw
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
}

/**
 * Extracts a compact 16kHz mono MP3 buffer from any video/audio file (disk path or base64).
 */
export async function extractCompactAudioMp3(options: {
  mediaUrl?: string;
  mediaData?: string;
  mimeType?: string;
}): Promise<Buffer> {
  const ffmpeg = getFfmpegPath();
  const downloadDir = getWritableDownloadDir();

  const tempInputs: string[] = [];
  let inputPath: string | null = null;

  try {
    if (options.mediaUrl) {
      if (options.mediaUrl.startsWith('data:')) {
        inputPath = writeDataUrlToTempFile(options.mediaUrl, 'tmp_tr_data');
        if (inputPath) tempInputs.push(inputPath);
      } else {
        inputPath = resolveLocalMediaPath(options.mediaUrl);
        if (!inputPath && (options.mediaUrl.startsWith('http://') || options.mediaUrl.startsWith('https://'))) {
          const res = await fetch(options.mediaUrl);
          if (!res.ok) throw new Error(`Failed to fetch media URL (${res.status})`);
          const buf = Buffer.from(await res.arrayBuffer());
          const tmpIn = path.join(downloadDir, `tmp_tr_in_${Date.now()}.bin`);
          fs.writeFileSync(tmpIn, buf);
          tempInputs.push(tmpIn);
          inputPath = tmpIn;
        }
      }
    }

    if (!inputPath && options.mediaData) {
      const ext = options.mimeType?.includes('mpeg')
        ? 'mp3'
        : options.mimeType?.includes('wav')
          ? 'wav'
          : options.mimeType?.includes('mp4')
            ? 'mp4'
            : 'bin';
      const tmpIn = path.join(downloadDir, `tmp_tr_in_${Date.now()}.${ext}`);
      fs.writeFileSync(tmpIn, Buffer.from(options.mediaData, 'base64'));
      tempInputs.push(tmpIn);
      inputPath = tmpIn;
    }

    if (!inputPath || !fs.existsSync(inputPath)) {
      throw new Error('Could not locate media file for transcription.');
    }

    const tmpOut = path.join(downloadDir, `tmp_tr_out_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp3`);
    tempInputs.push(tmpOut);

    await execFileAsync(ffmpeg, [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '48k',
      tmpOut,
    ]);

    return fs.readFileSync(tmpOut);
  } finally {
    for (const p of tempInputs) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
  }
}

export function buildWordsForSegment(text: string, start: number, end: number): WordTiming[] {
  const tokens = (text || '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const dur = Math.max(0.15, end - start);
  const totalChars = tokens.reduce((acc, w) => acc + Math.max(1, w.length), 0);
  let cur = start;
  return tokens.map((w, idx) => {
    const share = Math.max(1, w.length) / totalChars;
    const ws = cur;
    const we = idx === tokens.length - 1 ? end : cur + dur * share;
    cur = we;
    return {
      word: w,
      start: Number(ws.toFixed(3)),
      end: Number(we.toFixed(3)),
    };
  });
}

export function groupWordsIntoCaptions(
  words: WordTiming[],
  maxWords: number = 6,
  maxChars: number = 38,
  gapThreshold: number = 0.45
): CaptionSegment[] {
  if (!words || words.length === 0) return [];
  const chunks: WordTiming[][] = [];
  let cur: WordTiming[] = [];

  for (const w of words) {
    const cleanWord = (w.word || '').trim();
    if (!cleanWord) continue;
    const normalized: WordTiming = {
      word: cleanWord,
      start: Number(w.start),
      end: Math.max(Number(w.start) + 0.05, Number(w.end)),
    };

    if (cur.length > 0) {
      const prev = cur[cur.length - 1];
      const nextCharLen = cur.reduce((s, item) => s + item.word.length + 1, 0) + normalized.word.length;
      const endsWithPunct = /[.?!।,]$/.test(prev.word);
      const gap = normalized.start - prev.end;
      if (gap > gapThreshold || cur.length >= maxWords || nextCharLen > maxChars || endsWithPunct) {
        chunks.push(cur);
        cur = [];
      }
    }
    cur.push(normalized);
  }
  if (cur.length > 0) chunks.push(cur);

  return chunks.map((grp) => ({
    start: Number(grp[0].start.toFixed(2)),
    end: Number(grp[grp.length - 1].end.toFixed(2)),
    text: grp.map((x) => x.word).join(' '),
    words: grp,
  }));
}

export async function transcribeWithGroqWhisper(
  mp3Buffer: Buffer,
  language: string = 'auto'
): Promise<CaptionSegment[]> {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) throw new Error('GROQ_API_KEY is not configured.');

  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(mp3Buffer)], { type: 'audio/mpeg' }), 'audio.mp3');
  form.append('model', 'whisper-large-v3-turbo');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('timestamp_granularities[]', 'segment');
  if (language && language !== 'auto') {
    form.append('language', language);
  }

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${groqKey}`,
    },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Groq Whisper error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const rawWords: WordTiming[] = Array.isArray(data.words)
    ? data.words.map((w: { word?: string; start?: number; end?: number }) => ({
        word: (w.word || '').trim(),
        start: Number(w.start || 0),
        end: Number(w.end || 0),
      }))
    : [];

  if (rawWords.length > 0) {
    return groupWordsIntoCaptions(rawWords);
  }

  if (Array.isArray(data.segments) && data.segments.length > 0) {
    return data.segments.map((seg: { start?: number; end?: number; text?: string }) => {
      const start = Number(seg.start || 0);
      const end = Math.max(start + 0.2, Number(seg.end || start + 1));
      const text = (seg.text || '').trim();
      return {
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
        text,
        words: buildWordsForSegment(text, start, end),
      };
    });
  }

  return [];
}

export async function transcribeWithDeepgramWords(
  mp3Buffer: Buffer,
  language: string = 'auto'
): Promise<CaptionSegment[]> {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) throw new Error('DEEPGRAM_API_KEY is not configured.');

  const deepgram = createClient(apiKey);
  const dgLang = language === 'auto' ? 'multi' : language;

  const { result, error } = await deepgram.listen.prerecorded.transcribeFile(mp3Buffer, {
    model: 'nova-3',
    language: dgLang,
    smart_format: true,
    punctuate: true,
    utterances: false,
    paragraphs: false,
    diarize: false,
  });

  if (error) throw error;

  const rawWords = result?.results?.channels?.[0]?.alternatives?.[0]?.words || [];
  if (rawWords.length === 0) return [];

  const mapped: WordTiming[] = rawWords.map((w: { punctuated_word?: string; word: string; start: number; end: number }) => ({
    word: (w.punctuated_word || w.word || '').trim(),
    start: Number(w.start || 0),
    end: Number(w.end || 0),
  }));

  return groupWordsIntoCaptions(mapped);
}

export async function callGeminiJson(parts: Array<{ text?: string; inline_data?: { mime_type: string; data: string } }>): Promise<string> {
  const keys = getGeminiKeys();
  if (keys.length === 0) throw new Error('GOOGLE_GENERATIVE_AI_API_KEYS is not configured.');

  let lastError: Error | null = null;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json',
            },
          }),
        }
      );

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Gemini API ${res.status}: ${errBody.slice(0, 200)}`);
      }

      const json = await res.json();
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error('Gemini returned empty content');
      return text;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastError || new Error('All Gemini API keys failed.');
}

export async function refineCaptionsWithAI(
  segments: CaptionSegment[],
  options: {
    instruction?: string;
    frames?: string[];
    romanize?: boolean;
    language?: string;
  }
): Promise<CaptionSegment[]> {
  if (segments.length === 0) return [];

  const romanNote = options.romanize !== false
    ? 'If speech is Hindi/Urdu/Hinglish or contains Devanagari/Arabic script, convert it into clean, natural Romanized Hinglish (e.g., "Assalamu alaikum bhaiyon,", "namaz se badhkar kya ho sakta hai?", "MashaAllah", "Fajr", "InshaAllah", "muqaddar").'
    : 'Preserve the original language script accurately.';

  const prompt = `You are a precision caption editor for short-form reels.
Given these timestamped caption segments and optional video context/instructions, fix any misheard Islamic/Urdu/Hindi/English words, clean punctuation & capitalization, and keep each segment concise (natural 1-2 line subtitle phrasing).
${romanNote}
${options.instruction ? `User context & instructions: ${options.instruction}` : ''}

Input segments JSON:
${JSON.stringify(segments.map((s, idx) => ({ i: idx, start: s.start, end: s.end, text: s.text })))}

Return strict JSON:
{
  "segments": [
    { "i": 0, "text": "cleaned caption text" }
  ]
}
IMPORTANT: Return the exact same number of items with matching "i" indices.`;

  const parts: Array<{ text?: string; inline_data?: { mime_type: string; data: string } }> = [{ text: prompt }];
  if (Array.isArray(options.frames)) {
    for (const f of options.frames.slice(0, 6)) {
      const b64 = f.includes(',') ? f.split(',')[1] : f;
      if (b64) {
        parts.push({ inline_data: { mime_type: 'image/jpeg', data: b64 } });
      }
    }
  }

  let parsedText = '';
  try {
    parsedText = await callGeminiJson(parts);
  } catch {
    // Fallback to Groq Llama 3.3 if Gemini keys are unavailable
    const groqKey = process.env.GROQ_API_KEY;
    if (!groqKey) return segments;
    const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${groqKey}`,
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
      }),
    });
    if (!groqRes.ok) return segments;
    const groqData = await groqRes.json();
    parsedText = groqData?.choices?.[0]?.message?.content || '';
  }

  try {
    const parsed = JSON.parse(parsedText);
    if (!Array.isArray(parsed.segments)) return segments;

    const mapByIdx = new Map<number, string>();
    for (const item of parsed.segments) {
      if (typeof item?.i === 'number' && typeof item?.text === 'string' && item.text.trim()) {
        mapByIdx.set(item.i, item.text.trim());
      }
    }

    return segments.map((seg, idx) => {
      const newText = mapByIdx.get(idx);
      if (!newText || newText === seg.text) return seg;

      const oldTokens = seg.words || [];
      const newTokens = newText.split(/\s+/).filter(Boolean);
      // If word count matches, keep exact original word timestamps while updating spelling!
      if (oldTokens.length === newTokens.length && oldTokens.length > 0) {
        return {
          ...seg,
          text: newText,
          words: oldTokens.map((wt, wi) => ({ ...wt, word: newTokens[wi] })),
        };
      }
      return {
        ...seg,
        text: newText,
        words: buildWordsForSegment(newText, seg.start, seg.end),
      };
    });
  } catch {
    return segments;
  }
}

export async function transcribeWithGeminiMultimodal(
  mp3Buffer: Buffer,
  options: {
    frames?: string[];
    instruction?: string;
    romanize?: boolean;
    duration?: number;
  }
): Promise<CaptionSegment[]> {
  const romanRule = options.romanize !== false
    ? 'Write Hindi/Urdu speech in clean, readable Romanized Hinglish (e.g., "Assalamu alaikum bhaiyon,", "namaz se badhkar kya ho sakta hai?").'
    : 'Transcribe in the spoken language script accurately.';

  const prompt = `Listen carefully to the full audio track and view the video frames.
Extract an accurate, word-aligned caption transcript broken into natural short subtitle phrases (3-6 words per segment, <= 38 chars).
${romanRule}
${options.duration ? `Total media duration is ~${options.duration.toFixed(2)} seconds.` : ''}
${options.instruction ? `User context & instructions: ${options.instruction}` : ''}

Return strict JSON:
{
  "captions": [
    {
      "start": 0.35,
      "end": 2.50,
      "text": "Assalamu alaikum bhaiyon,",
      "words": [
        { "word": "Assalamu", "start": 0.35, "end": 1.03 },
        { "word": "alaikum", "start": 1.03, "end": 1.59 },
        { "word": "bhaiyon,", "start": 1.59, "end": 2.50 }
      ]
    }
  ]
}`;

  const parts: Array<{ text?: string; inline_data?: { mime_type: string; data: string } }> = [
    { text: prompt },
    { inline_data: { mime_type: 'audio/mp3', data: mp3Buffer.toString('base64') } },
  ];

  if (Array.isArray(options.frames)) {
    for (const f of options.frames.slice(0, 8)) {
      const b64 = f.includes(',') ? f.split(',')[1] : f;
      if (b64) {
        parts.push({ inline_data: { mime_type: 'image/jpeg', data: b64 } });
      }
    }
  }

  const rawJson = await callGeminiJson(parts);
  const parsed = JSON.parse(rawJson);
  if (!Array.isArray(parsed.captions)) return [];

  return parsed.captions
    .filter((c: { text?: string; start?: number; end?: number }) => c?.text && Number(c.end) > Number(c.start))
    .map((c: { start: number; end: number; text: string; words?: WordTiming[] }) => {
      const start = Number(Number(c.start).toFixed(2));
      const end = Number(Number(c.end).toFixed(2));
      const text = String(c.text).trim();
      const words = Array.isArray(c.words) && c.words.length > 0
        ? c.words.map((w) => ({
            word: String(w.word || '').trim(),
            start: Number(w.start || start),
            end: Number(w.end || end),
          }))
        : buildWordsForSegment(text, start, end);
      return { start, end, text, words };
    });
}
