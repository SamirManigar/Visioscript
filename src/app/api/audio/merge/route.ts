import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { getFfmpegPath, resolveLocalMediaPath } from '@/lib/transcription';
import {
  getWritableDownloadDir,
  isVercelOrServerless,
  resolveOrDownloadMediaPath,
  uploadToVercelBlobIfConfigured,
} from '@/lib/mediaStorage';

const execFileAsync = promisify(execFile);

export const maxDuration = 120;

export interface VoMergeItem {
  url: string;
  dataUrl?: string;
  trimStart?: number;
  trimEnd?: number;
  pauseAfter?: number;
}

async function probeAudioDuration(ffmpeg: string, filePath: string): Promise<number> {
  return new Promise((resolve) => {
    execFile(ffmpeg, ['-i', filePath], (_err, _stdout, stderr) => {
      const m = (stderr || '').match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m) {
        const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
        resolve(secs > 0 && isFinite(secs) ? secs : 0);
      } else {
        resolve(0);
      }
    });
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      audioUrls = [],
      voItems,
      trimSilence = true,
      gapSeconds = 0.35,
      leadSilence = 0.35,
    }: {
      audioUrls?: string[];
      voItems?: VoMergeItem[];
      trimSilence?: boolean;
      gapSeconds?: number;
      leadSilence?: number;
    } = body;

    const items: VoMergeItem[] =
      Array.isArray(voItems) && voItems.length > 0
        ? voItems
        : Array.isArray(audioUrls)
          ? audioUrls.map((url) => ({ url, pauseAfter: gapSeconds }))
          : [];

    if (items.length === 0) {
      return NextResponse.json({ error: 'No audio clips provided.' }, { status: 400 });
    }

    const ffmpeg = getFfmpegPath();
    if (!fs.existsSync(ffmpeg)) {
      return NextResponse.json({ error: 'FFmpeg binary not found.' }, { status: 500 });
    }
    const downloadDir = getWritableDownloadDir();

    const resolved: Array<{ path: string; rawDur: number; item: VoMergeItem }> = [];
    for (const item of items) {
      const localPath = await resolveOrDownloadMediaPath(item.url, resolveLocalMediaPath, item.dataUrl);
      if (!localPath || !fs.existsSync(localPath)) {
        return NextResponse.json(
          { error: `Audio file unavailable across stateless server instances (${item.url}). Configure BLOB_READ_WRITE_TOKEN or keep VO clips under 3 MB.` },
          { status: 404 }
        );
      }
      const rawDur = await probeAudioDuration(ffmpeg, localPath);
      resolved.push({ path: localPath, rawDur, item });
    }

    const mergeId = `vo_merged_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const outFilename = `${mergeId}.mp3`;
    const outPath = path.join(downloadDir, outFilename);

    const ffmpegArgs: string[] = ['-y'];
    const filterParts: string[] = [];
    const concatLabels: string[] = [];
    const offsets: Array<{
      index: number;
      url: string;
      trimStart: number;
      trimEnd: number;
      timelineStart: number;
      timelineEnd: number;
    }> = [];

    const safeLead = Math.max(0, Math.min(2.0, Number(leadSilence) || 0));
    let timelineCursor = 0;

    // Optional clean opening breath (e.g. 0.35s like Day 14!)
    if (safeLead > 0) {
      filterParts.push(`anullsrc=r=48000:cl=stereo:d=${safeLead.toFixed(2)}[lead_sil]`);
      concatLabels.push('[lead_sil]');
      timelineCursor += safeLead;
    }

    for (let i = 0; i < resolved.length; i++) {
      const { path: p, rawDur, item } = resolved[i];
      const hasExplicitTrim =
        item.trimStart !== undefined &&
        item.trimEnd !== undefined &&
        Number(item.trimEnd) > Number(item.trimStart) + 0.15;

      const ts = hasExplicitTrim ? Math.max(0, Number(item.trimStart)) : 0;
      const te = hasExplicitTrim ? Math.min(rawDur || 999, Number(item.trimEnd)) : rawDur;

      if (hasExplicitTrim) {
        ffmpegArgs.push('-ss', ts.toFixed(3), '-to', te.toFixed(3), '-i', p);
      } else {
        ffmpegArgs.push('-i', p);
      }

      const clipDur = Math.max(0.2, (te || rawDur || 3) - ts);
      const pause = i < resolved.length - 1 ? Math.max(0, Math.min(2.0, Number(item.pauseAfter ?? gapSeconds))) : 0;

      // Professional voice EQ + compression + consistent -16 LUFS + soft 20ms fades
      let chain =
        `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,` +
        `highpass=f=85,equalizer=f=250:width_type=o:width=1.2:g=-2.0,equalizer=f=3200:width_type=o:width=1.5:g=2.5`;

      if (!hasExplicitTrim && trimSilence) {
        chain += `,silenceremove=start_periods=1:start_duration=0.08:start_threshold=-42dB:stop_periods=-1:stop_duration=0.45:stop_threshold=-42dB`;
      }

      chain +=
        `,acompressor=threshold=-18dB:ratio=3:attack=10:release=120:makeup=2,` +
        `loudnorm=I=-16:TP=-1.5:LRA=7,` +
        `afade=t=in:st=0:d=0.02`;

      if (pause > 0) {
        chain += `,apad=pad_dur=${pause.toFixed(2)}`;
      }
      chain += `[a${i}]`;

      filterParts.push(chain);
      concatLabels.push(`[a${i}]`);

      offsets.push({
        index: i,
        url: item.url,
        trimStart: Number(ts.toFixed(2)),
        trimEnd: Number(te.toFixed(2)),
        timelineStart: Number(timelineCursor.toFixed(2)),
        timelineEnd: Number((timelineCursor + clipDur).toFixed(2)),
      });

      timelineCursor += clipDur + pause;
    }

    filterParts.push(`${concatLabels.join('')}concat=n=${concatLabels.length}:v=0:a=1[aout]`);

    ffmpegArgs.push(
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      '[aout]',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      outPath
    );

    await execFileAsync(ffmpeg, ffmpegArgs);

    if (!fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
      throw new Error('Merged voiceover file was not created.');
    }

    const duration = await probeAudioDuration(ffmpeg, outPath);
    const outBuf = fs.readFileSync(outPath);
    let publicUrl = `/api/file?f=${outFilename}`;
    const blobUrl = await uploadToVercelBlobIfConfigured(outFilename, outBuf, 'audio/mpeg');
    if (blobUrl) {
      publicUrl = blobUrl;
    } else if (isVercelOrServerless() && outBuf.length <= 3_400_000) {
      publicUrl = `data:audio/mpeg;base64,${outBuf.toString('base64')}`;
    }

    return NextResponse.json({
      success: true,
      url: publicUrl,
      duration: Number(duration.toFixed(2)),
      clipCount: resolved.length,
      offsets,
    });
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error('[AudioMerge] Error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to merge audio clips.' }, { status: 500 });
  }
}
