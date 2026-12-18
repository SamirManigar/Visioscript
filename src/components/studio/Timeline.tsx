// src/components/studio/Timeline.tsx - FULL NLE MULTI-CLIP, TRIM, SPLIT, DRAG-DROP & BGM SYNC
'use client';

import { useRef, useEffect, useState, useMemo } from 'react';
import {
  Video as VideoIcon,
  Music,
  Loader2,
  Flame,
  Zap,
  Sparkles,
  Scissors,
  Trash2,
  Copy,
  ArrowLeft,
  ArrowRight,
  Undo2,
  Redo2,
  GripVertical,
} from 'lucide-react';
import { useTimelineStore } from '@/core/stores/useTimelineStore';
import { formatTime } from '@/core/utils/time';
import { generateVideoThumbnails } from '@/core/utils/media';
import {
  REEL_XFADE_SEC,
  getClipTimelineRanges,
  getEffectiveClipsDuration,
} from '@/core/utils/timelineMath';
import {
  triggerPauseOnGesture,
  triggerPlayOnGesture,
  unlockAudioOnGesture,
} from '@/core/utils/audioController';

export const Timeline = () => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const timelineContentRef = useRef<HTMLDivElement>(null);

  const {
    originalVideoUrl,
    clips,
    audioUrl,
    audioTrimStart,
    audioTrimEnd,
    setAudioTrim,
    bgmUrl,
    bgmDuration,
    bgmTrimStart,
    bgmTrimEnd,
    setBgmTrim,
    bgmVolume,
    captions,
    duration,
    zoomLevel,
    setZoomLevel,
    isPlaying,
    isMuted,
    setIsPlaying,
    setCurrentTime,
    currentTime,
    audioDuration,
    bufferState,
    playbackSpeed,
    setPlaybackSpeed,
    reelTemplate,
    selectedClipId,
    selectedCaptionIndex,
    setSelectedClipId,
    setSelectedCaptionIndex,
    pushHistory,
    undo,
    redo,
    canUndo,
    canRedo,
    updateClip,
    removeClip,
    duplicateClip,
    reorderClips,
    splitClipAtTime,
    addClipToTimeline,
    alignClipsToVoiceover,
    updateCaption,
    removeCaption,
    splitCaption,
  } = useTimelineStore();

  const [isDraggingPlayhead, setIsDraggingPlayhead] = useState(false);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [isLoadingThumbnails, setIsLoadingThumbnails] = useState(false);
  const [hoveredTime, setHoveredTime] = useState<number | null>(null);
  const [dragClipIdx, setDragClipIdx] = useState<number | null>(null);
  const [dropSlotIdx, setDropSlotIdx] = useState<number | null>(null);
  const [trimToast, setTrimToast] = useState<string | null>(null);

  const START_PADDING = 36;
  const END_PADDING = 240;

  const hasClips = Array.isArray(clips) && clips.length > 0;
  const xfade = reelTemplate?.enabled ? REEL_XFADE_SEC : 0;

  const clipsTotalDuration = useMemo(() => {
    if (!hasClips) return 0;
    return getEffectiveClipsDuration(clips, xfade);
  }, [hasClips, clips, xfade]);

  const outroDur =
    reelTemplate?.enabled && reelTemplate?.outroEnabled
      ? reelTemplate.outroDuration || 5.0
      : 0;

  const visualAndOutroDuration = (hasClips ? clipsTotalDuration : duration) + (hasClips ? outroDur : 0);

  const contentDuration = Math.max(
    duration,
    visualAndOutroDuration,
    audioDuration || 0,
    captions.length > 0 ? Math.max(...captions.map((c) => c.end)) : 0
  );
  const totalWidth = contentDuration * zoomLevel + START_PADDING + END_PADDING;

  const selectedClipIndex = clips.findIndex((c) => c.id === selectedClipId);
  const selectedClip = selectedClipIndex >= 0 ? clips[selectedClipIndex] : null;

  // ========== KEYBOARD SHORTCUTS ==========
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault();
        redo();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        const next = !isPlaying;
        const vol = useTimelineStore.getState().volume;
        if (next) triggerPlayOnGesture(currentTime, isMuted, isMuted, vol);
        else triggerPauseOnGesture();
        setIsPlaying(next);
        return;
      }

      if (e.key === 's' || e.key === 'S' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b')) {
        e.preventDefault();
        splitClipAtTime(useTimelineStore.getState().currentTime);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipId) {
          e.preventDefault();
          removeClip(selectedClipId);
        } else if (selectedCaptionIndex !== null) {
          e.preventDefault();
          removeCaption(selectedCaptionIndex);
        }
        return;
      }

      if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        const speeds = [0.5, 1.0, 1.25, 1.5, 2.0];
        const idx = speeds.findIndex((s) => Math.abs(s - playbackSpeed) < 0.01);
        setPlaybackSpeed(speeds[(idx + 1) % speeds.length]);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentTime(Math.max(0, currentTime - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentTime(Math.min(contentDuration, currentTime + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setCurrentTime(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setCurrentTime(contentDuration);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isPlaying,
    isMuted,
    currentTime,
    contentDuration,
    playbackSpeed,
    selectedClipId,
    selectedCaptionIndex,
    setPlaybackSpeed,
    setIsPlaying,
    setCurrentTime,
    undo,
    redo,
    splitClipAtTime,
    removeClip,
    removeCaption,
  ]);

  // ========== SINGLE-VIDEO THUMBNAIL GENERATION ==========
  useEffect(() => {
    if (!originalVideoUrl || hasClips) {
      return;
    }

    let cancelled = false;
    const thumbnailCount = Math.min(40, Math.max(10, Math.floor(contentDuration / 2)));

    generateVideoThumbnails(originalVideoUrl, thumbnailCount)
      .then((thumbs) => {
        if (!cancelled) {
          setThumbnails(thumbs);
          setIsLoadingThumbnails(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setThumbnails([]);
          setIsLoadingThumbnails(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [originalVideoUrl, hasClips, contentDuration]);

  // ========== PLAYHEAD VISUAL POSITION & AUTO-SCROLL (DOES NOT FIGHT REMOTION PLAYER CLOCK) ==========
  useEffect(() => {
    let rafId: number;
    const syncPlayhead = () => {
      const state = useTimelineStore.getState();
      const currentPx = state.currentTime * state.zoomLevel + START_PADDING;
      if (playheadRef.current) {
        playheadRef.current.style.transform = `translateX(${currentPx}px)`;
      }

      if (state.isPlaying && viewportRef.current && !isDraggingPlayhead) {
        const viewport = viewportRef.current;
        const viewportWidth = viewport.clientWidth;
        const currentScroll = viewport.scrollLeft;
        const relativePos = currentPx - currentScroll;
        const triggerPoint = viewportWidth * 0.72;
        if (relativePos > triggerPoint) {
          viewport.scrollLeft += (currentPx - triggerPoint - currentScroll) * 0.12;
        }
      }

      rafId = requestAnimationFrame(syncPlayhead);
    };
    rafId = requestAnimationFrame(syncPlayhead);
    return () => cancelAnimationFrame(rafId);
  }, [isDraggingPlayhead]);

  // ========== ZOOM & WHEEL ==========
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = viewport.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const timeAtMouse = (mouseX + viewport.scrollLeft - START_PADDING) / zoomLevel;
        const newZoom = Math.max(10, Math.min(250, zoomLevel * (e.deltaY > 0 ? 0.85 : 1.15)));
        setZoomLevel(newZoom);
        requestAnimationFrame(() => {
          viewport.scrollLeft = timeAtMouse * newZoom + START_PADDING - mouseX;
        });
      }
    };

    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, [zoomLevel, setZoomLevel]);

  // ========== PLAYHEAD SCRUBBING (MOUSE + TOUCH) ==========
  useEffect(() => {
    if (!isDraggingPlayhead) return;

    const computeTimeFromClientX = (clientX: number) => {
      if (!viewportRef.current) return;
      const rect = viewportRef.current.getBoundingClientRect();
      const relativeX = clientX - rect.left + viewportRef.current.scrollLeft;
      const t = Math.max(0, relativeX - START_PADDING) / useTimelineStore.getState().zoomLevel;
      setCurrentTime(Math.max(0, Math.min(contentDuration, t)));
    };

    const onMove = (e: PointerEvent) => computeTimeFromClientX(e.clientX);
    const onUp = () => setIsDraggingPlayhead(false);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isDraggingPlayhead, contentDuration, setCurrentTime]);

  const handleRulerClick = (e: React.MouseEvent) => {
    if (!viewportRef.current) return;
    unlockAudioOnGesture();
    const rect = viewportRef.current.getBoundingClientRect();
    const relativeX = e.clientX - rect.left + viewportRef.current.scrollLeft;
    const t = Math.max(0, relativeX - START_PADDING) / zoomLevel;
    setCurrentTime(Math.max(0, Math.min(contentDuration, t)));
  };

  // ========== EDGE TRIM HANDLER FOR CLIPS ==========
  const startClipEdgeTrim = (
    e: React.PointerEvent,
    clipId: string,
    edge: 'start' | 'end'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const clip = clips.find((c) => c.id === clipId);
    if (!clip) return;

    pushHistory();
    setSelectedClipId(clipId);
    const startX = e.clientX;
    const origStart = clip.start;
    const origEnd = clip.end;
    const maxSourceEnd =
      clip.sourceDuration && clip.sourceDuration > origEnd ? clip.sourceDuration : origEnd + 15;
    const pxPerSec = zoomLevel;

    const onMove = (ev: PointerEvent) => {
      const deltaSec = (ev.clientX - startX) / pxPerSec;
      if (edge === 'start') {
        const nextStart = Number(Math.max(0, Math.min(origEnd - 0.4, origStart + deltaSec)).toFixed(2));
        updateClip(clipId, { start: nextStart }, true);
        setTrimToast(`In: ${nextStart.toFixed(1)}s • Dur: ${(origEnd - nextStart).toFixed(1)}s`);
      } else {
        const nextEnd = Number(Math.max(origStart + 0.4, Math.min(maxSourceEnd, origEnd + deltaSec)).toFixed(2));
        updateClip(clipId, { end: nextEnd }, true);
        setTrimToast(`Out: ${nextEnd.toFixed(1)}s • Dur: ${(nextEnd - origStart).toFixed(1)}s`);
      }
    };

    const onUp = () => {
      setTrimToast(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // ========== VOICEOVER / BGM EDGE TRIM HANDLER ==========
  const startAudioTrackTrim = (
    e: React.PointerEvent,
    track: 'vo' | 'bgm',
    edge: 'start' | 'end'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const st = useTimelineStore.getState();
    const total = track === 'vo' ? st.audioDuration || contentDuration : st.bgmDuration || Math.max(contentDuration, 60);
    const origStart = track === 'vo' ? st.audioTrimStart || 0 : st.bgmTrimStart || 0;
    const origEnd =
      track === 'vo'
        ? st.audioTrimEnd && st.audioTrimEnd > origStart + 0.2
          ? st.audioTrimEnd
          : total
        : st.bgmTrimEnd && st.bgmTrimEnd > origStart + 0.2
          ? st.bgmTrimEnd
          : total;
    const apply = track === 'vo' ? setAudioTrim : setBgmTrim;

    pushHistory();
    const startX = e.clientX;
    const pxPerSec = zoomLevel;

    const onMove = (ev: PointerEvent) => {
      const deltaSec = (ev.clientX - startX) / pxPerSec;
      if (edge === 'start') {
        const nextStart = Number(Math.max(0, Math.min(origEnd - 0.3, origStart + deltaSec)).toFixed(2));
        apply(nextStart, origEnd, true);
        setTrimToast(`${track.toUpperCase()} In: ${nextStart.toFixed(1)}s • Dur: ${(origEnd - nextStart).toFixed(1)}s`);
      } else {
        const nextEnd = Number(Math.max(origStart + 0.3, Math.min(total, origEnd + deltaSec)).toFixed(2));
        apply(origStart, nextEnd, true);
        setTrimToast(`${track.toUpperCase()} Out: ${nextEnd.toFixed(1)}s • Dur: ${(nextEnd - origStart).toFixed(1)}s`);
      }
    };

    const onUp = () => {
      setTrimToast(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // ========== CAPTION DRAG / RESIZE HANDLER ==========
  const startCaptionDrag = (
    e: React.PointerEvent,
    capIndex: number,
    mode: 'move' | 'start' | 'end'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const cap = captions[capIndex];
    if (!cap) return;

    pushHistory();
    setSelectedCaptionIndex(capIndex);
    const startX = e.clientX;
    const origStart = cap.start;
    const origEnd = cap.end;
    const capDur = origEnd - origStart;
    const pxPerSec = zoomLevel;

    const onMove = (ev: PointerEvent) => {
      const deltaSec = (ev.clientX - startX) / pxPerSec;
      if (mode === 'move') {
        const nextStart = Number(Math.max(0, origStart + deltaSec).toFixed(2));
        const nextEnd = Number((nextStart + capDur).toFixed(2));
        updateCaption(capIndex, { start: nextStart, end: nextEnd }, true);
        setTrimToast(`${nextStart.toFixed(1)}s → ${nextEnd.toFixed(1)}s`);
      } else if (mode === 'start') {
        const nextStart = Number(Math.max(0, Math.min(origEnd - 0.25, origStart + deltaSec)).toFixed(2));
        updateCaption(capIndex, { start: nextStart }, true);
        setTrimToast(`Cap In: ${nextStart.toFixed(1)}s`);
      } else {
        const nextEnd = Number(Math.max(origStart + 0.25, origEnd + deltaSec).toFixed(2));
        updateCaption(capIndex, { end: nextEnd }, true);
        setTrimToast(`Cap Out: ${nextEnd.toFixed(1)}s`);
      }
    };

    const onUp = () => {
      setTrimToast(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // ========== TRACK DROP HANDLERS (REORDER CLIPS + DROP FROM MEDIA LIBRARY) ==========
  const handleTrackDrop = (e: React.DragEvent, targetSlot: number) => {
    e.preventDefault();
    e.stopPropagation();
    setDropSlotIdx(null);

    const assetRaw = e.dataTransfer.getData('application/x-visioscript-asset');
    if (assetRaw) {
      try {
        const asset = JSON.parse(assetRaw);
        if (asset?.url) {
          addClipToTimeline(asset, targetSlot);
          return;
        }
      } catch {
        // ignore
      }
    }

    if (dragClipIdx !== null) {
      const target = targetSlot > dragClipIdx ? targetSlot - 1 : targetSlot;
      if (target !== dragClipIdx) {
        reorderClips(dragClipIdx, Math.max(0, Math.min(clips.length - 1, target)));
      }
      setDragClipIdx(null);
    }
  };

  // ========== RULER TICKS ==========
  const tickInterval = zoomLevel > 80 ? 1 : zoomLevel > 40 ? 2 : zoomLevel > 20 ? 5 : 10;
  const ticks: number[] = [];
  for (let i = 0; i <= Math.ceil(contentDuration); i += tickInterval) {
    ticks.push(i);
  }

  const clipLayouts = useMemo(() => {
    if (!hasClips) return [];
    const ranges = getClipTimelineRanges(clips, xfade);
    return ranges.map((r) => {
      const left = r.timelineStart * zoomLevel + START_PADDING;
      const width = Math.max(46, r.dur * zoomLevel);
      const isCurrent = currentTime >= r.timelineStart && currentTime < r.timelineEnd;
      return {
        ...r.clip,
        dur: r.dur,
        startOffset: r.timelineStart,
        endOffset: r.timelineEnd,
        left,
        width,
        isCurrent,
        idx: r.index,
      };
    });
  }, [hasClips, clips, xfade, zoomLevel, currentTime]);

  const videoTrackLeft = START_PADDING;
  const visualEndPx = (hasClips ? clipsTotalDuration : duration) * zoomLevel;
  const effectiveVoDur = useMemo(() => {
    const raw = audioDuration || 0;
    const s = Math.max(0, audioTrimStart || 0);
    const e = audioTrimEnd && audioTrimEnd > s + 0.1 ? audioTrimEnd : raw;
    return Math.max(0, e - s);
  }, [audioDuration, audioTrimStart, audioTrimEnd]);
  const fullReelWidthPx = Math.max(visualEndPx + outroDur * zoomLevel, effectiveVoDur * zoomLevel, 60);
  const audioTrackWidth = effectiveVoDur > 0 ? Math.max(40, effectiveVoDur * zoomLevel) : visualEndPx;
  const bgmTrimSpan = useMemo(() => {
    const s = Math.max(0, bgmTrimStart || 0);
    const rawEnd = bgmTrimEnd && bgmTrimEnd > s + 0.2 ? bgmTrimEnd : bgmDuration || contentDuration;
    return Math.max(0.5, rawEnd - s);
  }, [bgmTrimStart, bgmTrimEnd, bgmDuration, contentDuration]);
  const hasMedia = !!originalVideoUrl || hasClips;

  if (!hasMedia) {
    return (
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => handleTrackDrop(e, 0)}
        className="flex flex-col h-52 md:h-64 bg-[#0E1015] border-t border-white/[0.07] items-center justify-center px-4 text-center"
      >
        <VideoIcon className="w-9 h-9 text-gray-700 mb-2" />
        <p className="text-gray-400 text-xs font-medium">Import or drag a video here to build your timeline</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[38vh] min-h-[235px] max-h-[300px] md:h-72 md:max-h-none bg-[#0E1015] border-t border-white/[0.07] select-none relative shrink-0 z-0">
      {/* BUFFERING OVERLAY */}
      {bufferState.isBuffering && (
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
          <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
        </div>
      )}

      {/* NLE EDITOR ACTION BAR */}
      <div className="h-10 bg-[#12141B] border-b border-white/[0.07] px-2.5 sm:px-4 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            className="px-2 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/10 disabled:opacity-25 text-xs text-gray-200 flex items-center gap-1 transition shrink-0"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Undo</span>
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            className="px-2 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/10 disabled:opacity-25 text-xs text-gray-200 flex items-center gap-1 transition shrink-0"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Redo</span>
          </button>

          <div className="h-4 w-px bg-white/10 mx-0.5" />

          <button
            type="button"
            onClick={() => {
              if (selectedCaptionIndex !== null) {
                splitCaption(selectedCaptionIndex);
              } else {
                splitClipAtTime(currentTime);
              }
            }}
            className="px-2.5 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-xs font-bold text-amber-300 flex items-center gap-1 transition shrink-0"
            title="Split / Cut at Playhead (S)"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Split</span>
          </button>

          {selectedClip && (
            <>
              <button
                type="button"
                onClick={() => duplicateClip(selectedClip.id)}
                className="p-1.5 sm:px-2 rounded-lg bg-white/[0.05] hover:bg-white/10 text-xs text-gray-200 flex items-center gap-1 shrink-0"
                title="Duplicate selected clip"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => reorderClips(selectedClipIndex, selectedClipIndex - 1)}
                disabled={selectedClipIndex <= 0}
                className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 disabled:opacity-25 text-gray-200 shrink-0"
                title="Move clip earlier"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => reorderClips(selectedClipIndex, selectedClipIndex + 1)}
                disabled={selectedClipIndex < 0 || selectedClipIndex >= clips.length - 1}
                className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 disabled:opacity-25 text-gray-200 shrink-0"
                title="Move clip later"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const maxEnd = selectedClip.sourceDuration || selectedClip.end + 5;
                  updateClip(selectedClip.id, {
                    end: Number(Math.max(selectedClip.start + 0.4, Math.min(maxEnd, selectedClip.end - 0.2)).toFixed(2)),
                  });
                }}
                className="px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/10 text-[11px] font-mono text-gray-300 shrink-0"
                title="Trim clip end -0.2s"
              >
                -0.2s
              </button>
              <button
                type="button"
                onClick={() => {
                  const maxEnd = selectedClip.sourceDuration || selectedClip.end + 5;
                  updateClip(selectedClip.id, {
                    end: Number(Math.min(maxEnd, selectedClip.end + 0.2).toFixed(2)),
                  });
                }}
                className="px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/10 text-[11px] font-mono text-gray-300 shrink-0"
                title="Extend clip end +0.2s"
              >
                +0.2s
              </button>
              <button
                type="button"
                onClick={() => removeClip(selectedClip.id)}
                className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 shrink-0"
                title="Delete selected clip (Del)"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {selectedCaptionIndex !== null && (
            <button
              type="button"
              onClick={() => removeCaption(selectedCaptionIndex)}
              className="px-2 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-xs font-semibold text-red-300 flex items-center gap-1 shrink-0"
              title="Delete selected caption"
            >
              <Trash2 className="w-3.5 h-3.5" /> Del Cap
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {trimToast && (
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-400 text-black font-bold">
              {trimToast}
            </span>
          )}

          {effectiveVoDur > 0.5 && hasClips && (
            <button
              type="button"
              onClick={alignClipsToVoiceover}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 border transition shrink-0 ${
                Math.abs(clipsTotalDuration - effectiveVoDur) > 0.25
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300 animate-pulse'
                  : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
              }`}
              title={`Align video clips (${clipsTotalDuration.toFixed(1)}s) to VO (${effectiveVoDur.toFixed(1)}s)`}
            >
              <Sparkles className="w-3 h-3" />
              <span>
                {Math.abs(clipsTotalDuration - effectiveVoDur) > 0.25
                  ? `Sync Video → VO (${effectiveVoDur.toFixed(1)}s)`
                  : `Synced ${effectiveVoDur.toFixed(1)}s`}
              </span>
            </button>
          )}

          <div className="flex md:hidden items-center gap-1 bg-[#181B24] rounded-lg border border-white/10 px-1.5 py-0.5">
            <button
              onClick={() => setZoomLevel(Math.max(10, zoomLevel - 10))}
              className="px-1.5 text-gray-300 text-xs font-bold"
            >
              −
            </button>
            <button
              onClick={() => setZoomLevel(Math.min(250, zoomLevel + 10))}
              className="px-1.5 text-gray-300 text-xs font-bold"
            >
              +
            </button>
          </div>
        </div>
      </div>

      {/* TIMELINE VIEWPORT */}
      <div
        ref={viewportRef}
        className="flex-1 overflow-x-auto overflow-y-auto relative modern-scrollbar"
        onMouseLeave={() => setHoveredTime(null)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => handleTrackDrop(e, clips.length)}
      >
        <div
          ref={timelineContentRef}
          className="min-h-full relative select-none pb-3"
          style={{ width: `${totalWidth}px`, minWidth: '100%' }}
        >
          {/* RULER */}
          <div
            onClick={handleRulerClick}
            onMouseMove={(e) => {
              if (!viewportRef.current) return;
              const rect = viewportRef.current.getBoundingClientRect();
              const x = e.clientX - rect.left + viewportRef.current.scrollLeft - START_PADDING;
              setHoveredTime(Math.max(0, x / zoomLevel));
            }}
            className="h-8 border-b border-gray-800 w-full sticky top-0 bg-[#12141B] z-30 cursor-pointer"
          >
            {ticks.map((time) => (
              <div
                key={time}
                className="absolute bottom-0 h-3 border-l border-gray-600 pointer-events-none"
                style={{ left: `${time * zoomLevel + START_PADDING}px` }}
              >
                <span className="absolute -top-4 left-1 text-[10px] text-gray-400 font-mono font-medium">
                  {formatTime(time)}
                </span>
              </div>
            ))}
          </div>

          {/* HOVER TIME LINE */}
          {hoveredTime !== null && !isDraggingPlayhead && (
            <div
              className="absolute top-0 bottom-0 w-px bg-white/25 pointer-events-none z-20"
              style={{ left: `${hoveredTime * zoomLevel + START_PADDING}px` }}
            />
          )}

          {/* PLAYHEAD */}
          <div
            ref={playheadRef}
            className="playhead-handle absolute top-0 bottom-0 w-0 z-50 cursor-ew-resize group"
            style={{ left: 0, touchAction: 'none' }}
            onPointerDown={(e) => {
              e.stopPropagation();
              unlockAudioOnGesture();
              setIsDraggingPlayhead(true);
            }}
          >
            <div className="absolute top-0 bottom-0 w-[2px] bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.85)]" />
            <div className="absolute top-0 -left-2.5 w-5 h-4 flex justify-center">
              <div className="w-0 h-0 border-l-[7px] border-l-transparent border-r-[7px] border-r-transparent border-t-[9px] border-t-red-500" />
            </div>
          </div>

          {/* TRACKS */}
          <div className="py-2.5 space-y-2 relative w-full">
            {/* VIDEO TRACK */}
            <div className="h-20 relative w-full">
              {hasClips ? (
                <>
                  {clipLayouts.map((layout) => {
                    const isSelected = selectedClipId === layout.id;
                    return (
                      <div
                        key={layout.id}
                        draggable
                        onDragStart={(e) => {
                          setDragClipIdx(layout.idx);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', String(layout.idx));
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropSlotIdx(layout.idx);
                        }}
                        onDragLeave={() => setDropSlotIdx((s) => (s === layout.idx ? null : s))}
                        onDrop={(e) => handleTrackDrop(e, layout.idx)}
                        onClick={(e) => {
                          e.stopPropagation();
                          unlockAudioOnGesture();
                          setSelectedClipId(layout.id);
                          setCurrentTime(layout.startOffset);
                        }}
                        className={`absolute top-0 bottom-0 rounded-xl cursor-pointer overflow-visible border-2 transition-colors shadow-lg select-none group ${
                          isSelected
                            ? 'border-amber-400 ring-2 ring-amber-400/40 bg-gradient-to-br from-amber-950/60 to-purple-950/80 z-20'
                            : layout.isCurrent
                              ? 'border-purple-400 bg-gradient-to-br from-purple-900/60 to-purple-950/80 z-10'
                              : 'border-[#333] hover:border-purple-500/60 bg-gradient-to-br from-[#242424] to-[#161616]'
                        }`}
                        style={{
                          left: `${layout.left}px`,
                          width: `${layout.width}px`,
                        }}
                        title={`Clip ${layout.idx + 1}: ${layout.title} (${layout.start.toFixed(1)}s–${layout.end.toFixed(1)}s)`}
                      >
                        {/* Drop Insertion Highlight */}
                        {dropSlotIdx === layout.idx && (
                          <div className="absolute -left-1.5 top-0 bottom-0 w-1.5 rounded-full bg-amber-400 z-40 shadow-[0_0_10px_#F5C443]" />
                        )}

                        {/* Clip Thumbnail + Inner Content */}
                        <div className="absolute inset-0 rounded-[10px] overflow-hidden">
                          {layout.thumbnail && (
                            <img
                              src={layout.thumbnail}
                              alt=""
                              className="absolute inset-0 w-full h-full object-cover opacity-30 group-hover:opacity-45 transition-opacity pointer-events-none"
                            />
                          )}
                          <div className="absolute inset-0 p-2 px-3 flex flex-col justify-between pointer-events-none">
                            <div className="flex items-center justify-between gap-1">
                              <span className="flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-black/60 text-amber-300 font-bold">
                                <GripVertical className="w-2.5 h-2.5 opacity-60" />
                                {reelTemplate?.enabled ? `#${layout.idx + 1}` : (
                                  <span className="flex items-center gap-0.5">
                                    <Flame className="w-2.5 h-2.5 text-pink-400" />#{layout.rank ?? layout.idx + 1}
                                  </span>
                                )}
                              </span>
                              <span className="text-[10px] text-white font-mono font-bold bg-black/70 px-1 rounded">
                                {layout.dur.toFixed(1)}s
                              </span>
                            </div>
                            <p className="text-[10px] text-gray-100 font-semibold truncate drop-shadow">
                              {layout.overlayText || layout.title}
                            </p>
                          </div>
                        </div>

                        {/* LEFT TRIM HANDLE */}
                        <div
                          onPointerDown={(e) => startClipEdgeTrim(e, layout.id, 'start')}
                          onClick={(e) => e.stopPropagation()}
                          style={{ touchAction: 'none' }}
                          title="Drag to trim clip start"
                          className={`absolute left-0 top-0 bottom-0 w-3 cursor-ew-resize flex items-center justify-center rounded-l-[10px] z-30 transition ${
                            isSelected ? 'bg-amber-400/90' : 'bg-white/10 opacity-70 sm:opacity-0 group-hover:opacity-100 hover:bg-amber-400'
                          }`}
                        >
                          <div className="w-0.5 h-6 bg-black/70 rounded-full" />
                        </div>

                        {/* RIGHT TRIM HANDLE */}
                        <div
                          onPointerDown={(e) => startClipEdgeTrim(e, layout.id, 'end')}
                          onClick={(e) => e.stopPropagation()}
                          style={{ touchAction: 'none' }}
                          title="Drag to trim clip end"
                          className={`absolute right-0 top-0 bottom-0 w-3 cursor-ew-resize flex items-center justify-center rounded-r-[10px] z-30 transition ${
                            isSelected ? 'bg-amber-400/90' : 'bg-white/10 opacity-70 sm:opacity-0 group-hover:opacity-100 hover:bg-amber-400'
                          }`}
                        >
                          <div className="w-0.5 h-6 bg-black/70 rounded-full" />
                        </div>

                        {layout.idx > 0 && (
                          <div className="absolute -left-2.5 top-1/2 -translate-y-1/2 z-20 bg-purple-600 text-white p-0.5 rounded-full shadow pointer-events-none">
                            <Zap className="w-2.5 h-2.5 fill-yellow-300 text-yellow-300" />
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* OUTRO CARD TIMELINE BLOCK */}
                  {outroDur > 0 && (
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        unlockAudioOnGesture();
                        setCurrentTime(clipsTotalDuration);
                      }}
                      style={{
                        left: `${START_PADDING + clipsTotalDuration * zoomLevel}px`,
                        width: `${Math.max(48, outroDur * zoomLevel)}px`,
                      }}
                      className="absolute top-0 bottom-0 rounded-xl border border-amber-400/50 bg-[#141A29] flex flex-col justify-between p-2 cursor-pointer"
                      title={`Outro Quote Card (${outroDur.toFixed(1)}s)`}
                    >
                      <span className="text-[10px] font-bold text-amber-300">OUTRO</span>
                      <span className="text-[10px] font-mono text-gray-300">{outroDur.toFixed(1)}s</span>
                    </div>
                  )}
                </>
              ) : (
                <div
                  className="h-20 relative rounded-xl border-2 border-purple-500/40 bg-[#1b1b22] overflow-hidden"
                  style={{
                    left: `${videoTrackLeft}px`,
                    width: `${Math.max(60, duration * zoomLevel)}px`,
                  }}
                >
                  {isLoadingThumbnails ? (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Loader2 className="w-5 h-5 text-purple-400 animate-spin" />
                    </div>
                  ) : thumbnails.length > 0 ? (
                    <div className="absolute inset-0 flex opacity-35">
                      {thumbnails.map((src, i) => (
                        <img key={i} src={src} className="h-full flex-1 object-cover" alt="" />
                      ))}
                    </div>
                  ) : null}
                  <div className="absolute inset-0 flex items-center justify-center gap-2 pointer-events-none">
                    <VideoIcon className="w-4 h-4 text-purple-300" />
                    <span className="text-xs text-white font-bold">
                      Main Video • {formatTime(duration)} (Press Split at playhead to cut)
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* VOICEOVER TRACK (TRIMMABLE EDGES) */}
            {(audioUrl || (hasClips && clips.some((c) => c.narrationAudioUrl))) && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (!viewportRef.current) return;
                  unlockAudioOnGesture();
                  const rect = viewportRef.current.getBoundingClientRect();
                  const t =
                    Math.max(0, e.clientX - rect.left + viewportRef.current.scrollLeft - START_PADDING) /
                    zoomLevel;
                  setCurrentTime(Math.max(0, Math.min(contentDuration, t)));
                }}
                className="h-9 relative rounded-lg bg-gradient-to-r from-[#132939] to-[#132030] border border-emerald-500/45 overflow-hidden cursor-pointer group"
                style={{
                  left: `${START_PADDING}px`,
                  width: `${audioTrackWidth}px`,
                }}
                title="Drag left/right edges to trim Voiceover"
              >
                <div
                  onPointerDown={(e) => audioUrl && startAudioTrackTrim(e, 'vo', 'start')}
                  onClick={(e) => e.stopPropagation()}
                  style={{ touchAction: 'none' }}
                  title="Drag to trim Voiceover start"
                  className="absolute left-0 top-0 bottom-0 w-3 cursor-ew-resize bg-emerald-400/70 opacity-75 sm:opacity-0 group-hover:opacity-100 flex items-center justify-center z-20"
                >
                  <div className="w-0.5 h-5 bg-black/70 rounded-full" />
                </div>
                <div className="absolute inset-0 flex items-center px-3 gap-2 z-10 pointer-events-none">
                  <Music className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span className="text-[11px] text-emerald-100 font-bold truncate">
                    Voiceover • {effectiveVoDur > 0 ? `${effectiveVoDur.toFixed(1)}s` : 'Active'}
                    {(audioTrimStart > 0.05 || (audioDuration && effectiveVoDur < audioDuration - 0.1))
                      ? ` (${(audioTrimStart || 0).toFixed(1)}s–${(audioTrimEnd || audioDuration || 0).toFixed(1)}s)`
                      : ''}
                  </span>
                </div>
                <div className="absolute bottom-0 left-0 right-0 h-full opacity-20 flex items-end gap-1 px-2 pointer-events-none">
                  {Array.from({ length: 48 }).map((_, i) => (
                    <div
                      key={i}
                      className="bg-emerald-400 flex-1 rounded-t-sm"
                      style={{ height: `${25 + (Math.sin(i * 0.5) * 30 + 35)}%` }}
                    />
                  ))}
                </div>
                <div
                  onPointerDown={(e) => audioUrl && startAudioTrackTrim(e, 'vo', 'end')}
                  onClick={(e) => e.stopPropagation()}
                  style={{ touchAction: 'none' }}
                  title="Drag to trim Voiceover end"
                  className="absolute right-0 top-0 bottom-0 w-3 cursor-ew-resize bg-emerald-400/70 opacity-75 sm:opacity-0 group-hover:opacity-100 flex items-center justify-center z-20"
                >
                  <div className="w-0.5 h-5 bg-black/70 rounded-full" />
                </div>
              </div>
            )}

            {/* BACKGROUND MUSIC TRACK (TRIMMABLE LOOP WINDOW & REEL ALIGNED) */}
            {bgmUrl && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (!viewportRef.current) return;
                  unlockAudioOnGesture();
                  const rect = viewportRef.current.getBoundingClientRect();
                  const t =
                    Math.max(0, e.clientX - rect.left + viewportRef.current.scrollLeft - START_PADDING) /
                    zoomLevel;
                  setCurrentTime(Math.max(0, Math.min(contentDuration, t)));
                }}
                className="h-8 relative rounded-lg bg-gradient-to-r from-[#281838] to-[#1b1228] border border-purple-500/45 overflow-hidden cursor-pointer group"
                style={{
                  left: `${START_PADDING}px`,
                  width: `${fullReelWidthPx}px`,
                }}
                title="Drag left/right edges to trim BGM loop window"
              >
                <div
                  onPointerDown={(e) => startAudioTrackTrim(e, 'bgm', 'start')}
                  onClick={(e) => e.stopPropagation()}
                  style={{ touchAction: 'none' }}
                  title="Drag to trim BGM start"
                  className="absolute left-0 top-0 bottom-0 w-3 cursor-ew-resize bg-purple-400/75 opacity-75 sm:opacity-0 group-hover:opacity-100 flex items-center justify-center z-20"
                >
                  <div className="w-0.5 h-4 bg-black/70 rounded-full" />
                </div>
                <div className="absolute inset-0 flex items-center px-3 gap-2 z-10 pointer-events-none">
                  <Sparkles className="w-3 h-3 text-purple-300 shrink-0" />
                  <span className="text-[10px] text-purple-100 font-bold truncate">
                    BGM Track • {Math.round((bgmVolume ?? 0.22) * 100)}% • Loop {bgmTrimSpan.toFixed(1)}s → Reel ({contentDuration.toFixed(1)}s)
                  </span>
                </div>
                <div className="absolute bottom-0 left-0 right-0 h-full opacity-25 flex items-end gap-0.5 px-2 pointer-events-none">
                  {Array.from({ length: 64 }).map((_, i) => (
                    <div
                      key={i}
                      className="bg-purple-400 flex-1 rounded-t-sm"
                      style={{ height: `${20 + (Math.cos(i * 0.35) * 28 + 30)}%` }}
                    />
                  ))}
                </div>
                <div
                  onPointerDown={(e) => startAudioTrackTrim(e, 'bgm', 'end')}
                  onClick={(e) => e.stopPropagation()}
                  style={{ touchAction: 'none' }}
                  title="Drag to trim BGM end"
                  className="absolute right-0 top-0 bottom-0 w-3 cursor-ew-resize bg-purple-400/75 opacity-75 sm:opacity-0 group-hover:opacity-100 flex items-center justify-center z-20"
                >
                  <div className="w-0.5 h-4 bg-black/70 rounded-full" />
                </div>
              </div>
            )}

            {/* DRAGGABLE & TRIMMABLE CAPTIONS TRACK */}
            {captions.length > 0 && (
              <div className="relative h-8 w-full">
                {captions.map((cap, i) => {
                  const capLeft = cap.start * zoomLevel + START_PADDING;
                  const capWidth = Math.max(28, (cap.end - cap.start) * zoomLevel);
                  const isCapSelected = selectedCaptionIndex === i;

                  return (
                    <div
                      key={i}
                      onPointerDown={(e) => startCaptionDrag(e, i, 'move')}
                      onClick={(e) => {
                        e.stopPropagation();
                        unlockAudioOnGesture();
                        setSelectedCaptionIndex(i);
                        setCurrentTime(cap.start);
                      }}
                      style={{
                        left: `${capLeft}px`,
                        width: `${capWidth}px`,
                        touchAction: 'none',
                      }}
                      className={`absolute top-0 bottom-0 rounded-lg flex items-center px-2 overflow-hidden cursor-grab active:cursor-grabbing group border ${
                        isCapSelected
                          ? 'bg-amber-500/35 border-amber-400 z-20'
                          : 'bg-amber-900/35 border-amber-600/45 hover:border-amber-400'
                      }`}
                      title={`${cap.start.toFixed(2)}s - ${cap.end.toFixed(2)}s: ${cap.text}`}
                    >
                      <div
                        onPointerDown={(e) => startCaptionDrag(e, i, 'start')}
                        className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-amber-300/60 opacity-0 group-hover:opacity-100"
                      />
                      <span className="text-[10px] text-amber-50 truncate font-medium pointer-events-none">
                        {cap.text}
                      </span>
                      <div
                        onPointerDown={(e) => startCaptionDrag(e, i, 'end')}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-amber-300/60 opacity-0 group-hover:opacity-100"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
