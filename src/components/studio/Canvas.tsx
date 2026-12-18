import { useState, useRef } from 'react';
import { UploadCloud, RotateCcw, Smartphone, Tv, ZoomIn, ZoomOut, Play } from 'lucide-react';
import { RemotionPlayer } from '@/components/editor/RemotionPlayer';
import { SyncedAudioPlayer } from '@/components/editor/SyncedAudioPlayer';
import { useTimelineStore } from '@/core/stores/useTimelineStore';
import { triggerPauseOnGesture, triggerPlayOnGesture } from '@/core/utils/audioController';

interface CanvasProps {
  isProcessing: boolean;
  progress: number;
}

export const Canvas = ({ isProcessing, progress }: CanvasProps) => {
  const {
    originalVideoUrl,
    clips,
    aspectRatio,
    setAspectRatio,
    isPlaying,
    setIsPlaying,
    currentTime,
    duration,
    isMuted,
    volume,
  } = useTimelineStore();
  const hasMedia = !!originalVideoUrl || (Array.isArray(clips) && clips.length > 0);
  const containerRef = useRef<HTMLDivElement>(null);

  const [zoom, setZoom] = useState(1);

  const handleCanvasPlayToggle = () => {
    if (!hasMedia || isProcessing) return;
    const next = !isPlaying;
    if (next) {
      const startAt = currentTime >= duration ? 0 : currentTime;
      triggerPlayOnGesture(startAt, isMuted, isMuted, volume);
    } else {
      triggerPauseOnGesture();
    }
    setIsPlaying(next);
  };

  return (
    <div
      ref={containerRef}
      className="flex-1 min-h-0 bg-[#090A0E] p-2.5 sm:p-5 flex flex-col items-center justify-center relative overflow-hidden"
    >
      {/* Compact Top Controls */}
      <div className="absolute top-2.5 right-2.5 sm:top-4 sm:right-4 z-40 flex items-center gap-2 select-none">
        <div className="flex items-center bg-[#14161D]/90 p-0.5 rounded-xl border border-white/10 backdrop-blur-md">
          <button
            onClick={() => setAspectRatio('16:9')}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
              aspectRatio === '16:9'
                ? 'bg-amber-400 text-black'
                : 'text-gray-400 hover:text-white'
            }`}
            title="16:9 Landscape"
          >
            <Tv className="w-3 h-3" />
            <span>16:9</span>
          </button>
          <button
            onClick={() => setAspectRatio('9:16')}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
              aspectRatio === '9:16'
                ? 'bg-amber-400 text-black'
                : 'text-gray-400 hover:text-white'
            }`}
            title="9:16 Vertical"
          >
            <Smartphone className="w-3 h-3" />
            <span>9:16</span>
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-0.5 bg-[#14161D]/90 p-0.5 rounded-xl border border-white/10 backdrop-blur-md">
          <button
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(2))))}
            className="p-1.5 hover:bg-white/10 rounded-lg text-gray-300"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] text-gray-300 font-mono px-1.5">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(2))))}
            className="p-1.5 hover:bg-white/10 rounded-lg text-gray-300"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {zoom !== 1 && (
            <button
              onClick={() => setZoom(1)}
              className="p-1.5 hover:bg-white/10 rounded-lg text-gray-300"
              title="Reset Zoom"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {!hasMedia ? (
        <div className="text-center text-gray-500 select-none px-4">
          <div className="w-12 h-12 bg-[#14161D] rounded-full flex items-center justify-center mx-auto mb-3 border border-white/10">
            <UploadCloud className="w-6 h-6 text-gray-400" />
          </div>
          <p className="text-xs sm:text-sm">Import a video in Media to preview</p>
        </div>
      ) : (
        <div
          className="flex items-center justify-center w-full h-full transition-transform duration-150"
          style={{ transform: `scale(${zoom})` }}
        >
          <div
            onClick={handleCanvasPlayToggle}
            role="button"
            tabIndex={0}
            aria-label={isPlaying ? 'Pause video preview' : 'Play video preview'}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCanvasPlayToggle();
            }}
            className={`${
              aspectRatio === '9:16'
                ? 'h-full max-h-[42vh] md:max-h-[56vh] aspect-[9/16] ring-1 ring-amber-400/35 rounded-2xl'
                : 'w-full max-w-[94vw] md:max-w-[740px] max-h-[42vh] md:max-h-[54vh] aspect-video ring-1 ring-white/15 rounded-xl'
            } shadow-2xl shadow-black overflow-hidden relative bg-black cursor-pointer group`}
          >
            <div className="w-full h-full pointer-events-none">
              <RemotionPlayer />
            </div>
            <SyncedAudioPlayer />

            {/* Subtle Tap-to-Play Overlay when paused */}
            {!isPlaying && !isProcessing && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/15 opacity-0 group-hover:opacity-100 sm:opacity-100 transition-opacity pointer-events-none">
                <div className="w-11 h-11 rounded-full bg-black/55 border border-white/20 backdrop-blur-md flex items-center justify-center text-white shadow-lg">
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                </div>
              </div>
            )}

            {isProcessing && (
              <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center z-50 backdrop-blur-sm">
                <p className="text-white text-xs font-medium animate-pulse mb-2">Processing...</p>
                <div className="w-40 h-1 bg-gray-800 rounded-full overflow-hidden">
                  <div className="h-full bg-amber-400 transition-all duration-300" style={{ width: `${progress}%` }} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
