import fs from 'fs';
import os from 'os';
import path from 'path';

const PROJECT_DOWNLOAD_DIR = path.join(process.cwd(), 'public', 'downloads');
const TMP_DOWNLOAD_DIR = path.join(os.tmpdir(), 'visioscript-downloads');

let cachedWritableDir: string | null = null;

export function isVercelOrServerless(): boolean {
  return Boolean(
    process.env.VERCEL ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.NOW_REGION
  );
}

/**
 * Returns a writable directory for uploaded/generated media.
 * Uses `public/downloads` locally and `/tmp/visioscript-downloads` on Vercel serverless.
 */
export function getWritableDownloadDir(): string {
  if (cachedWritableDir && fs.existsSync(cachedWritableDir)) {
    return cachedWritableDir;
  }

  if (!isVercelOrServerless()) {
    try {
      fs.mkdirSync(PROJECT_DOWNLOAD_DIR, { recursive: true });
      fs.accessSync(PROJECT_DOWNLOAD_DIR, fs.constants.W_OK);
      cachedWritableDir = PROJECT_DOWNLOAD_DIR;
      return PROJECT_DOWNLOAD_DIR;
    } catch {
      // Read-only filesystem fallback below
    }
  }

  fs.mkdirSync(TMP_DOWNLOAD_DIR, { recursive: true });
  cachedWritableDir = TMP_DOWNLOAD_DIR;
  return TMP_DOWNLOAD_DIR;
}

/**
 * Looks up a stored filename across both `/tmp/visioscript-downloads` and `public/downloads`.
 */
export function findStoredDownloadFile(filename: string): string | null {
  const safeName = path.basename(filename);
  const candidates = [
    path.join(TMP_DOWNLOAD_DIR, safeName),
    path.join(PROJECT_DOWNLOAD_DIR, safeName),
  ];

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  return null;
}

/**
 * Decodes a base64 `data:...` URL to a temporary file inside writable storage.
 */
export function writeDataUrlToTempFile(dataUrl: string, prefix = 'tmp_data'): string | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const ext = mime.includes('mpeg') || mime.includes('mp3')
    ? 'mp3'
    : mime.includes('wav')
      ? 'wav'
      : mime.includes('mp4') || mime.includes('m4a')
        ? 'mp4'
        : mime.includes('ogg')
          ? 'ogg'
          : 'bin';
  const outPath = path.join(
    getWritableDownloadDir(),
    `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`
  );
  fs.writeFileSync(outPath, Buffer.from(match[2], 'base64'));
  return outPath;
}

/**
 * Resolves a local `/api/file?f=...`, `/downloads/...`, `/audio/...`, `data:...` base64 URL,
 * OR downloads an `http(s)://` URL into writable storage.
 */
export async function resolveOrDownloadMediaPath(
  urlOrPath: string,
  localFallbackResolver: (u: string) => string | null,
  fallbackDataUrl?: string
): Promise<string | null> {
  if (urlOrPath && urlOrPath.startsWith('data:')) {
    return writeDataUrlToTempFile(urlOrPath);
  }

  const local = urlOrPath ? localFallbackResolver(urlOrPath) : null;
  if (local && fs.existsSync(local)) return local;

  if (fallbackDataUrl && fallbackDataUrl.startsWith('data:')) {
    return writeDataUrlToTempFile(fallbackDataUrl);
  }

  if (urlOrPath && (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://'))) {
    try {
      const urlClean = urlOrPath.split('?')[0].toLowerCase();
      const ext = urlClean.endsWith('.mp3')
        ? 'mp3'
        : urlClean.endsWith('.wav')
          ? 'wav'
          : urlClean.endsWith('.m4a')
            ? 'm4a'
            : urlClean.endsWith('.mp4')
              ? 'mp4'
              : 'bin';
      const tmpPath = path.join(
        getWritableDownloadDir(),
        `tmp_remote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`
      );
      const res = await fetch(urlOrPath);
      if (!res.ok) return null;
      fs.writeFileSync(tmpPath, Buffer.from(await res.arrayBuffer()));
      return tmpPath;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Optional zero-dependency Vercel Blob upload when `BLOB_READ_WRITE_TOKEN` is configured.
 */
export async function uploadToVercelBlobIfConfigured(
  fileName: string,
  buffer: Buffer,
  contentType: string
): Promise<string | null> {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return null;

  try {
    const res = await fetch(`https://blob.vercel-storage.com/${encodeURIComponent(fileName)}`, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${token}`,
        'x-api-version': '7',
        'content-type': contentType || 'application/octet-stream',
        'x-content-type': contentType || 'application/octet-stream',
      },
      body: new Uint8Array(buffer),
    });
    if (!res.ok) {
      console.warn(`[mediaStorage] Vercel Blob upload returned ${res.status}`);
      return null;
    }
    const data = (await res.json()) as { url?: string };
    return data.url || null;
  } catch (err) {
    console.warn('[mediaStorage] Vercel Blob upload skipped:', err);
    return null;
  }
}
