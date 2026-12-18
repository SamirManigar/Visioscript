/**
 * Frame Extractor for Video Analysis
 * Extracts frames from video files in the browser using HTML5 Canvas
 * Perfect for sending to vision models like Llama 4 Maverick
 */

export interface ExtractFramesOptions {
    frameCount?: number;        // Number of frames to extract (ignored if frameInterval is set)
    frameInterval?: number;     // Extract 1 frame every X seconds (e.g., 5 = every 5 seconds)
    maxFrames?: number;         // Maximum frames to extract (default: 20, prevents huge payloads)
    width?: number;              // Frame width (default: 512)
    height?: number;             // Frame height (default: 288)
    quality?: number;            // JPEG quality 0-1 (default: 0.7)
    format?: 'jpeg' | 'png';     // Output format (default: 'jpeg')
}

/**
 * Extract frames from a video file at equal intervals
 * @param videoFile - The video file to extract frames from
 * @param options - Configuration options for extraction
 * @returns Array of base64-encoded data URLs
 */
export async function extractFramesFromVideo(
    videoFile: File,
    options: ExtractFramesOptions = {}
): Promise<string[]> {
    const {
        frameCount,
        frameInterval,
        maxFrames = 20,
        width = 512,
        height = 288,
        quality = 0.7,
        format = 'jpeg'
    } = options;

    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        const objUrlRef = URL.createObjectURL(videoFile);
        video.src = objUrlRef;
        video.muted = true;
        video.playsInline = true;
        video.preload = 'metadata';

        const releaseVideo = () => {
            video.pause();
            video.removeAttribute('src');
            video.load();
            video.remove();
            URL.revokeObjectURL(objUrlRef);
        };

        // Timeout after 30 seconds
        const timeout = setTimeout(() => {
            releaseVideo();
            reject(new Error('Frame extraction timed out after 30 seconds'));
        }, 30000);

        video.onloadedmetadata = async () => {
            try {
                const frames: string[] = [];
                const duration = video.duration;

                if (!duration || !isFinite(duration)) {
                    throw new Error('Invalid video duration');
                }

                // Calculate number of frames to extract
                let numFrames: number;
                let extractionMethod: string;

                if (frameInterval) {
                    // Time-based: 1 frame every X seconds
                    numFrames = Math.ceil(duration / frameInterval);
                    numFrames = Math.min(numFrames, maxFrames); // Respect maxFrames limit
                    extractionMethod = `every ${frameInterval}s`;
                } else {
                    // Fixed count
                    numFrames = frameCount || 4;
                    extractionMethod = 'evenly distributed';
                }

                console.log(`📹 Extracting ${numFrames} frames (${extractionMethod}) from ${duration.toFixed(1)}s video`);

                // Generate timestamps for frame extraction
                const timestamps: number[] = [];

                if (frameInterval) {
                    // Extract at regular intervals: 0s, 5s, 10s, 15s, etc.
                    for (let t = 0; t < duration && timestamps.length < numFrames; t += frameInterval) {
                        timestamps.push(t);
                    }
                } else {
                    // Evenly distribute frames, skipping first and last second
                    const interval = duration / (numFrames + 1);
                    for (let i = 1; i <= numFrames; i++) {
                        timestamps.push(i * interval);
                    }
                }

                // Extract frames at calculated timestamps
                for (let i = 0; i < timestamps.length; i++) {
                    const timestamp = timestamps[i];

                    // Seek to timestamp
                    video.currentTime = timestamp;

                    // Wait for seek to complete
                    await new Promise<void>((seekResolve) => {
                        video.onseeked = () => seekResolve();
                    });

                    // Create canvas and capture frame
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');

                    if (!ctx) {
                        throw new Error('Failed to get canvas context');
                    }
                    // Draw video frame to canvas
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

                    // Convert to data URL
                    const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
                    const dataUrl = canvas.toDataURL(mimeType, quality);

                    frames.push(dataUrl);
                    console.log(`✅ Extracted frame ${i + 1}/${timestamps.length} at ${timestamp.toFixed(1)}s`);
                }

                clearTimeout(timeout);
                releaseVideo();

                console.log(`✅ Successfully extracted ${frames.length} frames`);
                resolve(frames);

            } catch (error) {
                clearTimeout(timeout);
                releaseVideo();
                reject(error);
            }
        };

        video.onerror = () => {
            clearTimeout(timeout);
            releaseVideo();
            reject(new Error('Failed to load video for frame extraction'));
        };

        video.load();
    });
}

/**
 * Get total size of frames in bytes (for debugging)
 */
export function getFramesTotalSize(frames: string[]): number {
    return frames.reduce((total, frame) => {
        // Remove data URL prefix and calculate base64 size
        const base64 = frame.split(',')[1] || '';
        return total + (base64.length * 3) / 4; // Approximate decoded size
    }, 0);
}

/**
 * Format frame size for display
 */
export function formatFrameSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function extractTimestampedFrames(
    videoFile: File,
    count: number = 4,
    width: number = 320,
    height: number = 180
): Promise<Array<{ time: number; dataUrl: string }>> {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        const objUrl = URL.createObjectURL(videoFile);
        video.src = objUrl;
        video.muted = true;
        video.playsInline = true;
        video.preload = 'metadata';

        const cleanup = () => {
            video.pause();
            video.removeAttribute('src');
            video.load();
            video.remove();
            URL.revokeObjectURL(objUrl);
        };

        const timeout = setTimeout(() => {
            cleanup();
            reject(new Error('Timestamped frame extraction timed out'));
        }, 25000);

        video.onloadedmetadata = async () => {
            try {
                const dur = video.duration;
                if (!dur || !isFinite(dur)) throw new Error('Invalid video duration');

                const num = Math.max(2, Math.min(6, count));
                const timestamps: number[] = [];
                for (let i = 0; i < num; i++) {
                    const t = num === 1 ? dur * 0.5 : 0.25 + (i / (num - 1)) * Math.max(0.2, dur - 0.5);
                    timestamps.push(Number(Math.min(dur - 0.05, Math.max(0, t)).toFixed(2)));
                }

                const out: Array<{ time: number; dataUrl: string }> = [];
                for (const t of timestamps) {
                    video.currentTime = t;
                    await new Promise<void>((res) => {
                        video.onseeked = () => res();
                    });
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                        ctx.drawImage(video, 0, 0, width, height);
                        out.push({ time: t, dataUrl: canvas.toDataURL('image/jpeg', 0.58) });
                    }
                }

                clearTimeout(timeout);
                cleanup();
                resolve(out);
            } catch (e) {
                clearTimeout(timeout);
                cleanup();
                reject(e);
            }
        };

        video.onerror = () => {
            clearTimeout(timeout);
            cleanup();
            reject(new Error('Failed to load video for frame extraction'));
        };

        video.load();
    });
}
