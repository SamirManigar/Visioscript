import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  findStoredDownloadFile,
  getWritableDownloadDir,
  isVercelOrServerless,
  uploadToVercelBlobIfConfigured,
  writeDataUrlToTempFile,
} from '@/lib/mediaStorage';

const execFileAsync = promisify(execFile);

export const maxDuration = 300;

const AUDIO_DIR = path.join(process.cwd(), 'public', 'audio');
const FONTS_DIR = path.join(process.cwd(), 'public', 'fonts');

function getFfmpegBinary(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ffmpegStatic = require('ffmpeg-static');
    if (ffmpegStatic && fs.existsSync(ffmpegStatic)) {
      return ffmpegStatic;
    }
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

function escapeFfmpegFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:');
}

async function resolveLocalMediaFile(
  urlOrPath: string,
  cache?: Map<string, Promise<string | null>>,
  tempFilesToClean?: string[]
): Promise<string | null> {
  if (!urlOrPath) return null;

  if (cache && cache.has(urlOrPath)) {
    return cache.get(urlOrPath)!;
  }

  const work = (async (): Promise<string | null> => {
    if (urlOrPath.startsWith('data:')) {
      const p = writeDataUrlToTempFile(urlOrPath, 'export_data');
      if (p && tempFilesToClean) tempFilesToClean.push(p);
      return p;
    }

    if (path.isAbsolute(urlOrPath) && fs.existsSync(urlOrPath)) {
      return urlOrPath;
    }

    const cleanUrl = urlOrPath.replace(/\\/g, '/');
    let filename = '';
    if (cleanUrl.includes('/api/file?f=')) {
      filename = decodeURIComponent(cleanUrl.split('/api/file?f=')[1].split('&')[0]);
    } else if (cleanUrl.includes('/downloads/')) {
      filename = decodeURIComponent(cleanUrl.split('/downloads/')[1].split('?')[0]);
    } else if (cleanUrl.includes('/audio/')) {
      const audioName = decodeURIComponent(cleanUrl.split('/audio/')[1].split('?')[0]);
      const candidate = path.join(AUDIO_DIR, audioName);
      if (fs.existsSync(candidate)) return candidate;
    }

    if (filename) {
      const candidate = findStoredDownloadFile(filename);
      if (candidate) {
        return candidate;
      }
    }

    if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) {
      try {
        const noQuery = cleanUrl.split('?')[0].toLowerCase();
        const ext = noQuery.endsWith('.mp3')
          ? 'mp3'
          : noQuery.endsWith('.wav')
            ? 'wav'
            : noQuery.endsWith('.m4a')
              ? 'm4a'
              : noQuery.endsWith('.webm')
                ? 'webm'
                : 'mp4';
        const tempName = `temp_dl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;
        const tempPath = path.join(getWritableDownloadDir(), tempName);
        const res = await fetch(cleanUrl);
        if (!res.ok) return null;
        const buffer = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(tempPath, buffer);
        if (tempFilesToClean) tempFilesToClean.push(tempPath);
        return tempPath;
      } catch (err) {
        console.error('[Export] Failed to download remote asset:', urlOrPath, err);
        return null;
      }
    }

    return null;
  })();

  if (cache) cache.set(urlOrPath, work);
  return work;
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

function buildAudioMixFilterParts(opts: {
  voiceInputIdx: number;
  bgmInputIdx: number;
  hasBaseAudio: boolean;
  baseAudioIdx?: number;
  totalDuration: number;
  bgmVolume: number;
  audioTrimStart?: number;
  audioTrimEnd?: number | null;
  bgmTrimStart?: number;
  bgmTrimEnd?: number | null;
  bgmHasCustomTrim?: boolean;
}): { filterParts: string[]; mapAudio: string } {
  const {
    voiceInputIdx,
    bgmInputIdx,
    hasBaseAudio,
    baseAudioIdx = 0,
    totalDuration,
    bgmVolume,
    audioTrimStart = 0,
    audioTrimEnd = null,
    bgmTrimStart = 0,
    bgmTrimEnd = null,
    bgmHasCustomTrim = false,
  } = opts;
  const filterParts: string[] = [];
  let mapAudio = '';
  const bgmGain = Math.max(0.05, Math.min(0.85, Number(bgmVolume || 0.22) * 1.45));
  const durPad = totalDuration > 0 ? `,apad=whole_dur=${totalDuration.toFixed(2)}` : '';
  const durTrim = totalDuration > 0 ? `,atrim=0:${totalDuration.toFixed(2)}` : '';
  const fadeOutStart = Math.max(0.5, totalDuration - 1.6);
  const bgmFade =
    totalDuration > 2
      ? `,afade=t=in:st=0:d=0.6,afade=t=out:st=${fadeOutStart.toFixed(2)}:d=1.6`
      : '';

  const voTrimPrefix = (() => {
    const s = Math.max(0, Number(audioTrimStart || 0));
    const e = audioTrimEnd !== null && audioTrimEnd !== undefined && audioTrimEnd > s + 0.1 ? Number(audioTrimEnd) : null;
    if (s > 0.01 && e !== null) return `atrim=start=${s.toFixed(3)}:end=${e.toFixed(3)},asetpts=PTS-STARTPTS,`;
    if (s > 0.01) return `atrim=start=${s.toFixed(3)},asetpts=PTS-STARTPTS,`;
    if (e !== null) return `atrim=end=${e.toFixed(3)},asetpts=PTS-STARTPTS,`;
    return '';
  })();

  const bgmTrimLoopPrefix = (() => {
    if (!bgmHasCustomTrim) return '';
    const s = Math.max(0, Number(bgmTrimStart || 0));
    const e = bgmTrimEnd !== null && bgmTrimEnd !== undefined && bgmTrimEnd > s + 0.1 ? Number(bgmTrimEnd) : null;
    if (e !== null) {
      const sliceSamples = Math.max(4800, Math.round((e - s) * 48000));
      return `atrim=start=${s.toFixed(3)}:end=${e.toFixed(3)},asetpts=PTS-STARTPTS,aloop=loop=-1:size=${sliceSamples}:start=0,`;
    }
    return `atrim=start=${s.toFixed(3)},asetpts=PTS-STARTPTS,aloop=loop=-1:size=2880000:start=0,`;
  })();

  if (voiceInputIdx >= 0 && bgmInputIdx >= 0) {
    filterParts.push(
      `[${voiceInputIdx}:a]${voTrimPrefix}aresample=48000,aformat=channel_layouts=stereo,highpass=f=85,acompressor=threshold=-18dB:ratio=3:attack=10:release=120:makeup=2,loudnorm=I=-15:TP=-1.5:LRA=7${durPad},asplit[vo_mix][vo_sc]`
    );
    filterParts.push(
      `[${bgmInputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,${bgmTrimLoopPrefix}highpass=f=45${durTrim},loudnorm=I=-18:TP=-2.0:LRA=9,volume=${bgmGain.toFixed(3)}${bgmFade}[bgm_pre]`
    );
    filterParts.push(
      `[bgm_pre][vo_sc]sidechaincompress=threshold=0.03:ratio=4:attack=60:release=420[bgm_duck]`
    );
    filterParts.push(
      `[vo_mix][bgm_duck]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95:level=false[a]`
    );
    mapAudio = '[a]';
  } else if (voiceInputIdx >= 0) {
    filterParts.push(
      `[${voiceInputIdx}:a]${voTrimPrefix}aresample=48000,aformat=channel_layouts=stereo,highpass=f=85,acompressor=threshold=-18dB:ratio=3:attack=10:release=120:makeup=2,loudnorm=I=-15:TP=-1.5:LRA=7${durPad},alimiter=limit=0.95:level=false[a]`
    );
    mapAudio = '[a]';
  } else if (bgmInputIdx >= 0) {
    if (hasBaseAudio) {
      filterParts.push(
        `[${bgmInputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,${bgmTrimLoopPrefix}highpass=f=45${durTrim},loudnorm=I=-18:TP=-2.0:LRA=9,volume=${bgmGain.toFixed(3)}[bgm]`
      );
      filterParts.push(`[${baseAudioIdx}:a][bgm]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95:level=false[a]`);
      mapAudio = '[a]';
    } else {
      filterParts.push(
        `[${bgmInputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,${bgmTrimLoopPrefix}highpass=f=45${durTrim},loudnorm=I=-16:TP=-1.5:LRA=9,volume=${Math.max(0.25, bgmGain).toFixed(3)}[a]`
      );
      mapAudio = '[a]';
    }
  } else if (hasBaseAudio) {
    mapAudio = `${baseAudioIdx}:a`;
  }

  return { filterParts, mapAudio };
}

function formatAssTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAss(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/{/g, '(')
    .replace(/}/g, ')')
    .trim();
}

function hexToAssColor(hex?: string, alphaHex: string = '00'): string {
  if (!hex) return `&H${alphaHex}FFFFFF&`;
  let clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    clean = clean
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (clean.length >= 6) {
    const r = clean.substring(0, 2);
    const g = clean.substring(2, 4);
    const b = clean.substring(4, 6);
    return `&H${alphaHex}${b}${g}${r}&`.toUpperCase();
  }
  return `&H${alphaHex}FFFFFF&`;
}

function resolveAssFontName(familyRaw?: string): string {
  const f = (familyRaw || 'Inter').split(',')[0].replace(/['"]/g, '').trim().toLowerCase();
  if (f === 'inter') return 'CVE inter-800';
  if (f === 'inter tight') return 'CVE inter-tight-800';
  if (f === 'fraunces') return 'CVE fraunces-600';
  if (f === 'dm sans') return 'CVE dm-sans-700';
  return (familyRaw || 'Arial').split(',')[0].replace(/['"]/g, '').trim() || 'Arial';
}

function assRoundedRectPath(w: number, h: number, r: number): string {
  const rr = Math.round(Math.min(r, w / 2, h / 2));
  const k = Math.round(rr * 0.5523);
  return [
    `m ${rr} 0`,
    `l ${w - rr} 0`,
    `b ${w - rr + k} 0 ${w} ${rr - k} ${w} ${rr}`,
    `l ${w} ${h - rr}`,
    `b ${w} ${h - rr + k} ${w - rr + k} ${h} ${w - rr} ${h}`,
    `l ${rr} ${h}`,
    `b ${rr - k} ${h} 0 ${h - rr + k} 0 ${h - rr}`,
    `l 0 ${rr}`,
    `b 0 ${rr - k} ${rr - k} 0 ${rr} 0`,
  ].join(' ');
}

async function hasAudioStream(filePath: string): Promise<boolean> {
  const ffmpeg = getFfmpegBinary();
  return new Promise((resolve) => {
    execFile(ffmpeg, ['-i', filePath], (_err, _stdout, stderr) => {
      resolve((stderr || '').includes('Audio:'));
    });
  });
}

interface ExportWord {
  word: string;
  start: number;
  end: number;
}

interface ExportCaption {
  start: number;
  end: number;
  text: string;
  words?: ExportWord[];
  style?: { color?: string };
}

function buildCaptionAssEvents(
  captions: ExportCaption[],
  defaultCaptionStyle: Record<string, unknown> | undefined,
  reelTemplate: Record<string, unknown> | undefined
): string[] {
  const events: string[] = [];
  if (!Array.isArray(captions) || captions.length === 0) return events;

  const isEditorial = !!reelTemplate?.enabled;
  const outroEnabled = !!reelTemplate?.outroEnabled;
  const outroStart = Number(reelTemplate?.outroStart ?? 99999);

  const primaryHex = String(defaultCaptionStyle?.color || '#FFFFFF');
  const highlightHex = String(defaultCaptionStyle?.highlightColor || '#F5C443');
  const preset = String(defaultCaptionStyle?.preset || 'editorial-gold');
  const useWordHighlight = preset !== 'minimal-white';

  const primaryAss = hexToAssColor(primaryHex);
  const highlightAss = hexToAssColor(highlightHex);

  for (const cap of captions) {
    const start = Number(cap.start);
    const end = Number(cap.end);
    if (!cap.text || !(end > start)) continue;
    if (isEditorial && outroEnabled && start >= outroStart - 0.1) continue;

    const clampedEnd = isEditorial && outroEnabled ? Math.min(end, outroStart - 0.05) : end;
    if (clampedEnd <= start) continue;

    if (!useWordHighlight) {
      const capText = escapeAss(cap.text);
      const customColor = cap.style?.color ? `{\\c${hexToAssColor(cap.style.color)}}` : '';
      events.push(
        `Dialogue: 2,${formatAssTime(start)},${formatAssTime(clampedEnd)},CaptionStyle,,0,0,0,,{\\fad(60,0)}${customColor}${capText}`
      );
      continue;
    }

    const words: ExportWord[] =
      Array.isArray(cap.words) && cap.words.length > 0
        ? cap.words
        : (() => {
            const tokens = cap.text.trim().split(/\s+/).filter(Boolean);
            const dur = Math.max(0.15, clampedEnd - start);
            return tokens.map((w, idx) => ({
              word: w,
              start: start + (dur * idx) / tokens.length,
              end: start + (dur * (idx + 1)) / tokens.length,
            }));
          })();

    if (words.length === 0) continue;

    // Split visually at midpoint if >= 4 words for clean 2-line editorial balance
    const splitAt = words.length >= 4 ? Math.ceil(words.length / 2) : words.length;

    for (let wi = 0; wi < words.length; wi++) {
      const wStart = wi === 0 ? start : Math.max(start, words[wi].start);
      const wEnd = wi + 1 < words.length ? Math.min(clampedEnd, words[wi + 1].start) : clampedEnd;
      if (wEnd <= wStart) continue;

      const renderedTokens = words.map((item, j) => {
        const cleanW = escapeAss(item.word);
        const token = j === wi ? `{\\c${highlightAss}}${cleanW}{\\c${primaryAss}}` : cleanW;
        return j === splitAt ? `\\N${token}` : token;
      });

      const fade = wi === 0 ? '{\\fad(60,0)}' : '';
      events.push(
        `Dialogue: 2,${formatAssTime(wStart)},${formatAssTime(wEnd)},CaptionStyle,,0,0,0,,${fade}${renderedTokens.join(' ')}`
      );
    }
  }

  return events;
}

function buildEditorialOverlayAssEvents(
  reelTemplate: Record<string, unknown>,
  targetW: number,
  targetH: number,
  totalDuration: number
): string[] {
  const events: string[] = [];
  const scaleX = targetW / 1080;
  const scaleY = targetH / 1920;

  const dayLabel = escapeAss(String(reelTemplate.dayLabel || 'DAY 14'));
  const hookTitle = escapeAss(String(reelTemplate.hookTitle || 'RIJAL UL FAJR'));
  const locationLabel = escapeAss(String(reelTemplate.locationLabel || 'HOUSING BOARD, MAPUSA GOA'));
  const badgeSwitchTime = Math.min(Number(reelTemplate.badgeSwitchTime ?? 8.2), Math.max(2, totalDuration - 1));
  const outroEnabled = !!reelTemplate.outroEnabled;
  const outroStart = Number(reelTemplate.outroStart ?? totalDuration - 5);
  const outroEnd = totalDuration;

  const hookFontPx = Math.max(20, Math.min(56, Number(reelTemplate.hookFontSize ?? 36)));
  const locFontPx = Math.max(16, Math.min(48, Number(reelTemplate.locationFontSize ?? 30)));

  const topLines = Array.isArray(reelTemplate.outroTopLines)
    ? reelTemplate.outroTopLines.map((s) => escapeAss(String(s)))
    : ['Neend toh sab ki', 'poori ho jaati hai...'];
  const punchLines = Array.isArray(reelTemplate.outroPunchLines)
    ? reelTemplate.outroPunchLines.map((s) => escapeAss(String(s)))
    : ['Lekin muqaddar unhi ka jagta hai', 'jo Fajr mein uth jaate hain.'];
  const footer = escapeAss(String(reelTemplate.outroFooter || 'INSHAALLAH KAL FAJR MEIN MULAQAT HOGI'));

  // 1. Opening Hook Badge (0 -> badgeSwitchTime)
  const hookText = `${dayLabel}  |  ${hookTitle}`;
  const bigW = Math.round(Math.min(targetW - 72, Math.max(500, hookText.length * (hookFontPx * 0.68) * scaleX + 120)));
  const bigH = Math.round((hookFontPx + 40) * scaleY);
  const bigX = Math.round((targetW - bigW) / 2);
  const bigY = Math.round(190 * scaleY);
  const bigRect = assRoundedRectPath(bigW, bigH, Math.round(20 * scaleY));

  events.push(
    `Dialogue: 3,${formatAssTime(0)},${formatAssTime(badgeSwitchTime)},OverlayShape,,0,0,0,,{\\an7\\pos(${bigX},${bigY})\\fad(180,250)\\p1\\1c&H18100C&\\1a&H38&\\3c&H3EB6EA&\\3a&H28&\\bord2\\shad0}${bigRect}{\\p0}`
  );
  events.push(
    `Dialogue: 4,${formatAssTime(0)},${formatAssTime(badgeSwitchTime)},OverlayHookText,,0,0,0,,{\\an5\\pos(${Math.round(targetW / 2)},${bigY + Math.round(bigH / 2)})\\fad(220,250)}${hookText}`
  );

  // 2. Location Pill Badge (badgeSwitchTime -> outroStart or end)
  const locEnd = outroEnabled ? outroStart : totalDuration;
  if (locEnd > badgeSwitchTime) {
    const locText = `${dayLabel}  •  ${locationLabel}`;
    const locW = Math.round(Math.min(targetW - 60, Math.max(480, locText.length * (locFontPx * 0.64) * scaleX + 110)));
    const locH = Math.round((locFontPx + 32) * scaleY);
    const locX = Math.round((targetW - locW) / 2);
    const locY = Math.round(135 * scaleY);
    const locRect = assRoundedRectPath(locW, locH, Math.round(locH / 2));

    events.push(
      `Dialogue: 3,${formatAssTime(badgeSwitchTime)},${formatAssTime(locEnd)},OverlayShape,,0,0,0,,{\\an7\\pos(${locX},${locY})\\fad(250,250)\\p1\\1c&H18100C&\\1a&H48&\\3c&H3EB6EA&\\3a&H55&\\bord2\\shad0}${locRect}{\\p0}`
    );
    events.push(
      `Dialogue: 4,${formatAssTime(badgeSwitchTime)},${formatAssTime(locEnd)},OverlayLocText,,0,0,0,,{\\an5\\pos(${Math.round(targetW / 2)},${locY + Math.round(locH / 2)})\\fad(250,250)}${locText}`
    );
  }

  // 3. Outro Dark Scrim + Rounded Quote Card + Fraunces Serif Punchline
  if (outroEnabled && outroEnd > outroStart) {
    const scrimRect = `m 0 0 l ${targetW} 0 l ${targetW} ${targetH} l 0 ${targetH}`;
    events.push(
      `Dialogue: 5,${formatAssTime(outroStart)},${formatAssTime(outroEnd)},OverlayShape,,0,0,0,,{\\an7\\pos(0,0)\\fad(450,0)\\p1\\1c&H120A06&\\1a&H50&\\bord0\\shad0}${scrimRect}{\\p0}`
    );

    const cx0 = Math.round(74 * scaleX);
    const cy0 = Math.round(585 * scaleY);
    const cw = Math.round(932 * scaleX);
    const ch = Math.round(750 * scaleY);
    const cardRect = assRoundedRectPath(cw, ch, Math.round(34 * scaleY));

    events.push(
      `Dialogue: 6,${formatAssTime(outroStart)},${formatAssTime(outroEnd)},OverlayShape,,0,0,0,,{\\an7\\pos(${cx0},${cy0})\\fad(480,0)\\p1\\1c&H24150E&\\1a&H10&\\3c&H39A0D4&\\3a&H18&\\bord2\\shad0}${cardRect}{\\p0}`
    );

    // Gold divider bar
    const divW = Math.round(320 * scaleX);
    const divH = Math.round(5 * scaleY);
    const divX = Math.round((targetW - divW) / 2);
    const divY = cy0 + Math.round(122 * scaleY);
    const divRect = assRoundedRectPath(divW, divH, 3);
    events.push(
      `Dialogue: 7,${formatAssTime(outroStart)},${formatAssTime(outroEnd)},OverlayShape,,0,0,0,,{\\an7\\pos(${divX},${divY})\\fad(480,0)\\p1\\1c&H3AB5E5&\\1a&H00&\\bord0\\shad0}${divRect}{\\p0}`
    );

    const midX = Math.round(targetW / 2);
    const locHeader = `${dayLabel}  •  ${locationLabel}`;
    events.push(
      `Dialogue: 8,${formatAssTime(outroStart)},${formatAssTime(outroEnd)},CardHeader,,0,0,0,,{\\an8\\pos(${midX},${cy0 + Math.round(68 * scaleY)})\\fad(480,0)}${locHeader}`
    );

    events.push(
      `Dialogue: 8,${formatAssTime(outroStart)},${formatAssTime(outroEnd)},CardTop,,0,0,0,,{\\an8\\pos(${midX},${cy0 + Math.round(192 * scaleY)})\\fad(500,0)}${topLines[0] || ''}\\N${topLines[1] || ''}`
    );

    const punchStart = Math.min(outroEnd - 0.5, outroStart + 0.65);
    events.push(
      `Dialogue: 8,${formatAssTime(punchStart)},${formatAssTime(outroEnd)},CardPunch,,0,0,0,,{\\an8\\pos(${midX},${cy0 + Math.round(375 * scaleY)})\\fad(550,0)}{\\c&H38B7F2&}${punchLines[0] || ''}\\N{\\c&HFFFFFF&}${punchLines[1] || ''}`
    );

    events.push(
      `Dialogue: 8,${formatAssTime(punchStart)},${formatAssTime(outroEnd)},CardFooter,,0,0,0,,{\\an8\\pos(${midX},${cy0 + ch - Math.round(92 * scaleY)})\\fad(550,0)}${footer}`
    );
  }

  return events;
}

export async function POST(req: Request) {
  const tempFilesToClean: string[] = [];

  try {
    const body = await req.json();
    const {
      clips,
      videoUrl,
      audioUrl,
      audioTrimStart = 0,
      audioTrimEnd = null,
      captions = [],
      defaultCaptionStyle,
      reelTemplate,
      bgmUrl = '/audio/bgm-viral.wav',
      bgmTrimStart = 0,
      bgmTrimEnd = null,
      bgmVolume = 0.15,
      aspectRatio = '16:9',
      resolution = '1080p',
      fps = 30,
      quality = 'balanced',
      enableAntiCopyright = true,
      name = 'visioscript_export',
    } = body;
    const bgmHasCustomTrim =
      Number(bgmTrimStart || 0) > 0.05 || (bgmTrimEnd !== null && bgmTrimEnd !== undefined);

    const ffmpeg = getFfmpegBinary();
    if (!fs.existsSync(ffmpeg)) {
      return NextResponse.json({ error: 'FFmpeg binary not found on server.' }, { status: 500 });
    }

    const downloadDir = getWritableDownloadDir();

    let targetW = 1920;
    let targetH = 1080;
    if (aspectRatio === '9:16') {
      targetW = resolution === '720p' ? 720 : resolution === '4k' ? 2160 : 1080;
      targetH = resolution === '720p' ? 1280 : resolution === '4k' ? 3840 : 1920;
    } else {
      targetW = resolution === '720p' ? 1280 : resolution === '4k' ? 3840 : 1920;
      targetH = resolution === '720p' ? 720 : resolution === '4k' ? 2160 : 1080;
    }

    const serverless = isVercelOrServerless();
    let preset = serverless ? 'superfast' : 'medium';
    let crf = serverless ? '23' : '22';
    if (quality === 'fast') {
      preset = serverless ? 'ultrafast' : 'veryfast';
      crf = '26';
    } else if (quality === 'high') {
      preset = serverless ? 'veryfast' : 'slow';
      crf = serverless ? '20' : '18';
    }

    const mediaCache = new Map<string, Promise<string | null>>();
    const resolveCached = (u?: string | null) =>
      u ? resolveLocalMediaFile(u, mediaCache, tempFilesToClean) : Promise.resolve(null);

    const exportId = `export_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const finalOutputPath = path.join(downloadDir, `${exportId}.mp4`);
    tempFilesToClean.push(finalOutputPath);

    const isVertical = aspectRatio === '9:16';
    const isEditorial = !!reelTemplate?.enabled;

    const userFontName = resolveAssFontName(defaultCaptionStyle?.fontFamily);
    const userBaseFontSize = Number(defaultCaptionStyle?.fontSize) || (isVertical ? 46 : 36);
    const fontScale = targetH / (isVertical ? 1920 : 1080);
    const captionFontSize = Math.max(24, Math.round(userBaseFontSize * (isVertical ? 1.15 : 1.08) * fontScale));
    const captionPrimaryColor = hexToAssColor(defaultCaptionStyle?.color || '#FFFFFF');
    const isBold = defaultCaptionStyle?.fontWeight === 'normal' ? 0 : -1;

    const isPillPreset =
      defaultCaptionStyle?.preset === 'classic-pill' ||
      defaultCaptionStyle?.preset === 'crimson-pulse' ||
      defaultCaptionStyle?.preset === 'cinema-slate' ||
      (defaultCaptionStyle?.backgroundColor &&
        defaultCaptionStyle.backgroundColor !== 'transparent' &&
        defaultCaptionStyle.backgroundColor !== 'rgba(0, 0, 0, 0)');

    const borderStyle = isPillPreset ? 3 : 1;
    const outlineWidth = isPillPreset ? 10 : 2.2;
    const shadowDepth = defaultCaptionStyle?.shadow === false ? 0 : 2.8;
    const backCol = isPillPreset ? '&H45160E0A&' : '&H98000000&';

    const position = defaultCaptionStyle?.position || 'bottom';
    const alignX = defaultCaptionStyle?.textAlign || 'center';
    let captionAlignment = 2;
    let captionMarginV = isVertical ? 430 : 140;

    if (position === 'top') {
      captionMarginV = isVertical ? 240 : 80;
      captionAlignment = alignX === 'left' ? 7 : alignX === 'right' ? 9 : 8;
    } else if (position === 'center') {
      captionMarginV = 0;
      captionAlignment = alignX === 'left' ? 4 : alignX === 'right' ? 6 : 5;
    } else {
      captionMarginV = isVertical ? 430 : 140;
      captionAlignment = alignX === 'left' ? 1 : alignX === 'right' ? 3 : 2;
    }

    const rankTrackerMarginV = isVertical ? 150 : 55;
    const rankTitleMarginV = isVertical ? 220 : 105;
    const trackerFontSize = isVertical ? 36 : 28;
    const titleFontSize = isVertical ? 56 : 44;

    const scaleY = targetH / 1920;
    const assHookFontSize = Math.round(Math.max(20, Math.min(56, Number(reelTemplate?.hookFontSize ?? 36))) * scaleY);
    const assLocFontSize = Math.round(Math.max(16, Math.min(48, Number(reelTemplate?.locationFontSize ?? 30))) * scaleY);

    const assHeader = `[Script Info]
ScriptType: v4.00+
PlayResX: ${targetW}
PlayResY: ${targetH}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: CaptionStyle,${userFontName},${captionFontSize},${captionPrimaryColor},&H000000FF,&H40080B12,${backCol},${isBold},0,0,0,100,100,0,0,${borderStyle},${outlineWidth},${shadowDepth},${captionAlignment},60,60,${captionMarginV},1
Style: RankTracker,Arial,${trackerFontSize},&H0000E5FF,&H000000FF,&H00000000,&HB0000000,-1,0,0,0,100,100,0,0,1,3.6,2,8,40,40,${rankTrackerMarginV},1
Style: RankTitle,Arial,${titleFontSize},&H00FFFFFF,&H000000FF,&H00000000,&HB0000000,-1,0,0,0,100,100,0,0,1,4.2,2,8,40,40,${rankTitleMarginV},1
Style: OverlayShape,CVE inter-700,${Math.round(24 * scaleY)},&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: OverlayHookText,CVE inter-700,${assHookFontSize},&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1
Style: OverlayLocText,CVE inter-700,${assLocFontSize},&H004ABEEE,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1
Style: CardHeader,CVE inter-700,${Math.round(24 * scaleY)},&H003AB5E5,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,1,0,1,0,0,8,0,0,0,1
Style: CardTop,CVE inter-700,${Math.round(42 * scaleY)},&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,8,0,0,0,1
Style: CardPunch,CVE fraunces-600,${Math.round(44 * scaleY)},&H0038B7F2,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,8,0,0,0,1
Style: CardFooter,CVE inter-700,${Math.round(21 * scaleY)},&H00AC9282,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,1.5,0,1,0,0,8,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

    const assEvents: string[] = [];
    const safeFontsDir = fs.existsSync(FONTS_DIR) ? escapeFfmpegFilterPath(FONTS_DIR) : '';

    // ─────────────────────────────────────────────────────────────
    // CASE A: Multi-Clip Timeline Video Sequence
    // ─────────────────────────────────────────────────────────────
    if (Array.isArray(clips) && clips.length > 0) {
      const uniqueRanks = Array.from(
        new Set(clips.map((c: { rank?: number }, idx: number) => c.rank ?? idx + 1))
      ).sort((a, b) => a - b);

      // Parallelize all downloads/file resolutions concurrently (deduplicated via mediaCache)
      const [singleAudio, localBgm, resolvedClipPaths, resolvedNarrationPaths] = await Promise.all([
        resolveCached(audioUrl),
        resolveCached(bgmUrl),
        Promise.all(clips.map((c: { url?: string; localVideoUrl?: string }) => resolveCached(c.url || c.localVideoUrl))),
        Promise.all(
          clips.map((c: { narrationAudioUrl?: string }) =>
            !isEditorial && c.narrationAudioUrl ? resolveCached(c.narrationAudioUrl) : Promise.resolve(null)
          )
        ),
      ]);

      const hasExternalVoice = !!(singleAudio && fs.existsSync(singleAudio));
      const hasBgm = !!(localBgm && fs.existsSync(localBgm));
      const dropClipAudio = isEditorial ? Boolean(reelTemplate?.muteOriginalVideoAudio ?? hasExternalVoice) : false;

      const missingClipUrls: string[] = [];
      const validEntries: Array<{
        clip: (typeof clips)[number];
        clipLocalVideo: string;
        narrationLocalAudio: string | null;
        startSec: number;
        clipDur: number;
        idx: number;
      }> = [];

      let accumulatedTimelineTime = 0;
      for (let i = 0; i < clips.length; i++) {
        const clip = clips[i];
        const clipLocalVideo = resolvedClipPaths[i];
        if (!clipLocalVideo) {
          missingClipUrls.push(String(clip.url || clip.localVideoUrl || `clip#${i}`));
          continue;
        }
        const startSec = Math.max(0, Number(clip.start || 0));
        const endSec = Math.max(startSec + 0.5, Number(clip.end || startSec + 10));
        const clipDur = endSec - startSec;

        if (!isEditorial) {
          const rankNum = clip.rank ?? i + 1;
          const clipTitle = escapeAss(clip.overlayText || clip.title || 'TOP MOMENT');
          const rankStart = accumulatedTimelineTime;
          const rankEnd = accumulatedTimelineTime + Math.min(3.5, clipDur);
          const rankPills = uniqueRanks
            .map((r) =>
              r === rankNum ? `{\\c&H0000E5FF&\\b1}[ #${r} ]{\\b0}` : `{\\c&H00A0A0A0&\\b0} ${r} `
            )
            .join('   ');

          assEvents.push(
            `Dialogue: 2,${formatAssTime(rankStart)},${formatAssTime(rankEnd)},RankTracker,,0,0,0,,{\\fad(250,350)\\b1\\c&H0000E5FF&}🔥 RANK #${rankNum} COUNTDOWN   ${rankPills}`
          );
          assEvents.push(
            `Dialogue: 1,${formatAssTime(rankStart)},${formatAssTime(rankEnd)},RankTitle,,0,0,0,,{\\fad(200,350)\\b1\\c&H00FFFFFF&}${clipTitle.toUpperCase()}`
          );
        }

        accumulatedTimelineTime += clipDur;
        validEntries.push({
          clip,
          clipLocalVideo,
          narrationLocalAudio: resolvedNarrationPaths[i] || null,
          startSec,
          clipDur,
          idx: validEntries.length,
        });
      }

      if (validEntries.length === 0) {
        const hasEphemeralPaths = missingClipUrls.some((u) => u.includes('/api/file?f='));
        if (serverless && !process.env.BLOB_READ_WRITE_TOKEN && hasEphemeralPaths) {
          throw new Error(
            'Export failed because Vercel Blob storage (BLOB_READ_WRITE_TOKEN) is not connected yet, so uploaded /api/file clips cannot be shared across serverless instances. Connect Storage → Blob in Vercel Dashboard and re-upload your clips.'
          );
        }
        throw new Error(
          `No valid video clips could be processed for export (missing: ${missingClipUrls.slice(0, 3).join(', ')}).`
        );
      }

      const segmentDurations = validEntries.map((e) => e.clipDur);
      const xfadeDur = 0.2;
      let effectiveVideoDur = accumulatedTimelineTime;
      if (isEditorial && validEntries.length > 1) {
        effectiveVideoDur = Math.max(1, accumulatedTimelineTime - (validEntries.length - 1) * xfadeDur);
      }

      const outroDur = isEditorial && reelTemplate?.outroEnabled ? Number(reelTemplate.outroDuration || 5.0) : 0;
      const outroStart = effectiveVideoDur;
      const totalDuration = effectiveVideoDur + outroDur;

      assEvents.push(...buildCaptionAssEvents(captions, defaultCaptionStyle, reelTemplate));
      if (isEditorial) {
        assEvents.push(...buildEditorialOverlayAssEvents(reelTemplate, targetW, targetH, totalDuration));
      }

      let assFilterStr = '';
      if (assEvents.length > 0) {
        const assPath = path.join(downloadDir, `sub_${exportId}.ass`);
        tempFilesToClean.push(assPath);
        fs.writeFileSync(assPath, assHeader + assEvents.join('\n') + '\n');
        const safeAss = escapeFfmpegFilterPath(assPath);
        assFilterStr = safeFontsDir ? `ass='${safeAss}':fontsdir='${safeFontsDir}'` : `ass='${safeAss}'`;
      }

      const canRunSinglePassEditorial = isEditorial && dropClipAudio && validEntries.length <= 16;

      if (canRunSinglePassEditorial) {
        // ─────────────────────────────────────────────────────────────
        // FAST SINGLE-PASS EDITORIAL PIPELINE (1 FFmpeg run total!)
        // Eliminates N segment encodes + xfade intermediate encode.
        // ─────────────────────────────────────────────────────────────
        const singlePassArgs: string[] = ['-y'];
        for (const entry of validEntries) {
          singlePassArgs.push(
            '-ss',
            entry.startSec.toFixed(3),
            '-t',
            (entry.clipDur + 0.35).toFixed(3),
            '-i',
            entry.clipLocalVideo
          );
        }

        let nextIdx = validEntries.length;
        let voiceInputIdx = -1;
        let bgmInputIdx = -1;
        if (hasExternalVoice && singleAudio) {
          singlePassArgs.push('-i', singleAudio);
          voiceInputIdx = nextIdx++;
        }
        if (hasBgm && localBgm) {
          if (bgmHasCustomTrim) {
            singlePassArgs.push('-i', localBgm);
          } else {
            singlePassArgs.push('-stream_loop', '-1', '-i', localBgm);
          }
          bgmInputIdx = nextIdx++;
        }

        const filterParts: string[] = [];
        const swsFlag = serverless ? ':flags=fast_bilinear' : '';

        for (const entry of validEntries) {
          // NOTE: fps=${fps} + settb=1/${fps * 1000} MUST follow setpts=PTS-STARTPTS
          // so FFmpeg 7 xfade sees a guaranteed constant frame rate (never 1/0) and matching timebases!
          let chain = `[${entry.idx}:v]trim=duration=${entry.clipDur.toFixed(3)},setpts=PTS-STARTPTS,fps=${fps}`;
          if (isVertical) {
            if (entry.idx === 0 && !serverless) {
              const zW = Math.round(targetW * 1.11);
              const zH = Math.round(targetH * 1.11);
              chain += `,scale=${zW}:${zH}:force_original_aspect_ratio=increase${swsFlag},crop=${zW}:${zH},zoompan=z='min(1.07,1+0.001*on)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${targetW}x${targetH}:fps=${fps},setsar=1,trim=duration=${entry.clipDur.toFixed(3)},setpts=PTS-STARTPTS,fps=${fps},eq=contrast=1.05:saturation=1.07:brightness=-0.01`;
            } else {
              chain += `,scale=${targetW}:${targetH}:force_original_aspect_ratio=increase${swsFlag},crop=${targetW}:${targetH},setsar=1,eq=contrast=1.05:saturation=1.07:brightness=-0.01`;
            }
          } else {
            chain += `,scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease${swsFlag},pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`;
            if (enableAntiCopyright) chain += `,eq=contrast=1.04:brightness=0.01:saturation=1.06`;
          }
          chain += `,settb=1/${fps * 1000},format=yuv420p`;
          filterParts.push(`${chain}[v${entry.idx}]`);
        }

        let prevLbl = 'v0';
        if (validEntries.length > 1) {
          let curDur = segmentDurations[0];
          for (let i = 1; i < validEntries.length; i++) {
            const offset = Math.max(0.1, curDur - xfadeDur);
            const outLbl = `xf${i}`;
            filterParts.push(
              `[${prevLbl}][v${i}]xfade=transition=fade:duration=${xfadeDur.toFixed(2)}:offset=${offset.toFixed(3)}[${outLbl}]`
            );
            prevLbl = outLbl;
            curDur = offset + segmentDurations[i];
          }
        }

        const postSteps: string[] = [];
        if (reelTemplate?.outroEnabled && outroDur > 0) {
          postSteps.push(`fps=${fps},tpad=stop_mode=clone:stop_duration=${outroDur.toFixed(2)}`);
          postSteps.push(`trim=duration=${totalDuration.toFixed(2)},setpts=PTS-STARTPTS`);
          postSteps.push(
            `boxblur=enable='gte(t,${outroStart.toFixed(2)})':luma_radius=16:luma_power=1:chroma_radius=16:chroma_power=1`
          );
        }
        if (assFilterStr) {
          postSteps.push(assFilterStr);
        }

        let mapVideo = `[${prevLbl}]`;
        if (postSteps.length > 0) {
          filterParts.push(`[${prevLbl}]${postSteps.join(',')}[vout]`);
          mapVideo = '[vout]';
        }

        const { filterParts: audioParts, mapAudio } = buildAudioMixFilterParts({
          voiceInputIdx,
          bgmInputIdx,
          hasBaseAudio: false,
          totalDuration,
          bgmVolume,
          audioTrimStart,
          audioTrimEnd,
          bgmTrimStart,
          bgmTrimEnd,
          bgmHasCustomTrim,
        });
        filterParts.push(...audioParts);

        singlePassArgs.push('-filter_complex', filterParts.join(';'));
        singlePassArgs.push('-map', mapVideo);
        if (mapAudio) {
          singlePassArgs.push('-map', mapAudio, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
        } else {
          singlePassArgs.push('-an');
        }

        singlePassArgs.push(
          '-c:v',
          'libx264',
          '-preset',
          preset,
          '-crf',
          crf,
          '-pix_fmt',
          'yuv420p',
          '-r',
          String(fps),
          '-threads',
          '0',
          '-movflags',
          '+faststart',
          finalOutputPath
        );

        await execFileAsync(ffmpeg, singlePassArgs);
      } else {
        // ─────────────────────────────────────────────────────────────
        // PARALLEL MULTI-SEGMENT PIPELINE (non-editorial or mixed audio)
        // ─────────────────────────────────────────────────────────────
        const segmentPaths: string[] = new Array(validEntries.length);

        await runWithConcurrency(validEntries, serverless ? 2 : 3, async (entry) => {
          const { clipLocalVideo, narrationLocalAudio, startSec, clipDur, idx } = entry;
          const segmentOutPath = path.join(downloadDir, `seg_${exportId}_${idx}.mp4`);
          tempFilesToClean.push(segmentOutPath);

          let vfFilter = '';
          if (isEditorial && isVertical) {
            if (idx === 0 && !serverless) {
              const zW = Math.round(targetW * 1.11);
              const zH = Math.round(targetH * 1.11);
              vfFilter = `fps=${fps},scale=${zW}:${zH}:force_original_aspect_ratio=increase,crop=${zW}:${zH},zoompan=z='min(1.07,1+0.001*on)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${targetW}x${targetH}:fps=${fps},setsar=1,eq=contrast=1.05:saturation=1.07:brightness=-0.01`;
            } else {
              vfFilter = `fps=${fps},scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH},setsar=1,eq=contrast=1.05:saturation=1.07:brightness=-0.01`;
            }
          } else if (aspectRatio === '9:16') {
            const fgScaleW = Math.round(targetW * 1.07);
            vfFilter = `split[bg][fg];[bg]scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH},boxblur=20:2[bgblur];[fg]scale=${fgScaleW}:-2:force_original_aspect_ratio=decrease,crop=${targetW}:min(ih\\,${targetH}):(iw-${targetW})/2:0[fgscaled];[bgblur][fgscaled]overlay=(W-w)/2:(H-h)/2,fps=${fps}`;
            if (enableAntiCopyright) vfFilter += `,eq=contrast=1.04:brightness=0.01:saturation=1.06`;
          } else {
            vfFilter = `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black,fps=${fps}`;
            if (enableAntiCopyright) vfFilter += `,eq=contrast=1.04:brightness=0.01:saturation=1.06`;
          }

          const segArgs: string[] = ['-y', '-ss', startSec.toFixed(2), '-t', clipDur.toFixed(2), '-i', clipLocalVideo];
          if (narrationLocalAudio) {
            segArgs.push('-i', narrationLocalAudio);
            const filterComplex = `[0:v]${vfFilter}[v];[0:a]volume=0.10[orig_a];[1:a]volume=1.0[narr_a];[orig_a][narr_a]amix=inputs=2:duration=first[a]`;
            segArgs.push('-filter_complex', filterComplex, '-map', '[v]', '-map', '[a]', '-c:a', 'aac', '-b:a', '192k');
          } else {
            segArgs.push('-vf', vfFilter);
            if (dropClipAudio) {
              segArgs.push('-an');
            } else {
              segArgs.push('-c:a', 'aac', '-b:a', '192k');
            }
          }

          segArgs.push(
            '-c:v',
            'libx264',
            '-preset',
            serverless ? 'ultrafast' : preset,
            '-crf',
            crf,
            '-pix_fmt',
            'yuv420p',
            '-r',
            String(fps),
            '-threads',
            '0',
            segmentOutPath
          );

          await execFileAsync(ffmpeg, segArgs);
          segmentPaths[idx] = segmentOutPath;
        });

        const intermediateConcat = path.join(downloadDir, `inter_${exportId}.mp4`);
        tempFilesToClean.push(intermediateConcat);

        if (isEditorial && segmentPaths.length > 1) {
          const xfArgs: string[] = ['-y'];
          for (const sp of segmentPaths) xfArgs.push('-i', sp);
          const xfParts: string[] = [];
          let curDur = segmentDurations[0];
          let prevLbl = '0:v';
          for (let i = 1; i < segmentPaths.length; i++) {
            const offset = Math.max(0.1, curDur - xfadeDur);
            const outLbl = `xf${i}`;
            xfParts.push(
              `[${prevLbl}][${i}:v]xfade=transition=fade:duration=${xfadeDur.toFixed(2)}:offset=${offset.toFixed(3)}[${outLbl}]`
            );
            prevLbl = outLbl;
            curDur = offset + segmentDurations[i];
          }
          xfArgs.push(
            '-filter_complex',
            xfParts.join(';'),
            '-map',
            `[${prevLbl}]`,
            '-c:v',
            'libx264',
            '-preset',
            'ultrafast',
            '-crf',
            '16',
            '-pix_fmt',
            'yuv420p',
            intermediateConcat
          );
          await execFileAsync(ffmpeg, xfArgs);
        } else {
          const concatListPath = path.join(downloadDir, `concat_${exportId}.txt`);
          tempFilesToClean.push(concatListPath);
          fs.writeFileSync(concatListPath, segmentPaths.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
          await execFileAsync(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', concatListPath, '-c', 'copy', intermediateConcat]);
        }

        const vfSteps: string[] = [];
        if (isEditorial && reelTemplate?.outroEnabled && outroDur > 0) {
          vfSteps.push(`tpad=stop_mode=clone:stop_duration=${outroDur.toFixed(2)}`);
          vfSteps.push(`trim=duration=${totalDuration.toFixed(2)}`);
          vfSteps.push(
            `boxblur=enable='gte(t,${outroStart.toFixed(2)})':luma_radius=16:luma_power=1:chroma_radius=16:chroma_power=1`
          );
        }
        if (assFilterStr) {
          vfSteps.push(assFilterStr);
        }

        const hasConcatAudio = !dropClipAudio && (await hasAudioStream(intermediateConcat));
        const finalArgs: string[] = ['-y', '-i', intermediateConcat];
        let voiceInputIdx = -1;
        let bgmInputIdx = -1;
        let nextIdx = 1;

        if (hasExternalVoice && singleAudio) {
          finalArgs.push('-i', singleAudio);
          voiceInputIdx = nextIdx++;
        }
        if (hasBgm && localBgm) {
          if (bgmHasCustomTrim) {
            finalArgs.push('-i', localBgm);
          } else {
            finalArgs.push('-stream_loop', '-1', '-i', localBgm);
          }
          bgmInputIdx = nextIdx++;
        }

        const filterParts: string[] = [];
        let mapVideo = '0:v';
        if (vfSteps.length > 0) {
          filterParts.push(`[0:v]${vfSteps.join(',')}[v]`);
          mapVideo = '[v]';
        }

        const { filterParts: audioParts, mapAudio } = buildAudioMixFilterParts({
          voiceInputIdx,
          bgmInputIdx,
          hasBaseAudio: hasConcatAudio,
          baseAudioIdx: 0,
          totalDuration,
          bgmVolume,
          audioTrimStart,
          audioTrimEnd,
          bgmTrimStart,
          bgmTrimEnd,
          bgmHasCustomTrim,
        });
        filterParts.push(...audioParts);

        if (filterParts.length > 0) {
          finalArgs.push('-filter_complex', filterParts.join(';'));
        }
        finalArgs.push('-map', mapVideo);
        if (mapAudio) {
          finalArgs.push('-map', mapAudio, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
        }

        finalArgs.push(
          '-c:v',
          'libx264',
          '-preset',
          preset,
          '-crf',
          crf,
          '-pix_fmt',
          'yuv420p',
          '-r',
          String(fps),
          '-threads',
          '0',
          '-movflags',
          '+faststart',
          finalOutputPath
        );

        await execFileAsync(ffmpeg, finalArgs);
      }
    } else {
      // ─────────────────────────────────────────────────────────────
      // CASE B: Single Video with Master Audio / Voiceover
      // ─────────────────────────────────────────────────────────────
      const [singleVideo, singleAudio, localBgm] = await Promise.all([
        resolveCached(videoUrl),
        resolveCached(audioUrl),
        resolveCached(bgmUrl),
      ]);
      if (!singleVideo) {
        return NextResponse.json({ error: 'No video provided or media file not found.' }, { status: 400 });
      }

      let vfBase = '';
      if (isEditorial && isVertical) {
        vfBase = `fps=${fps},scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH},setsar=1,eq=contrast=1.05:saturation=1.07:brightness=-0.01`;
      } else if (aspectRatio === '9:16') {
        vfBase = `split[bg][fg];[bg]scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH},boxblur=25:5[bgblur];[fg]scale=${targetW}:-2:force_original_aspect_ratio=decrease[fgscaled];[bgblur][fgscaled]overlay=(W-w)/2:(H-h)/2,fps=${fps}`;
        if (enableAntiCopyright) vfBase += `,eq=contrast=1.04:brightness=0.01:saturation=1.06`;
      } else {
        vfBase = `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black,fps=${fps}`;
        if (enableAntiCopyright) vfBase += `,eq=contrast=1.04:brightness=0.01:saturation=1.06`;
      }

      const outroDur = isEditorial && reelTemplate?.outroEnabled ? Number(reelTemplate.outroDuration || 5.0) : 0;
      const outroStart = isEditorial && reelTemplate?.outroEnabled ? Number(reelTemplate.outroStart ?? 35) : 0;
      const totalDuration = outroStart + outroDur;

      if (isEditorial && reelTemplate?.outroEnabled && outroDur > 0) {
        vfBase += `,tpad=stop_mode=clone:stop_duration=${outroDur.toFixed(2)},trim=duration=${totalDuration.toFixed(2)},boxblur=enable='gte(t,${outroStart.toFixed(2)})':luma_radius=18:luma_power=2:chroma_radius=18:chroma_power=2`;
      }

      assEvents.push(...buildCaptionAssEvents(captions, defaultCaptionStyle, reelTemplate));
      if (isEditorial && totalDuration > 0) {
        assEvents.push(...buildEditorialOverlayAssEvents(reelTemplate, targetW, targetH, totalDuration));
      }

      if (assEvents.length > 0) {
        const assPath = path.join(downloadDir, `sub_${exportId}.ass`);
        tempFilesToClean.push(assPath);
        fs.writeFileSync(assPath, assHeader + assEvents.join('\n') + '\n');
        const safeAss = escapeFfmpegFilterPath(assPath);
        vfBase += safeFontsDir ? `,ass='${safeAss}':fontsdir='${safeFontsDir}'` : `,ass='${safeAss}'`;
      }

      const hasVideoAudio = await hasAudioStream(singleVideo);
      const hasNarrAudio = !!(singleAudio && fs.existsSync(singleAudio));
      const hasBgmAudio = !!(localBgm && fs.existsSync(localBgm));

      const ffmpegArgs: string[] = ['-y', '-i', singleVideo];
      let narrIndex = -1;
      let bgmIndex = -1;

      if (hasNarrAudio && singleAudio) {
        ffmpegArgs.push('-i', singleAudio);
        narrIndex = 1;
      }
      if (hasBgmAudio && localBgm) {
        if (bgmHasCustomTrim) {
          ffmpegArgs.push('-i', localBgm);
        } else {
          ffmpegArgs.push('-stream_loop', '-1', '-i', localBgm);
        }
        bgmIndex = hasNarrAudio ? 2 : 1;
      }

      const keepVideoAudio = hasVideoAudio && !(isEditorial && reelTemplate?.muteOriginalVideoAudio);
      const { filterParts: audioParts, mapAudio } = buildAudioMixFilterParts({
        voiceInputIdx: narrIndex,
        bgmInputIdx: bgmIndex,
        hasBaseAudio: keepVideoAudio,
        baseAudioIdx: 0,
        totalDuration,
        bgmVolume,
        audioTrimStart,
        audioTrimEnd,
        bgmTrimStart,
        bgmTrimEnd,
        bgmHasCustomTrim,
      });

      const filterParts: string[] = [`[0:v]${vfBase}[v]`, ...audioParts];

      ffmpegArgs.push('-filter_complex', filterParts.join(';'));
      ffmpegArgs.push('-map', '[v]');
      if (mapAudio) {
        ffmpegArgs.push('-map', mapAudio, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
      }

      ffmpegArgs.push(
        '-c:v',
        'libx264',
        '-preset',
        preset,
        '-crf',
        crf,
        '-pix_fmt',
        'yuv420p',
        '-r',
        String(fps),
        '-movflags',
        '+faststart',
        finalOutputPath
      );

      await execFileAsync(ffmpeg, ffmpegArgs);
    }

    if (!fs.existsSync(finalOutputPath) || fs.statSync(finalOutputPath).size === 0) {
      throw new Error('Exported video file was not generated.');
    }

    const outputStats = fs.statSync(finalOutputPath);
    for (const p of tempFilesToClean.filter((x) => x !== finalOutputPath)) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }

    const cleanFilename = `${(name || 'visioscript_export').replace(/[^a-zA-Z0-9_-]/g, '_')}_${aspectRatio.replace(':', 'x')}_${resolution}.mp4`;
    let downloadUrl = `/api/file?f=${path.basename(finalOutputPath)}`;
    const blobUrl = await uploadToVercelBlobIfConfigured(
      path.basename(finalOutputPath),
      fs.readFileSync(finalOutputPath),
      'video/mp4'
    );
    if (blobUrl) {
      downloadUrl = blobUrl;
      try {
        if (fs.existsSync(finalOutputPath)) fs.unlinkSync(finalOutputPath);
      } catch {
        // ignore
      }
    }

    return NextResponse.json({
      success: true,
      downloadUrl,
      fileName: cleanFilename,
      sizeBytes: outputStats.size,
      aspectRatio,
      resolution,
    });
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error('❌ [Export] Export failed:', err);
    for (const p of tempFilesToClean) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
    return NextResponse.json(
      { error: err?.message || 'Video export processing failed.' },
      { status: 500 }
    );
  }
}
