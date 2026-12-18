import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import ffmpegPath from "ffmpeg-static";
import { getWritableDownloadDir } from "@/lib/mediaStorage";

const execFileAsync = promisify(execFile);

// Locate yt-dlp binary
function getYtDlpBinary(): string {
  const localBin = path.join(process.cwd(), "node_modules", "youtube-dl-exec", "bin", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
  if (fs.existsSync(localBin)) return localBin;

  return "yt-dlp";
}

// Locate ffmpeg binary
function getFfmpegBinary(): string {
  if (ffmpegPath && fs.existsSync(ffmpegPath)) return ffmpegPath;

  const localBin = path.join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  if (fs.existsSync(localBin)) return localBin;

  const rootBin = path.join(process.cwd(), process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  if (fs.existsSync(rootBin)) return rootBin;

  return "ffmpeg";
}

export interface UniversalClipMetadata {
  id: string;
  sourceUrl: string;
  platform: "instagram" | "tiktok" | "youtube" | "twitter" | "unknown";
  title: string;
  durationSeconds: number;
  thumbnailUrl: string;
  channelTitle: string;
}

/**
 * Detects platform from URL
 */
export function detectPlatform(url: string): UniversalClipMetadata["platform"] {
  if (/instagram\.com/i.test(url)) return "instagram";
  if (/tiktok\.com/i.test(url)) return "tiktok";
  if (/youtube\.com|youtu\.be/i.test(url)) return "youtube";
  if (/twitter\.com|x\.com/i.test(url)) return "twitter";
  return "unknown";
}

/**
 * Extracts metadata for ANY supported URL (Instagram, TikTok, YouTube, X)
 */
export async function extractUrlMetadata(url: string): Promise<UniversalClipMetadata> {
  const ytdlpBin = getYtDlpBinary();
  const trimmedUrl = url.trim();

  try {
    const { stdout } = await execFileAsync(ytdlpBin, [
      trimmedUrl,
      "--dump-json",
      "--no-playlist",
      "--no-warnings"
    ]);

    const data = JSON.parse(stdout);
    const platform = detectPlatform(trimmedUrl);
    const safeId = data.id || Buffer.from(trimmedUrl).toString("base64url").slice(0, 16);

    return {
      id: safeId,
      sourceUrl: trimmedUrl,
      platform,
      title: data.title || data.description?.slice(0, 60) || "Curated Clip",
      durationSeconds: Math.round(data.duration || 15),
      thumbnailUrl: data.thumbnail || data.thumbnails?.[0]?.url || "",
      channelTitle: data.uploader || data.channel || platform.toUpperCase()
    };
  } catch (err: any) {
    console.error("[downloader] Error extracting metadata for:", trimmedUrl, err?.message || err);
    throw new Error(`Failed to extract video info from ${trimmedUrl}`);
  }
}

/**
 * Downloads a video clip from any platform and re-encodes to constant 30fps H.264/AAC.
 */
export async function downloadAndEncodeClip(
  sourceUrlOrId: string,
  customId?: string
): Promise<{ localPath: string; localUrl: string; duration: number }> {
  const ytdlpBin = getYtDlpBinary();
  const ffmpegBin = getFfmpegBinary();

  // If it's a bare ID without http, treat as YouTube
  let targetUrl = sourceUrlOrId.trim();
  let clipId = customId;

  if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
    clipId = clipId || targetUrl;
    targetUrl = `https://www.youtube.com/watch?v=${targetUrl}`;
  } else {
    clipId = clipId || Buffer.from(targetUrl).toString("base64url").slice(0, 16);
  }

  const downloadDir = getWritableDownloadDir();
  const fileName = `${clipId}.mp4`;
  const localPath = path.join(downloadDir, fileName);
  const tempPath = path.join(downloadDir, `${clipId}.temp.mp4`);
  const localUrl = `/api/file?f=${fileName}`;

  // If already downloaded and encoded, return directly
  if (fs.existsSync(localPath)) {
    const duration = await getExactVideoDuration(localPath);
    return { localPath, localUrl, duration };
  }

  console.log(`[downloader] Starting download for ${clipId} (${targetUrl})...`);

  try {
    const args = [
      targetUrl,
      "-f", "bv*[ext=mp4][vcodec^=avc1]+ba[ext=m4a]/b[ext=mp4]/b",
      "--merge-output-format", "mp4",
      "--ffmpeg-location", ffmpegBin,
      "-o", tempPath,
      "--no-warnings",
      "--no-playlist"
    ];

    await execFileAsync(ytdlpBin, args);

    console.log(`[downloader] Re-encoding ${clipId} to constant 30fps H.264/AAC...`);
    await execFileAsync(ffmpegBin, [
      "-y",
      "-i", tempPath,
      "-c:v", "libx264",
      "-preset", "superfast",
      "-crf", "22",
      "-r", "30",
      "-c:a", "aac",
      "-b:a", "192k",
      localPath
    ]);

    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
    }

    const duration = await getExactVideoDuration(localPath);
    console.log(`[downloader] Completed download and encode for ${clipId}. Duration: ${duration}s`);

    return { localPath, localUrl, duration };
  } catch (err) {
    console.error(`[downloader] Error downloading ${clipId}:`, err);
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
    throw new Error(`Failed to download and encode video for ${clipId}`);
  }
}

/**
 * Uses FFmpeg to read exact container duration in seconds.
 */
export async function getExactVideoDuration(filePath: string): Promise<number> {
  const ffmpegBin = getFfmpegBinary();
  if (!fs.existsSync(filePath)) return 0;

  try {
    await execFileAsync(ffmpegBin, ["-i", filePath]);
  } catch (err: any) {
    const stderr = err.stderr || "";
    const match = stderr.match(/Duration: (\d{2}):(\d{2}):(\d{2}\.\d+)/);
    if (match) {
      const hours = parseInt(match[1], 10);
      const minutes = parseInt(match[2], 10);
      const seconds = parseFloat(match[3]);
      return hours * 3600 + minutes * 60 + seconds;
    }
  }
  return 0;
}
