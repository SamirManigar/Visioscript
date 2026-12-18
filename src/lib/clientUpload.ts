// Client upload helper: prefers direct Vercel Blob client upload (no 4.5MB limit),
// falls back cleanly to 2.8MB chunked /api/upload for local & VPS installs.
import { upload as uploadToVercelBlob } from '@vercel/blob/client';

const CHUNK_SIZE_BYTES = Math.floor(2.8 * 1024 * 1024); // 2.8 MB per request
let cachedBlobConfigured: boolean | null = null;

export async function isVercelBlobConfiguredClient(): Promise<boolean> {
  if (cachedBlobConfigured !== null) return cachedBlobConfigured;
  if (typeof window === 'undefined') return false;
  try {
    const res = await fetch('/api/blob/upload', { method: 'GET' });
    if (!res.ok) {
      cachedBlobConfigured = false;
      return false;
    }
    const data = (await res.json()) as { configured?: boolean };
    cachedBlobConfigured = Boolean(data.configured);
    return cachedBlobConfigured;
  } catch {
    cachedBlobConfigured = false;
    return false;
  }
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export async function uploadMediaFile(
  file: File,
  options: { localOnly?: boolean } = {}
): Promise<{ url: string; localUrl: string; source?: string; ephemeralWarning?: boolean }> {
  // 1. If Vercel Blob is configured, upload straight from browser to Vercel Blob CDN (unlimited size, cross-instance!)
  const hasBlob = await isVercelBlobConfiguredClient();
  if (hasBlob) {
    try {
      const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const blob = await uploadToVercelBlob(safeName, file, {
        access: 'public',
        handleUploadUrl: '/api/blob/upload',
        multipart: file.size > 4 * 1024 * 1024,
      });
      return { url: blob.url, localUrl: blob.url, source: 'vercel-blob', ephemeralWarning: false };
    } catch (blobErr) {
      console.warn('Direct Vercel Blob upload failed, falling back to /api/upload:', blobErr);
    }
  }

  const localOnly = options.localOnly ?? true;
  const endpoint = localOnly ? '/api/upload?localOnly=1' : '/api/upload';

  if (file.size <= CHUNK_SIZE_BYTES) {
    const form = new FormData();
    form.append('file', file);
    if (localOnly) form.append('localOnly', '1');
    const res = await fetch(endpoint, { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || data.details || `Upload failed (${res.status}) for ${file.name}`);
    }
    return {
      url: data.url || data.localUrl,
      localUrl: data.localUrl || data.url,
      source: data.source,
      ephemeralWarning: Boolean(data.ephemeralWarning),
    };
  }

  // 2. Chunked upload for files > 2.8 MB
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE_BYTES);
  const uploadId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  let finalData: {
    url?: string;
    localUrl?: string;
    source?: string;
    ephemeralWarning?: boolean;
    error?: string;
    details?: string;
  } = {};

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    const start = chunkIndex * CHUNK_SIZE_BYTES;
    const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
    const slice = file.slice(start, end);

    const form = new FormData();
    form.append('file', slice, file.name);
    form.append('uploadId', uploadId);
    form.append('chunkIndex', String(chunkIndex));
    form.append('totalChunks', String(totalChunks));
    form.append('fileName', file.name);
    form.append('mimeType', file.type || 'application/octet-stream');
    if (localOnly) form.append('localOnly', '1');

    const res = await fetch(endpoint, { method: 'POST', body: form });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(
        errBody.error ||
          errBody.details ||
          `Chunk ${chunkIndex + 1}/${totalChunks} failed (${res.status}) for ${file.name}`
      );
    }
    finalData = await res.json();
  }

  const finalUrl = finalData.localUrl || finalData.url;
  if (!finalUrl) {
    throw new Error(`Upload completed without URL for ${file.name}`);
  }
  return {
    url: finalData.url || finalUrl,
    localUrl: finalUrl,
    source: finalData.source,
    ephemeralWarning: Boolean(finalData.ephemeralWarning),
  };
}
