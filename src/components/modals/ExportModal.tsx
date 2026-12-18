'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Download,
  Loader2,
  CheckCircle2,
  Sparkles,
  AlertCircle,
  Smartphone,
  Monitor,
  Music,
  ShieldCheck,
  Gauge
} from 'lucide-react';
import { useTimelineStore } from '@/core/stores/useTimelineStore';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
}

export const ExportModal: React.FC<ExportModalProps> = ({ isOpen, onClose, projectId }) => {
  const {
    originalVideoUrl,
    clips,
    enableAntiCopyright: storeAntiCopyright,
    aspectRatio: storeAspectRatio,
    setAspectRatio,
    name,
    duration,
  } = useTimelineStore();

  const [aspectRatio, setLocalAspectRatio] = useState<'16:9' | '9:16'>(storeAspectRatio || '16:9');

  useEffect(() => {
    if (isOpen && storeAspectRatio) {
      setLocalAspectRatio(storeAspectRatio);
    }
  }, [isOpen, storeAspectRatio]);
  const [resolution, setResolution] = useState<'720p' | '1080p' | '4k'>('1080p');
  const [fps, setFps] = useState<30 | 60>(30);
  const [quality, setQuality] = useState<'fast' | 'balanced' | 'high'>('balanced');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname;
      if (host !== 'localhost' && host !== '127.0.0.1') {
        setResolution('720p');
      }
    }
  }, []);
  const [includeBgm, setIncludeBgm] = useState<boolean>(true);
  const [enableShield, setEnableShield] = useState<boolean>(storeAntiCopyright ?? true);
  const [burnCaptions, setBurnCaptions] = useState<boolean>(true);

  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const hasSequence = Array.isArray(clips) && clips.length > 0;
  const hasMedia = hasSequence || !!originalVideoUrl;

  const handleStartExport = async (override?: {
    resolution?: '720p' | '1080p' | '4k';
    quality?: 'fast' | 'balanced' | 'high';
  }) => {
    const activeResolution = override?.resolution ?? resolution;
    const activeQuality = override?.quality ?? quality;
    if (override?.resolution) setResolution(override.resolution);
    if (override?.quality) setQuality(override.quality);

    if (!hasMedia) {
      setError('Please add video clips to your timeline before exporting.');
      return;
    }

    setIsExporting(true);
    setProgress(10);
    setStatusMessage('Preparing project timeline...');
    setError(null);
    setDownloadUrl(null);

    // Simulated progress timer while FFmpeg compiles on server
    const progressTimer = setInterval(() => {
      setProgress((prev) => {
        if (prev < 85) return prev + Math.floor(Math.random() * 8 + 3);
        if (prev < 95) return prev + 1;
        return prev;
      });
    }, 1200);

    const store = useTimelineStore.getState();
    const currentClips = store.clips || [];
    const currentCaptions = store.captions || [];
    const currentDefaultCaptionStyle = store.defaultCaptionStyle;
    const currentOriginalVideoUrl = store.originalVideoUrl;
    const currentAudioUrl = store.audioUrl;
    const currentBgmUrl = store.bgmUrl;
    const currentBgmVolume = store.bgmVolume;
    const currentReelTemplate = store.reelTemplate;
    const currentName = store.name;
    const hasCurrentSequence = Array.isArray(currentClips) && currentClips.length > 0;

    try {
      setStatusMessage(
        currentReelTemplate?.enabled
          ? 'Rendering Editorial Reel with word-highlight captions & overlays...'
          : hasCurrentSequence
            ? `Encoding & stitching ${currentClips.length} sequence clips with rank badges...`
            : 'Rendering high-definition video...'
      );

      const resolvedBgmUrl = includeBgm
        ? currentBgmUrl || (currentReelTemplate?.enabled ? null : '/audio/bgm-viral.wav')
        : null;

      const response = await fetch('/api/video/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          name: currentName || name || 'visioscript_export',
          clips: hasCurrentSequence ? currentClips : undefined,
          videoUrl: !hasCurrentSequence ? currentOriginalVideoUrl : undefined,
          audioUrl: currentAudioUrl || undefined,
          audioTrimStart: store.audioTrimStart ?? 0,
          audioTrimEnd: store.audioTrimEnd ?? null,
          captions: burnCaptions ? currentCaptions : [],
          defaultCaptionStyle: currentDefaultCaptionStyle,
          reelTemplate: currentReelTemplate,
          bgmUrl: resolvedBgmUrl,
          bgmTrimStart: store.bgmTrimStart ?? 0,
          bgmTrimEnd: store.bgmTrimEnd ?? null,
          bgmVolume: currentBgmVolume ?? 0.12,
          aspectRatio,
          resolution: activeResolution,
          fps,
          quality: activeQuality,
          enableAntiCopyright: enableShield,
        }),
      });

      clearInterval(progressTimer);

      if (!response.ok) {
        if (response.status === 504 || response.status === 502) {
          throw new Error(
            'Cloud render timed out (504). Serverless containers have a short render window — click "Retry at 720p Fast" below for rapid rendering.'
          );
        }
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Export failed with status ${response.status}`);
      }

      const result = await response.json();
      setProgress(100);
      setStatusMessage('Export finished!');
      setDownloadUrl(result.downloadUrl);

      // Trigger automatic file download
      const a = document.createElement('a');
      a.href = result.downloadUrl;
      a.download = result.fileName || `visioscript_export_${aspectRatio.replace(':', 'x')}_${activeResolution}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

    } catch (err: unknown) {
      const errorObj = err as { message?: string };
      clearInterval(progressTimer);
      console.error('Export Error:', err);
      setError(errorObj?.message || 'Failed to export video. Please try again.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto">
      <div className="bg-[#111318] border border-white/10 rounded-t-2xl sm:rounded-2xl w-full max-w-lg p-5 sm:p-6 shadow-2xl text-white max-h-[92vh] overflow-y-auto modern-scrollbar">

        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[#222]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-purple-500/10 border border-purple-500/30 flex items-center justify-center text-purple-400">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Export Timeline Video</h3>
              <p className="text-[11px] text-gray-400 font-mono">
                {hasSequence ? `${clips.length} Clips Sequence` : 'Single Master Track'} • {duration.toFixed(1)}s
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isExporting}
            className="text-gray-400 hover:text-white transition disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="py-5 space-y-4">
          {error && (
            <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl space-y-2 text-red-300 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
                <span>{error}</span>
              </div>
              {!isExporting && (resolution !== '720p' || quality !== 'fast') && (
                <button
                  type="button"
                  onClick={() => handleStartExport({ resolution: '720p', quality: 'fast' })}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold text-[11px] transition"
                >
                  Retry at 720p Fast
                </button>
              )}
            </div>
          )}

          {downloadUrl && (
            <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center gap-3 text-emerald-300 text-xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="flex-1">
                <p className="font-bold">Export Complete!</p>
                <p className="text-[11px] text-emerald-400/80">Your video has downloaded. You can also re-download below.</p>
              </div>
              <a
                href={downloadUrl}
                download
                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[11px] font-bold"
              >
                Save
              </a>
            </div>
          )}

          {/* Aspect Ratio Setting */}
          <div>
            <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-2">
              Aspect Ratio Format
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setLocalAspectRatio('16:9');
                  setAspectRatio('16:9');
                }}
                disabled={isExporting}
                className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition ${
                  aspectRatio === '16:9'
                    ? 'bg-purple-600/20 border-purple-500 text-white shadow-sm'
                    : 'bg-[#1a1a1a] border-gray-800 text-gray-400 hover:bg-[#202020]'
                }`}
              >
                <Monitor className={`w-4 h-4 ${aspectRatio === '16:9' ? 'text-purple-400' : 'text-gray-500'}`} />
                <div>
                  <div className="text-xs font-bold">16:9 Landscape</div>
                  <div className="text-[10px] text-gray-400">YouTube, Desktop, TV</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setLocalAspectRatio('9:16');
                  setAspectRatio('9:16');
                }}
                disabled={isExporting}
                className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition ${
                  aspectRatio === '9:16'
                    ? 'bg-pink-600/20 border-pink-500 text-white shadow-sm'
                    : 'bg-[#1a1a1a] border-gray-800 text-gray-400 hover:bg-[#202020]'
                }`}
              >
                <Smartphone className={`w-4 h-4 ${aspectRatio === '9:16' ? 'text-pink-400' : 'text-gray-500'}`} />
                <div>
                  <div className="text-xs font-bold">9:16 Vertical</div>
                  <div className="text-[10px] text-gray-400">TikTok, Shorts, Reels</div>
                </div>
              </button>
            </div>
          </div>

          {/* Resolution & FPS Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                Resolution
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['720p', '1080p', '4k'] as const).map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => setResolution(res)}
                    disabled={isExporting}
                    className={`py-1.5 px-2 rounded-lg border text-center text-xs font-semibold uppercase transition ${
                      resolution === res
                        ? 'bg-purple-600/20 border-purple-500 text-purple-300'
                        : 'bg-[#1a1a1a] border-gray-800 text-gray-400 hover:bg-[#222]'
                    }`}
                  >
                    {res}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                Frame Rate
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {([30, 60] as const).map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setFps(rate)}
                    disabled={isExporting}
                    className={`py-1.5 px-2 rounded-lg border text-center text-xs font-semibold transition ${
                      fps === rate
                        ? 'bg-purple-600/20 border-purple-500 text-purple-300'
                        : 'bg-[#1a1a1a] border-gray-800 text-gray-400 hover:bg-[#222]'
                    }`}
                  >
                    {rate} FPS
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Quality Presets */}
          <div>
            <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5 flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-purple-400" />
              Encoding Bitrate Preset
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'fast' as const, label: 'Fast Render', sub: 'CRF 26' },
                { id: 'balanced' as const, label: 'Balanced', sub: 'CRF 22 (Rec)' },
                { id: 'high' as const, label: 'Crisp / High', sub: 'CRF 18 Master' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setQuality(p.id)}
                  disabled={isExporting}
                  className={`p-2 rounded-xl border text-center transition ${
                    quality === p.id
                      ? 'bg-purple-600/20 border-purple-500 text-purple-300'
                      : 'bg-[#1a1a1a] border-gray-800 text-gray-400 hover:bg-[#222]'
                  }`}
                >
                  <div className="text-xs font-bold">{p.label}</div>
                  <div className="text-[10px] text-gray-500">{p.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Audio & Anti-Copyright Toggles */}
          <div className="space-y-2 pt-1">
            <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">
              Audio & Protections
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIncludeBgm(!includeBgm)}
                disabled={isExporting}
                className={`p-2.5 rounded-xl border flex items-center justify-between text-left transition ${
                  includeBgm
                    ? 'bg-blue-500/10 border-blue-500/40 text-blue-300'
                    : 'bg-[#1a1a1a] border-gray-800 text-gray-500'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Music className="w-3.5 h-3.5" />
                  <span className="text-xs font-medium">BGM Soundtrack</span>
                </div>
                <span className="text-[10px] font-bold uppercase">{includeBgm ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => setEnableShield(!enableShield)}
                disabled={isExporting}
                className={`p-2.5 rounded-xl border flex items-center justify-between text-left transition ${
                  enableShield
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#1a1a1a] border-gray-800 text-gray-500'
                }`}
              >
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span className="text-xs font-medium">Anti-Reuse Shield</span>
                </div>
                <span className="text-[10px] font-bold uppercase">{enableShield ? 'ON' : 'OFF'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setBurnCaptions(!burnCaptions)}
              disabled={isExporting}
              className={`w-full p-2.5 rounded-xl border flex items-center justify-between text-left transition ${
                burnCaptions
                  ? 'bg-purple-500/10 border-purple-500/40 text-purple-300'
                  : 'bg-[#1a1a1a] border-gray-800 text-gray-500'
              }`}
            >
              <div className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5" />
                <span className="text-xs font-medium">Burn Captions & Rank Badges into Video</span>
              </div>
              <span className="text-[10px] font-bold uppercase">{burnCaptions ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          {/* Progress Indicator */}
          {isExporting && (
            <div className="space-y-2 pt-2">
              <div className="flex justify-between text-xs text-gray-400">
                <span className="flex items-center gap-2 font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-400" />
                  {statusMessage || 'Rendering video...'}
                </span>
                <span className="font-mono font-bold text-purple-300">{progress}%</span>
              </div>
              <div className="w-full h-2 bg-[#222] rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-purple-500 via-pink-500 to-indigo-500 transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex gap-2.5 pt-3 border-t border-[#222]">
          <button
            onClick={onClose}
            disabled={isExporting}
            className="flex-1 py-2.5 bg-[#202020] hover:bg-[#282828] text-gray-300 rounded-xl text-xs font-semibold transition disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={() => handleStartExport()}
            disabled={isExporting || !hasMedia}
            className="flex-1 py-2.5 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-lg shadow-purple-900/20"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Exporting...
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                Export {resolution.toUpperCase()} MP4
              </>
            )}
          </button>
        </div>

      </div>
    </div>
  );
};
