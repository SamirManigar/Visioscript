import { NextResponse } from 'next/server';
import { google } from 'googleapis';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import {
  getWritableDownloadDir,
  isVercelOrServerless,
  uploadToVercelBlobIfConfigured,
} from '@/lib/mediaStorage';

export async function POST(req: Request) {
  try {
    const url = new URL(req.url);
    const localOnlyQuery = url.searchParams.get('localOnly') === '1';

    const formData = await req.formData();
    const file = formData.get('file') as File;
    const localOnlyField = formData.get('localOnly') === 'true' || formData.get('localOnly') === '1';
    const localOnly = localOnlyQuery || localOnlyField;

    if (!file) {
      return NextResponse.json({ error: 'No file found' }, { status: 400 });
    }

    const downloadDir = getWritableDownloadDir();
    const chunkIndexRaw = formData.get('chunkIndex');
    const totalChunksRaw = formData.get('totalChunks');
    const uploadIdRaw = formData.get('uploadId');
    const origNameRaw = (formData.get('fileName') as string) || file.name || 'uploaded_video.mp4';
    const mimeType = (formData.get('mimeType') as string) || file.type || 'application/octet-stream';

    let buffer: Buffer;

    if (chunkIndexRaw !== null && totalChunksRaw !== null && uploadIdRaw) {
      const chunkIndex = Number(chunkIndexRaw);
      const totalChunks = Number(totalChunksRaw);
      const uploadId = String(uploadIdRaw).replace(/[^a-zA-Z0-9_-]/g, '');
      const partPath = path.join(downloadDir, `chunk_${uploadId}_${chunkIndex}.part`);
      fs.writeFileSync(partPath, Buffer.from(await file.arrayBuffer()));

      if (chunkIndex < totalChunks - 1) {
        return NextResponse.json({ ok: true, chunkIndex, totalChunks });
      }

      // Assemble all chunks in order on the final chunk
      const chunks: Buffer[] = [];
      for (let i = 0; i < totalChunks; i++) {
        const p = path.join(downloadDir, `chunk_${uploadId}_${i}.part`);
        if (!fs.existsSync(p)) {
          return NextResponse.json(
            { error: `Missing upload chunk ${i + 1}/${totalChunks}. Please retry upload.` },
            { status: 409 }
          );
        }
        chunks.push(fs.readFileSync(p));
      }
      buffer = Buffer.concat(chunks);
      for (let i = 0; i < totalChunks; i++) {
        const p = path.join(downloadDir, `chunk_${uploadId}_${i}.part`);
        try {
          fs.unlinkSync(p);
        } catch {
          // ignore
        }
      }
    } else {
      buffer = Buffer.from(await file.arrayBuffer());
    }

    // 1. Always save locally first (uses /tmp on Vercel serverless, public/downloads locally)
    const safeName = `${Date.now()}_${path.basename(origNameRaw).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const localFilePath = path.join(downloadDir, safeName);
    fs.writeFileSync(localFilePath, buffer);
    const localUrl = `/api/file?f=${safeName}`;

    // If running on serverless with Vercel Blob configured, persist to durable Blob storage
    const blobUrl = await uploadToVercelBlobIfConfigured(safeName, buffer, mimeType);
    if (blobUrl) {
      return NextResponse.json({
        url: blobUrl,
        localUrl: blobUrl,
        source: 'vercel-blob',
        fileName: origNameRaw,
        size: buffer.length,
      });
    }

    if (localOnly) {
      return NextResponse.json({
        url: localUrl,
        localUrl,
        source: 'local',
        ephemeralWarning: isVercelOrServerless(),
        fileName: origNameRaw,
        size: buffer.length,
      });
    }

    // 2. Attempt Google Drive upload if OAuth credentials are present
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
    const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID;

    if (clientId && clientSecret && refreshToken && folderId) {
      try {
        const auth = new google.auth.OAuth2(clientId, clientSecret);
        auth.setCredentials({ refresh_token: refreshToken });
        const drive = google.drive({ version: 'v3', auth });

        const stream = new Readable();
        stream.push(buffer);
        stream.push(null);

        const response = await drive.files.create({
          requestBody: {
            name: file.name,
            parents: [folderId],
          },
          media: {
            mimeType: file.type || 'video/mp4',
            body: stream,
          },
          fields: 'id',
        });

        if (response.data.id) {
          await drive.permissions.create({
            fileId: response.data.id,
            requestBody: {
              role: 'reader',
              type: 'anyone',
            },
          }).catch(() => {});

          return NextResponse.json({
            url: `https://drive.google.com/uc?export=view&id=${response.data.id}`,
            localUrl,
            source: 'drive',
          });
        }
      } catch (driveErr: unknown) {
        const msg = driveErr instanceof Error ? driveErr.message : 'OAuth error';
        console.warn(`⚠️ Google Drive upload failed (${msg}). Using local storage fallback.`);
      }
    }

    // Return the local streamable URL
    return NextResponse.json({
      url: localUrl,
      source: 'local',
    });

  } catch (error: unknown) {
    const details = error instanceof Error ? error.message : 'Unknown upload error';
    console.error('Upload Error:', error);
    return NextResponse.json({ error: 'Upload Failed', details }, { status: 500 });
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
  });
}