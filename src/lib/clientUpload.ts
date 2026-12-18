// Client upload helper with automatic 2.8MB chunking (bypasses Vercel's 4.5MB serverless payload cap)

const CHUNK_SIZE_BYTES = Math.floor(2.8 * 1024 * 1024); // 2.8 MB per request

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
): Promise<{ url: string; localUrl: string }> {
  const localOnly = options.localOnly ?? true;
  const endpoint = localOnly ? '/api/upload?localOnly=1' : '/api/upload';

  if (file.size <= CHUNK_SIZE_BYTES) {
    const form = new FormData();
    form.append('file', file);
    if (localOnly) form.append('localOnly', '1');
    const res = await fetch(endpoint, { method: 'POST', body: form });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || errBody.details || `Upload failed (${res.status}) for ${file.name}`);
    }
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || data.details || `Upload failed (${res.status}) for ${file.name}`);
    }
    return { url: data.url || data.localUrl, localUrl: data.localUrl || data.url };
  }

  // Chunked upload for files > 2.8 MB (e.g. high-bitrate MP3s & long 9:16 videos)
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE_BYTES);
  const uploadId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  let finalData: { url?: string; localUrl?: string; error?: string; details?: string } = {};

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
  return { url: finalData.url || finalUrl, localUrl: finalUrl };
}
