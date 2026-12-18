import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  extractCompactAudioMp3,
  getFfmpegPath,
  refineCaptionsWithAI,
  resolveLocalMediaPath,
  transcribeWithDeepgramWords,
  transcribeWithGroqWhisper,
  type CaptionSegment,
} from '@/lib/transcription';
import {
  getWritableDownloadDir,
  isVercelOrServerless,
  resolveOrDownloadMediaPath,
  uploadToVercelBlobIfConfigured,
} from '@/lib/mediaStorage';

const execFileAsync = promisify(execFile);

export const maxDuration = 120;

async function probeDurationAndSilence(
  ffmpeg: string,
  filePath: string
): Promise<{ duration: number; speechStart: number; speechEnd: number }> {
  return new Promise((resolve) => {
    execFile(
      ffmpeg,
      ['-i', filePath, '-af', 'silencedetect=noise=-38dB:d=0.25', '-f', 'null', '-'],
      (_err, _stdout, stderr) => {
        const log = stderr || '';
        const durMatch = log.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
        const duration = durMatch
          ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
          : 0;

        if (!duration || !isFinite(duration)) {
          resolve({ duration: 5, speechStart: 0, speechEnd: 5 });
          return;
        }

        // Parse silence intervals
        let speechStart = 0;
        let speechEnd = duration;

        const firstStartMatch = log.match(/silence_start:\s*([\d.]+)/);
        const firstEndMatch = log.match(/silence_end:\s*([\d.]+)/);
        if (firstStartMatch && firstEndMatch && Number(firstStartMatch[1]) < 0.25) {
          speechStart = Math.max(0, Number(firstEndMatch[1]) - 0.08);
        }

        const allStarts = [...log.matchAll(/silence_start:\s*([\d.]+)/g)].map((m) => Number(m[1]));
        const allEnds = [...log.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => Number(m[1]));
        if (allStarts.length > 0) {
          const lastStart = allStarts[allStarts.length - 1];
          const hasEndAfterLast = allEnds.some((e) => e > lastStart);
          if (!hasEndAfterLast && lastStart > speechStart + 0.3) {
            speechEnd = Math.min(duration, lastStart + 0.15);
          }
        }

        if (speechEnd <= speechStart + 0.25) {
          speechStart = 0;
          speechEnd = duration;
        }

        resolve({
          duration: Number(duration.toFixed(2)),
          speechStart: Number(speechStart.toFixed(2)),
          speechEnd: Number(speechEnd.toFixed(2)),
        });
      }
    );
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { action = 'inspect_vo' } = body;

    const ffmpeg = getFfmpegPath();
    if (!fs.existsSync(ffmpeg)) {
      return NextResponse.json({ error: 'FFmpeg binary not found.' }, { status: 500 });
    }
    const downloadDir = getWritableDownloadDir();

    if (action === 'normalize_bgm') {
      const { bgmUrl, bgmDataUrl } = body;
      const localBgm = await resolveOrDownloadMediaPath(bgmUrl, resolveLocalMediaPath, bgmDataUrl);
      if (!localBgm || !fs.existsSync(localBgm)) {
        return NextResponse.json({
          success: true,
          url: bgmUrl || bgmDataUrl || null,
          duration: 0,
          skippedNormalization: true,
        });
      }

      const outName = `bgm_norm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp3`;
      const outPath = path.join(downloadDir, outName);

      await execFileAsync(ffmpeg, [
        '-y',
        '-i',
        localBgm,
        '-vn',
        '-af',
        'aresample=48000,aformat=channel_layouts=stereo,highpass=f=45,loudnorm=I=-18:TP=-2.0:LRA=9',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        outPath,
      ]);

      const info = await probeDurationAndSilence(ffmpeg, outPath);
      const outBuf = fs.readFileSync(outPath);
      let publicUrl = `/api/file?f=${outName}`;
      const blobUrl = await uploadToVercelBlobIfConfigured(outName, outBuf, 'audio/mpeg');
      if (blobUrl) {
        publicUrl = blobUrl;
      } else if (isVercelOrServerless() && outBuf.length <= 3_400_000) {
        publicUrl = `data:audio/mpeg;base64,${outBuf.toString('base64')}`;
      }

      return NextResponse.json({
        success: true,
        url: publicUrl,
        duration: info.duration,
      });
    }

    // Default: inspect each voiceover clip individually (bounds + accurate transcript)
    const {
      audioUrls = [],
      audioDataUrls = [],
      provider = 'hybrid',
      language = 'auto',
      romanize = true,
      instruction = '',
    }: {
      audioUrls: string[];
      audioDataUrls?: Array<string | null>;
      provider?: string;
      language?: string;
      romanize?: boolean;
      instruction?: string;
    } = body;

    if (!Array.isArray(audioUrls) || audioUrls.length === 0) {
      return NextResponse.json({ error: 'No audio URLs provided.' }, { status: 400 });
    }

    const parts = [];
    for (let i = 0; i < audioUrls.length; i++) {
      const url = audioUrls[i];
      const fallbackData = Array.isArray(audioDataUrls) ? audioDataUrls[i] || undefined : undefined;
      const localPath = await resolveOrDownloadMediaPath(url, resolveLocalMediaPath, fallbackData);
      if (!localPath || !fs.existsSync(localPath)) {
        parts.push({
          index: i,
          url,
          duration: 4,
          trimStart: 0,
          trimEnd: 4,
          transcript: '',
          segments: [] as CaptionSegment[],
        });
        continue;
      }

      const bounds = await probeDurationAndSilence(ffmpeg, localPath);
      let segments: CaptionSegment[] = [];

      try {
        const mp3 = await extractCompactAudioMp3({ mediaUrl: localPath });
        if (provider === 'deepgram') {
          segments = await transcribeWithDeepgramWords(mp3, language);
        } else {
          try {
            segments = await transcribeWithGroqWhisper(mp3, language);
          } catch {
            segments = await transcribeWithDeepgramWords(mp3, language);
          }
        }
        if (segments.length > 0 && (romanize || provider === 'hybrid')) {
          segments = await refineCaptionsWithAI(segments, { instruction, romanize, language });
        }
      } catch (trErr) {
        console.warn(`[AudioInspect] Transcription skipped for VO #${i + 1}:`, trErr);
      }

      // Refine trim bounds from actual transcribed words if available
      let trimStart = bounds.speechStart;
      let trimEnd = bounds.speechEnd;
      if (segments.length > 0) {
        const firstW = segments[0].words?.[0]?.start ?? segments[0].start;
        const lastSeg = segments[segments.length - 1];
        const lastW = lastSeg.words?.[lastSeg.words.length - 1]?.end ?? lastSeg.end;
        trimStart = Math.max(0, Number((firstW - 0.1).toFixed(2)));
        trimEnd = Math.min(bounds.duration, Number((lastW + 0.18).toFixed(2)));
        if (trimEnd <= trimStart + 0.25) {
          trimStart = bounds.speechStart;
          trimEnd = bounds.speechEnd;
        }
      }

      parts.push({
        index: i,
        url,
        duration: bounds.duration,
        trimStart,
        trimEnd,
        transcript: segments.map((s) => s.text).join(' ').trim(),
        segments,
      });
    }

    return NextResponse.json({ success: true, parts });
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error('[AudioInspect] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to inspect audio clips.' },
      { status: 500 }
    );
  }
}
