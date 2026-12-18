// src/core/stores/useTimelineStore.ts - ENHANCED PREVIEW-ONLY VERSION
import { create } from 'zustand';
import {
  REEL_XFADE_SEC,
  fitClipsToTargetDuration,
  getClipTimelineRanges,
  getEffectiveClipsDuration,
} from '@/core/utils/timelineMath';

export interface CaptionWord {
  word: string;
  start: number;
  end: number;
}

export interface Caption {
  start: number;
  end: number;
  text: string;
  words?: CaptionWord[];
  style?: CaptionStyle;
}

export type CaptionPreset =
  | 'editorial-gold'
  | 'warm-serif'
  | 'clean-tech'
  | 'classic-pill'
  | 'minimal-white'
  | 'emerald-deen'
  | 'royal-cream'
  | 'bold-impact'
  | 'crimson-pulse'
  | 'cinema-slate';

export interface CaptionStyle {
  color: string;
  fontSize: number;
  fontFamily: string;
  fontWeight: 'normal' | 'bold';
  textAlign: 'left' | 'center' | 'right';
  backgroundColor: string;
  position: 'top' | 'center' | 'bottom';
  opacity: number;
  preset?: CaptionPreset;
  highlightColor?: string;
  shadow?: boolean;
}

export interface ReelTemplateConfig {
  enabled: boolean;
  dayLabel: string;
  hookTitle: string;
  locationLabel: string;
  hookFontSize?: number;
  locationFontSize?: number;
  badgeSwitchTime: number;
  muteOriginalVideoAudio: boolean;
  outroEnabled: boolean;
  outroStart: number;
  outroDuration: number;
  outroTopLines: [string, string];
  outroPunchLines: [string, string];
  outroFooter: string;
  instructionPrompt?: string;
  visualSummary?: string;
}

export function buildWordsFromText(text: string, start: number, end: number): CaptionWord[] {
  const tokens = (text || '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const totalDur = Math.max(0.15, end - start);
  const totalChars = tokens.reduce((sum, t) => sum + Math.max(1, t.length), 0);
  let cursor = start;
  return tokens.map((word, idx) => {
    const share = Math.max(1, word.length) / totalChars;
    const wStart = cursor;
    const wEnd = idx === tokens.length - 1 ? end : cursor + totalDur * share;
    cursor = wEnd;
    return { word, start: Number(wStart.toFixed(3)), end: Number(wEnd.toFixed(3)) };
  });
}

export interface VoiceSettings {
  voiceId: string;
  speed: number;
  pitch: number;
  stability: number;
  similarityBoost: number;
}

export interface MediaAsset {
  id: string;
  url: string;
  type: 'video' | 'image';
  name: string;
  duration?: number;
  thumbnail?: string;
}

export interface TimelineClip {
  id: string;
  url: string;
  title: string;
  start: number;
  end: number;
  sourceDuration?: number;
  rank?: number;
  overlayText?: string;
  narrationScript?: string;
  narrationAudioUrl?: string;
  thumbnail?: string;
  channelTitle?: string;
}

export interface TimelineSnapshot {
  clips: TimelineClip[];
  captions: Caption[];
  generatedScript: string;
  audioUrl: string | null;
  audioDuration: number | null;
  audioTrimStart: number;
  audioTrimEnd: number | null;
  bgmUrl: string | null;
  bgmDuration: number | null;
  bgmTrimStart: number;
  bgmTrimEnd: number | null;
  bgmVolume: number;
  reelTemplate: ReelTemplateConfig;
  defaultCaptionStyle: CaptionStyle;
  duration: number;
  aspectRatio: '16:9' | '9:16';
}

export interface Project {
  id: string;
  name: string;
  originalVideoUrl: string | null;
  clips?: TimelineClip[];
  mediaLibrary: MediaAsset[];
  generatedScript: string;
  captions: Caption[];
  audioUrl: string | null;
  audioDuration: number | null;
  audioTrimStart?: number;
  audioTrimEnd?: number | null;
  bgmUrl?: string | null;
  bgmDuration?: number | null;
  bgmTrimStart?: number;
  bgmTrimEnd?: number | null;
  bgmVolume?: number;
  enableAntiCopyright?: boolean;
  aspectRatio?: '16:9' | '9:16';
  reelTemplate?: ReelTemplateConfig;
  voiceSettings: VoiceSettings;
  defaultCaptionStyle: CaptionStyle;
  duration: number;
  lastSaved: Date;
}

interface BufferState {
  isBuffering: boolean;
  bufferProgress: number;
  videoReady: boolean;
  audioReady: boolean;
}

interface TimelineState extends Project {
  isPlaying: boolean;
  currentTime: number;
  fps: number;
  zoomLevel: number;
  playbackSpeed: number; // Audio playback speed (0.25, 0.5, 1.0, 1.25, 1.5, 2.0)

  hasUnsavedChanges: boolean;
  isAutoSaving: boolean;

  // Enhanced buffering
  bufferState: BufferState;

  // Playback quality
  playbackQuality: 'auto' | 'high' | 'medium' | 'low';

  // Selection & History (Undo/Redo)
  selectedClipId: string | null;
  selectedCaptionIndex: number | null;
  past: TimelineSnapshot[];
  future: TimelineSnapshot[];
  canUndo: boolean;
  canRedo: boolean;
  setSelectedClipId: (id: string | null) => void;
  setSelectedCaptionIndex: (idx: number | null) => void;
  pushHistory: () => void;
  undo: () => void;
  redo: () => void;

  // Actions
  clips: TimelineClip[];
  audioTrimStart: number;
  audioTrimEnd: number | null;
  bgmUrl: string | null;
  bgmDuration: number | null;
  bgmTrimStart: number;
  bgmTrimEnd: number | null;
  bgmVolume: number;
  enableAntiCopyright: boolean;
  aspectRatio: '16:9' | '9:16';
  reelTemplate: ReelTemplateConfig;
  setClips: (clips: TimelineClip[], skipHistory?: boolean) => void;
  updateClip: (id: string, updates: Partial<TimelineClip>, skipHistory?: boolean) => void;
  removeClip: (id: string) => void;
  duplicateClip: (id: string) => void;
  reorderClips: (fromIndex: number, toIndex: number) => void;
  splitClipAtTime: (timelineTime: number) => boolean;
  addClipToTimeline: (asset: { url: string; name: string; duration?: number; thumbnail?: string }, insertAtIndex?: number) => void;
  alignClipsToVoiceover: () => boolean;
  setBgmUrl: (url: string | null) => void;
  setBgmDuration: (duration: number | null) => void;
  setAudioTrim: (start: number, end: number | null, skipHistory?: boolean) => void;
  setBgmTrim: (start: number, end: number | null, skipHistory?: boolean) => void;
  setBgmVolume: (volume: number) => void;
  setEnableAntiCopyright: (enabled: boolean) => void;
  setAspectRatio: (aspectRatio: '16:9' | '9:16') => void;
  setReelTemplate: (template: ReelTemplateConfig) => void;
  updateReelTemplate: (updates: Partial<ReelTemplateConfig>) => void;
  setOriginalVideo: (url: string) => void;
  addMediaToLibrary: (file: File, url: string) => void;
  addDirectMediaItem: (asset: MediaAsset) => void;
  setDuration: (duration: number) => void;
  setScript: (script: string) => void;
  appendScript: (text: string) => void;
  setCaptions: (captions: Caption[]) => void;
  updateCaption: (index: number, updates: Partial<Caption>, skipHistory?: boolean) => void;
  addCaption: (caption: Caption) => void;
  removeCaption: (index: number) => void;
  splitCaption: (index: number) => void;
  mergeWithNextCaption: (index: number) => void;
  replaceInCaptions: (search: string, replace: string) => number;
  setDefaultCaptionStyle: (style: Partial<CaptionStyle>) => void;
  setAudio: (url: string, duration: number) => void;
  clearAudio: () => void;
  setVoiceSettings: (settings: Partial<VoiceSettings>) => void;
  setIsPlaying: (playing: boolean) => void;
  setCurrentTime: (time: number) => void;
  setZoomLevel: (zoom: number) => void;
  setPlaybackSpeed: (speed: number) => void;
  volume: number;
  isMuted: boolean;
  setVolume: (volume: number) => void;
  setIsMuted: (isMuted: boolean) => void;

  // Buffer management
  setBufferState: (state: Partial<BufferState>) => void;
  resetBuffer: () => void;

  // Quality management
  setPlaybackQuality: (quality: 'auto' | 'high' | 'medium' | 'low') => void;

  // Project management
  saveProject: () => void;
  loadProject: (projectId: string) => void;
  updateProjectName: (name: string) => void;
  resetProject: () => void;

  // Preload management
  preloadMedia: () => Promise<void>;
}

const defaultCaptionStyle: CaptionStyle = {
  color: '#FFFFFF',
  fontSize: 44,
  fontFamily: 'Inter, sans-serif',
  fontWeight: 'bold',
  textAlign: 'center',
  backgroundColor: 'transparent',
  position: 'bottom',
  opacity: 1,
  preset: 'editorial-gold',
  highlightColor: '#F5C443',
  shadow: true,
};

export const defaultReelTemplate: ReelTemplateConfig = {
  enabled: false,
  dayLabel: 'DAY 14',
  hookTitle: 'RIJAL UL FAJR',
  locationLabel: 'HOUSING BOARD, MAPUSA GOA',
  hookFontSize: 36,
  locationFontSize: 30,
  badgeSwitchTime: 8.2,
  muteOriginalVideoAudio: true,
  outroEnabled: true,
  outroStart: 35.45,
  outroDuration: 5.0,
  outroTopLines: ['Neend toh sab ki', 'poori ho jaati hai...'],
  outroPunchLines: ['Lekin muqaddar unhi ka jagta hai', 'jo Fajr mein uth jaate hain.'],
  outroFooter: 'INSHAALLAH KAL FAJR MEIN MULAQAT HOGI',
  instructionPrompt: '',
  visualSummary: '',
};

const defaultVoiceSettings: VoiceSettings = {
  voiceId: 'pNInz6obpgDQGcFmaJgB',
  speed: 1.0,
  pitch: 1.0,
  stability: 0.5,
  similarityBoost: 0.75,
};

const initialBufferState: BufferState = {
  isBuffering: false,
  bufferProgress: 0,
  videoReady: false,
  audioReady: false,
};

const initialState = {
  id: '',
  name: 'Untitled Project',
  originalVideoUrl: null,
  clips: [] as TimelineClip[],
  bgmUrl: null as string | null,
  bgmVolume: 0.22,
  enableAntiCopyright: true,
  aspectRatio: '16:9' as '16:9' | '9:16',
  reelTemplate: defaultReelTemplate,
  mediaLibrary: [],
  generatedScript: '',
  audioUrl: null,
  audioDuration: null,
  audioTrimStart: 0,
  audioTrimEnd: null as number | null,
  bgmDuration: null as number | null,
  bgmTrimStart: 0,
  bgmTrimEnd: null as number | null,
  captions: [],
  voiceSettings: defaultVoiceSettings,
  defaultCaptionStyle: defaultCaptionStyle,
  isPlaying: false,
  currentTime: 0,
  duration: 60,
  fps: 30,
  zoomLevel: 30,
  playbackSpeed: 1.0,
  volume: 1.0,
  isMuted: false,
  lastSaved: new Date(),
  hasUnsavedChanges: false,
  isAutoSaving: false,
  bufferState: initialBufferState,
  playbackQuality: 'auto' as const,
  selectedClipId: null as string | null,
  selectedCaptionIndex: null as number | null,
  past: [] as TimelineSnapshot[],
  future: [] as TimelineSnapshot[],
  canUndo: false,
  canRedo: false,
};

function takeSnapshot(state: TimelineState): TimelineSnapshot {
  return {
    clips: state.clips.map((c) => ({ ...c })),
    captions: state.captions.map((c) => ({
      ...c,
      words: c.words ? c.words.map((w) => ({ ...w })) : undefined,
      style: c.style ? { ...c.style } : undefined,
    })),
    generatedScript: state.generatedScript,
    audioUrl: state.audioUrl,
    audioDuration: state.audioDuration,
    audioTrimStart: state.audioTrimStart ?? 0,
    audioTrimEnd: state.audioTrimEnd ?? null,
    bgmUrl: state.bgmUrl,
    bgmDuration: state.bgmDuration ?? null,
    bgmTrimStart: state.bgmTrimStart ?? 0,
    bgmTrimEnd: state.bgmTrimEnd ?? null,
    bgmVolume: state.bgmVolume,
    reelTemplate: {
      ...state.reelTemplate,
      outroTopLines: [...state.reelTemplate.outroTopLines] as [string, string],
      outroPunchLines: [...state.reelTemplate.outroPunchLines] as [string, string],
    },
    defaultCaptionStyle: { ...state.defaultCaptionStyle },
    duration: state.duration,
    aspectRatio: state.aspectRatio,
  };
}

function syncReelTiming(
  clips: TimelineClip[],
  reelTemplate: ReelTemplateConfig,
  fallbackDuration: number
): { duration: number; reelTemplate: ReelTemplateConfig } {
  const xfade = reelTemplate.enabled ? REEL_XFADE_SEC : 0;
  const effDur = clips.length > 0 ? getEffectiveClipsDuration(clips, xfade) : fallbackDuration;
  const outroDur = reelTemplate.enabled && reelTemplate.outroEnabled ? reelTemplate.outroDuration || 5.0 : 0;
  const nextReel = reelTemplate.enabled
    ? { ...reelTemplate, outroStart: Number(effDur.toFixed(2)) }
    : reelTemplate;
  return {
    duration: Math.max(1, Number((effDur + outroDur).toFixed(2))),
    reelTemplate: nextReel,
  };
}

export const useTimelineStore = create<TimelineState>((set, get) => ({
  ...initialState,

  // ========== SELECTION & UNDO / REDO ==========

  setSelectedClipId: (selectedClipId) => set({ selectedClipId, selectedCaptionIndex: null }),
  setSelectedCaptionIndex: (selectedCaptionIndex) => set({ selectedCaptionIndex, selectedClipId: null }),

  pushHistory: () => {
    const state = get();
    const snap = takeSnapshot(state);
    const nextPast = [...state.past.slice(-39), snap];
    set({
      past: nextPast,
      future: [],
      canUndo: nextPast.length > 0,
      canRedo: false,
    });
  },

  undo: () => {
    const state = get();
    if (state.past.length === 0) return;
    const prev = state.past[state.past.length - 1];
    const currentSnap = takeSnapshot(state);
    const nextPast = state.past.slice(0, -1);
    const nextFuture = [currentSnap, ...state.future].slice(0, 40);
    set({
      ...prev,
      originalVideoUrl: prev.clips[0]?.url || state.originalVideoUrl,
      past: nextPast,
      future: nextFuture,
      canUndo: nextPast.length > 0,
      canRedo: nextFuture.length > 0,
      hasUnsavedChanges: true,
    });
  },

  redo: () => {
    const state = get();
    if (state.future.length === 0) return;
    const nextSnap = state.future[0];
    const currentSnap = takeSnapshot(state);
    const nextPast = [...state.past, currentSnap].slice(-40);
    const nextFuture = state.future.slice(1);
    set({
      ...nextSnap,
      originalVideoUrl: nextSnap.clips[0]?.url || state.originalVideoUrl,
      past: nextPast,
      future: nextFuture,
      canUndo: nextPast.length > 0,
      canRedo: nextFuture.length > 0,
      hasUnsavedChanges: true,
    });
  },

  // ========== MEDIA MANAGEMENT ==========

  setClips: (clips, skipHistory = false) => {
    const state = get();
    if (!skipHistory && state.clips.length > 0) {
      state.pushHistory();
    }
    const { duration, reelTemplate } = syncReelTiming(clips, get().reelTemplate, state.duration);
    const primaryUrl = clips[0]?.url || null;
    const proxiedUrl = primaryUrl && primaryUrl.includes('drive.google.com')
      ? `/api/video-proxy?url=${encodeURIComponent(primaryUrl)}`
      : primaryUrl;

    set({
      clips,
      duration,
      reelTemplate,
      originalVideoUrl: proxiedUrl,
      hasUnsavedChanges: true,
      currentTime: 0,
      bufferState: { ...initialBufferState, isBuffering: false },
    });
  },

  updateClip: (id, updates, skipHistory = false) => {
    if (!skipHistory) get().pushHistory();
    set((state) => {
      const nextClips = state.clips.map((c) => (c.id === id ? { ...c, ...updates } : c));
      const { duration, reelTemplate } = syncReelTiming(nextClips, state.reelTemplate, state.duration);
      return {
        clips: nextClips,
        duration,
        reelTemplate,
        hasUnsavedChanges: true,
      };
    });
  },

  removeClip: (id) => {
    get().pushHistory();
    set((state) => {
      const nextClips = state.clips.filter((c) => c.id !== id).map((c, idx) => ({ ...c, rank: idx + 1 }));
      const { duration, reelTemplate } = syncReelTiming(nextClips, state.reelTemplate, state.duration);
      return {
        clips: nextClips,
        duration,
        reelTemplate,
        originalVideoUrl: nextClips[0]?.url || state.originalVideoUrl,
        selectedClipId: state.selectedClipId === id ? null : state.selectedClipId,
        hasUnsavedChanges: true,
      };
    });
  },

  duplicateClip: (id) => {
    const state = get();
    const idx = state.clips.findIndex((c) => c.id === id);
    if (idx === -1) return;
    state.pushHistory();
    const target = state.clips[idx];
    const clone: TimelineClip = {
      ...target,
      id: `${target.id}_copy_${Math.random().toString(36).slice(2, 6)}`,
    };
    const nextClips = [...state.clips];
    nextClips.splice(idx + 1, 0, clone);
    const reindexed = nextClips.map((c, i) => ({ ...c, rank: i + 1 }));
    const { duration, reelTemplate } = syncReelTiming(reindexed, state.reelTemplate, state.duration);
    set({
      clips: reindexed,
      duration,
      reelTemplate,
      selectedClipId: clone.id,
      hasUnsavedChanges: true,
    });
  },

  reorderClips: (fromIndex, toIndex) => {
    const state = get();
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= state.clips.length ||
      toIndex >= state.clips.length
    ) {
      return;
    }
    state.pushHistory();
    const nextClips = [...state.clips];
    const [moved] = nextClips.splice(fromIndex, 1);
    nextClips.splice(toIndex, 0, moved);
    const reindexed = nextClips.map((c, i) => ({ ...c, rank: i + 1 }));
    const { duration, reelTemplate } = syncReelTiming(reindexed, state.reelTemplate, state.duration);
    set({
      clips: reindexed,
      duration,
      reelTemplate,
      originalVideoUrl: reindexed[0]?.url || state.originalVideoUrl,
      hasUnsavedChanges: true,
    });
  },

  splitClipAtTime: (timelineTime) => {
    const state = get();
    let workingClips = state.clips;
    if (workingClips.length === 0) {
      if (!state.originalVideoUrl) return false;
      const vidDur = Math.max(1, state.duration - (state.reelTemplate.enabled && state.reelTemplate.outroEnabled ? state.reelTemplate.outroDuration : 0));
      workingClips = [
        {
          id: `clip_${Math.random().toString(36).slice(2, 8)}`,
          url: state.originalVideoUrl,
          title: 'Main Video',
          start: 0,
          end: Number(vidDur.toFixed(2)),
          sourceDuration: vidDur,
          rank: 1,
        },
      ];
    }

    const xfade = state.reelTemplate.enabled ? REEL_XFADE_SEC : 0;
    const ranges = getClipTimelineRanges(workingClips, xfade);
    const hit = ranges.find((r) => timelineTime > r.timelineStart + 0.3 && timelineTime < r.timelineEnd - 0.3);
    if (!hit) return false;

    state.pushHistory();
    const localSplitOffset = timelineTime - hit.timelineStart;
    const sourceSplitTime = Number((hit.clip.start + localSplitOffset).toFixed(2));
    if (sourceSplitTime <= hit.clip.start + 0.25 || sourceSplitTime >= hit.clip.end - 0.25) {
      return false;
    }

    const leftClip: TimelineClip = {
      ...hit.clip,
      end: sourceSplitTime,
    };
    const rightClip: TimelineClip = {
      ...hit.clip,
      id: `${hit.clip.id}_split_${Math.random().toString(36).slice(2, 6)}`,
      start: sourceSplitTime,
    };

    const nextClips = [...workingClips];
    nextClips.splice(hit.index, 1, leftClip, rightClip);
    const reindexed = nextClips.map((c, i) => ({ ...c, rank: i + 1 }));
    const { duration, reelTemplate } = syncReelTiming(reindexed, state.reelTemplate, state.duration);
    set({
      clips: reindexed,
      duration,
      reelTemplate,
      selectedClipId: rightClip.id,
      hasUnsavedChanges: true,
    });
    return true;
  },

  addClipToTimeline: (asset, insertAtIndex) => {
    const state = get();
    state.pushHistory();
    const sourceDur = asset.duration && asset.duration > 0 ? asset.duration : 10;
    const defaultEnd = Number(Math.min(sourceDur, 4.0).toFixed(2));
    let baseClips = [...state.clips];
    if (baseClips.length === 0 && state.originalVideoUrl) {
      const firstDur = Math.max(1, state.duration - (state.reelTemplate.enabled && state.reelTemplate.outroEnabled ? state.reelTemplate.outroDuration : 0));
      baseClips = [
        {
          id: `clip_${Math.random().toString(36).slice(2, 8)}`,
          url: state.originalVideoUrl,
          title: 'Main Video',
          start: 0,
          end: Number(firstDur.toFixed(2)),
          sourceDuration: firstDur,
          rank: 1,
        },
      ];
    }

    const newClip: TimelineClip = {
      id: `clip_${Math.random().toString(36).slice(2, 8)}`,
      url: asset.url,
      title: asset.name,
      start: 0,
      end: Math.max(0.5, defaultEnd),
      sourceDuration: sourceDur,
      thumbnail: asset.thumbnail,
    };

    const idx =
      insertAtIndex !== undefined
        ? Math.max(0, Math.min(baseClips.length, insertAtIndex))
        : baseClips.length;
    baseClips.splice(idx, 0, newClip);
    const reindexed = baseClips.map((c, i) => ({ ...c, rank: i + 1 }));
    const { duration, reelTemplate } = syncReelTiming(reindexed, state.reelTemplate, state.duration);
    set({
      clips: reindexed,
      originalVideoUrl: reindexed[0]?.url || asset.url,
      duration,
      reelTemplate,
      selectedClipId: newClip.id,
      hasUnsavedChanges: true,
    });
  },

  alignClipsToVoiceover: () => {
    const state = get();
    const rawVo = state.audioDuration || 0;
    const voStart = Math.max(0, state.audioTrimStart || 0);
    const voEnd =
      state.audioTrimEnd && state.audioTrimEnd > voStart + 0.1
        ? state.audioTrimEnd
        : rawVo;
    const targetVoDur = Math.max(0, voEnd - voStart);
    if (targetVoDur <= 0.5 || state.clips.length === 0) {
      return false;
    }
    state.pushHistory();
    const xfade = state.reelTemplate.enabled ? REEL_XFADE_SEC : 0;
    const fitted = fitClipsToTargetDuration(state.clips, targetVoDur, xfade).map((c, i) => ({
      ...c,
      rank: i + 1,
    }));
    const { duration, reelTemplate } = syncReelTiming(fitted, state.reelTemplate, state.duration);
    set({
      clips: fitted,
      duration,
      reelTemplate,
      hasUnsavedChanges: true,
    });
    return true;
  },

  setBgmUrl: (bgmUrl) => {
    get().pushHistory();
    set({
      bgmUrl,
      bgmDuration: bgmUrl === get().bgmUrl ? get().bgmDuration : null,
      bgmTrimStart: 0,
      bgmTrimEnd: null,
      hasUnsavedChanges: true,
    });
  },
  setBgmDuration: (bgmDuration) =>
    set((state) => ({
      bgmDuration,
      bgmTrimEnd:
        state.bgmTrimEnd && bgmDuration && state.bgmTrimEnd > bgmDuration
          ? bgmDuration
          : state.bgmTrimEnd,
    })),
  setAudioTrim: (start, end, skipHistory = false) => {
    if (!skipHistory) get().pushHistory();
    const state = get();
    const maxDur = state.audioDuration && state.audioDuration > 0 ? state.audioDuration : Infinity;
    const safeStart = Number(Math.max(0, Math.min(maxDur - 0.2, start)).toFixed(2));
    const safeEnd =
      end !== null && end !== undefined
        ? Number(Math.max(safeStart + 0.2, Math.min(maxDur, end)).toFixed(2))
        : null;
    set({
      audioTrimStart: safeStart,
      audioTrimEnd: safeEnd,
      hasUnsavedChanges: true,
    });
  },
  setBgmTrim: (start, end, skipHistory = false) => {
    if (!skipHistory) get().pushHistory();
    const state = get();
    const maxDur = state.bgmDuration && state.bgmDuration > 0 ? state.bgmDuration : Infinity;
    const safeStart = Number(Math.max(0, Math.min(maxDur - 0.2, start)).toFixed(2));
    const safeEnd =
      end !== null && end !== undefined
        ? Number(Math.max(safeStart + 0.2, Math.min(maxDur, end)).toFixed(2))
        : null;
    set({
      bgmTrimStart: safeStart,
      bgmTrimEnd: safeEnd,
      hasUnsavedChanges: true,
    });
  },
  setBgmVolume: (bgmVolume) => set({ bgmVolume, hasUnsavedChanges: true }),
  setEnableAntiCopyright: (enableAntiCopyright) => set({ enableAntiCopyright, hasUnsavedChanges: true }),
  setAspectRatio: (aspectRatio) => set({ aspectRatio, hasUnsavedChanges: true }),
  setReelTemplate: (reelTemplate) => set((state) => {
    const synced = syncReelTiming(state.clips, reelTemplate, state.duration);
    return { ...synced, hasUnsavedChanges: true };
  }),
  updateReelTemplate: (updates) => set((state) => {
    const nextReel = { ...state.reelTemplate, ...updates };
    const synced =
      updates.outroDuration !== undefined ||
      updates.outroEnabled !== undefined ||
      updates.enabled !== undefined
        ? syncReelTiming(state.clips, nextReel, state.duration)
        : { reelTemplate: nextReel, duration: state.duration };
    return {
      reelTemplate: synced.reelTemplate,
      duration: synced.duration,
      hasUnsavedChanges: true,
    };
  }),

  setOriginalVideo: (url) => {
    const proxiedUrl = url.includes('drive.google.com')
      ? `/api/video-proxy?url=${encodeURIComponent(url)}`
      : url;

    set({
      originalVideoUrl: proxiedUrl,
      hasUnsavedChanges: true,
      currentTime: 0,
      bufferState: { ...initialBufferState, isBuffering: true }
    });

    // Trigger preload
    get().preloadMedia();
  },

  addMediaToLibrary: (file, url) => set((state) => {
    const isVideo = file.type.startsWith('video');
    const exists = state.mediaLibrary.some((m) => m.name === file.name && m.url === url);
    if (exists) return {};

    return {
      mediaLibrary: [
        ...state.mediaLibrary,
        {
          id: Math.random().toString(36).substr(2, 9),
          url,
          type: isVideo ? 'video' : 'image',
          name: file.name,
          duration: undefined,
          thumbnail: undefined,
        },
      ],
      hasUnsavedChanges: true,
    };
  }),

  addDirectMediaItem: (asset) => set((state) => ({
    mediaLibrary: [
      asset,
      ...state.mediaLibrary.filter(m => m.id !== asset.id)
    ],
    originalVideoUrl: asset.type === 'video' ? asset.url : state.originalVideoUrl,
    duration: asset.duration && asset.duration > 0 ? asset.duration : state.duration,
    hasUnsavedChanges: true
  })),

  setDuration: (duration) => {
    const validDuration = Math.max(0.1, duration);
    set({
      duration: validDuration,
      hasUnsavedChanges: true
    });
  },

  // ========== SCRIPT MANAGEMENT ==========

  setScript: (script) => {
    set({
      generatedScript: script,
      hasUnsavedChanges: true
    });
  },

  appendScript: (text) => set((state) => ({
    generatedScript: state.generatedScript + text,
    hasUnsavedChanges: true
  })),

  // ========== CAPTIONS MANAGEMENT ==========

  setCaptions: (captions) => {
    set({
      captions,
      hasUnsavedChanges: true
    });
  },

  updateCaption: (index, updates, skipHistory = false) => {
    if (!skipHistory) get().pushHistory();
    set((state) => {
      const newCaptions = [...state.captions];
      const existing = newCaptions[index];
      if (existing) {
        const merged = { ...existing, ...updates };
        if (
          (updates.text !== undefined && updates.words === undefined) ||
          ((updates.start !== undefined || updates.end !== undefined) && updates.words === undefined)
        ) {
          merged.words = buildWordsFromText(merged.text, merged.start, merged.end);
        }
        newCaptions[index] = merged;
      }
      return { captions: newCaptions, hasUnsavedChanges: true };
    });
  },

  addCaption: (caption) => {
    get().pushHistory();
    set((state) => {
      const item: Caption = {
        ...caption,
        words: caption.words && caption.words.length > 0
          ? caption.words
          : buildWordsFromText(caption.text, caption.start, caption.end),
      };
      const next = [...state.captions, item].sort((a, b) => a.start - b.start);
      return { captions: next, hasUnsavedChanges: true };
    });
  },

  removeCaption: (index) => {
    get().pushHistory();
    set((state) => ({
      captions: state.captions.filter((_, i) => i !== index),
      selectedCaptionIndex: state.selectedCaptionIndex === index ? null : state.selectedCaptionIndex,
      hasUnsavedChanges: true,
    }));
  },

  splitCaption: (index) => {
    get().pushHistory();
    set((state) => {
      const cap = state.captions[index];
      if (!cap) return {};
      const tokens = cap.text.trim().split(/\s+/).filter(Boolean);
      if (tokens.length < 2) return {};
      const midWord = Math.ceil(tokens.length / 2);
      const t1 = tokens.slice(0, midWord).join(' ');
      const t2 = tokens.slice(midWord).join(' ');
      const midTime = Number((cap.start + (cap.end - cap.start) * (midWord / tokens.length)).toFixed(2));
      const first: Caption = {
        start: cap.start,
        end: midTime,
        text: t1,
        words: buildWordsFromText(t1, cap.start, midTime),
        style: cap.style,
      };
      const second: Caption = {
        start: midTime,
        end: cap.end,
        text: t2,
        words: buildWordsFromText(t2, midTime, cap.end),
        style: cap.style,
      };
      const next = [...state.captions];
      next.splice(index, 1, first, second);
      return { captions: next, hasUnsavedChanges: true };
    });
  },

  mergeWithNextCaption: (index) => {
    get().pushHistory();
    set((state) => {
      const a = state.captions[index];
      const b = state.captions[index + 1];
      if (!a || !b) return {};
      const text = `${a.text.trim()} ${b.text.trim()}`.trim();
      const merged: Caption = {
        start: a.start,
        end: Math.max(a.end, b.end),
        text,
        words: buildWordsFromText(text, a.start, Math.max(a.end, b.end)),
        style: a.style,
      };
      const next = [...state.captions];
      next.splice(index, 2, merged);
      return { captions: next, hasUnsavedChanges: true };
    });
  },

  replaceInCaptions: (search, replace) => {
    if (!search) return 0;
    let count = 0;
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'gi');
    set((state) => {
      const next = state.captions.map((c) => {
        if (!regex.test(c.text)) return c;
        regex.lastIndex = 0;
        const newText = c.text.replace(regex, () => {
          count += 1;
          return replace;
        });
        return {
          ...c,
          text: newText,
          words: buildWordsFromText(newText, c.start, c.end),
        };
      });
      return { captions: next, hasUnsavedChanges: count > 0 || state.hasUnsavedChanges };
    });
    return count;
  },

  setDefaultCaptionStyle: (style) => set((state) => ({
    defaultCaptionStyle: { ...state.defaultCaptionStyle, ...style },
    hasUnsavedChanges: true
  })),

  // ========== AUDIO MANAGEMENT ==========

  setAudio: (url, duration) => {
    get().pushHistory();
    set({
      audioUrl: url,
      audioDuration: duration,
      audioTrimStart: 0,
      audioTrimEnd: duration && duration > 0 ? Number(duration.toFixed(2)) : null,
      hasUnsavedChanges: true,
    });
  },

  clearAudio: () => {
    get().pushHistory();
    set({
      audioUrl: null,
      audioDuration: null,
      audioTrimStart: 0,
      audioTrimEnd: null,
      hasUnsavedChanges: true,
    });
  },

  setVoiceSettings: (settings) => set((state) => ({
    voiceSettings: { ...state.voiceSettings, ...settings },
    hasUnsavedChanges: true
  })),

  // ========== PLAYBACK CONTROLS ==========

  setIsPlaying: (isPlaying) => {
    const state = get();

    // Don't play if buffering
    if (isPlaying && state.bufferState.isBuffering) {
      console.warn('Cannot play while buffering');
      return;
    }

    if (isPlaying && state.currentTime >= state.duration) {
      set({ currentTime: 0, isPlaying: true });
    } else {
      set({ isPlaying });
    }
  },

  setCurrentTime: (time) => {
    const state = get();
    const clampedTime = Math.max(0, Math.min(state.duration, time));

    if (clampedTime >= state.duration && state.isPlaying) {
      set({ currentTime: state.duration, isPlaying: false });
    } else {
      set({ currentTime: clampedTime });
    }
  },

  setZoomLevel: (zoomLevel) => {
    const clamped = Math.max(10, Math.min(300, zoomLevel));
    set({ zoomLevel: clamped });
  },

  setPlaybackSpeed: (speed) => {
    const validSpeed = Math.max(0.25, Math.min(2.0, speed));
    set({ playbackSpeed: validSpeed });
  },

  setVolume: (volume) => {
    const clamped = Math.max(0, Math.min(1, volume));
    set({ volume: clamped, isMuted: clamped === 0 });
  },

  setIsMuted: (isMuted) => set({ isMuted }),

  // ========== BUFFER MANAGEMENT ==========

  setBufferState: (updates) => set((state) => ({
    bufferState: { ...state.bufferState, ...updates }
  })),

  resetBuffer: () => set({
    bufferState: initialBufferState
  }),

  preloadMedia: async () => {
    const state = get();

    set({ bufferState: { ...state.bufferState, isBuffering: true, bufferProgress: 0 } });

    const promises: Promise<void>[] = [];

    // Preload video
    if (state.originalVideoUrl) {
      promises.push(
        new Promise((resolve) => {
          const video = document.createElement('video');
          video.preload = 'auto';
          video.crossOrigin = 'anonymous';
          video.src = state.originalVideoUrl!;

          const timer = setTimeout(() => resolve(), 5000);
          video.addEventListener('canplaythrough', () => {
            clearTimeout(timer);
            set((s) => ({
              bufferState: { ...s.bufferState, videoReady: true }
            }));
            resolve();
          });

          video.addEventListener('error', () => {
            clearTimeout(timer);
            console.error('Video preload failed');
            resolve();
          });

          video.load();
        })
      );
    }

    // Preload audio
    if (state.audioUrl) {
      promises.push(
        new Promise((resolve) => {
          const audio = new Audio();
          audio.preload = 'auto';
          audio.crossOrigin = 'anonymous';
          audio.src = state.audioUrl!;

          const timer = setTimeout(() => resolve(), 5000);
          audio.addEventListener('canplaythrough', () => {
            clearTimeout(timer);
            set((s) => ({
              bufferState: { ...s.bufferState, audioReady: true }
            }));
            resolve();
          });

          audio.addEventListener('error', () => {
            clearTimeout(timer);
            console.error('Audio preload failed');
            resolve();
          });

          audio.load();
        })
      );
    }

    await Promise.all(promises);

    set((s) => ({
      bufferState: {
        ...s.bufferState,
        isBuffering: false,
        bufferProgress: 100
      }
    }));
  },

  // ========== QUALITY MANAGEMENT ==========

  setPlaybackQuality: (quality) => set({ playbackQuality: quality }),

  // ========== PROJECT MANAGEMENT ==========

  saveProject: () => {
    const state = get();
    const projectData: Project = {
      id: state.id,
      name: state.name,
      originalVideoUrl: state.originalVideoUrl,
      clips: state.clips,
      mediaLibrary: state.mediaLibrary,
      generatedScript: state.generatedScript,
      captions: state.captions,
      audioUrl: state.audioUrl,
      audioDuration: state.audioDuration,
      audioTrimStart: state.audioTrimStart,
      audioTrimEnd: state.audioTrimEnd,
      bgmUrl: state.bgmUrl,
      bgmDuration: state.bgmDuration,
      bgmTrimStart: state.bgmTrimStart,
      bgmTrimEnd: state.bgmTrimEnd,
      bgmVolume: state.bgmVolume,
      enableAntiCopyright: state.enableAntiCopyright,
      aspectRatio: state.aspectRatio,
      reelTemplate: state.reelTemplate,
      voiceSettings: state.voiceSettings,
      defaultCaptionStyle: state.defaultCaptionStyle,
      duration: state.duration,
      lastSaved: new Date(),
    };

    localStorage.setItem(`aura-project-${state.id}`, JSON.stringify(projectData));

    const projectsList = JSON.parse(localStorage.getItem('aura-projects') || '[]');
    const existingIndex = projectsList.findIndex((p: { id: string }) => p.id === state.id);

    const projectMeta = {
      id: state.id,
      name: state.name,
      thumbnail: state.clips?.[0]?.thumbnail || '',
      lastEdited: new Date(),
      duration: state.duration,
    };

    if (existingIndex >= 0) {
      projectsList[existingIndex] = projectMeta;
    } else {
      projectsList.unshift(projectMeta);
    }

    localStorage.setItem('aura-projects', JSON.stringify(projectsList));
    set({ hasUnsavedChanges: false, lastSaved: new Date() });
  },

  loadProject: (projectId) => {
    const projectData = localStorage.getItem(`aura-project-${projectId}`);

    if (projectData) {
      const project: Project = JSON.parse(projectData);
      const hasProjectClips = !!(project.clips && project.clips.length > 0);
      const xfade = project.reelTemplate?.enabled ? REEL_XFADE_SEC : 0;
      const baseClipDur = hasProjectClips
        ? getEffectiveClipsDuration(project.clips!, xfade)
        : (project.duration || 60);
      const outroDur = hasProjectClips && project.reelTemplate?.enabled && project.reelTemplate?.outroEnabled
        ? (project.reelTemplate.outroDuration || 5.0)
        : 0;
      const computedDuration = hasProjectClips ? Number((baseClipDur + outroDur).toFixed(2)) : (project.duration || 60);

      set({
        ...project,
        clips: project.clips || [],
        bgmUrl: project.bgmUrl || null,
        bgmVolume: project.bgmVolume ?? 0.22,
        enableAntiCopyright: project.enableAntiCopyright ?? true,
        aspectRatio: project.aspectRatio || '16:9',
        reelTemplate: project.reelTemplate
          ? {
              ...defaultReelTemplate,
              ...project.reelTemplate,
              outroStart: hasProjectClips ? Number(baseClipDur.toFixed(2)) : project.reelTemplate.outroStart,
            }
          : defaultReelTemplate,
        defaultCaptionStyle: { ...defaultCaptionStyle, ...(project.defaultCaptionStyle || {}) },
        duration: computedDuration,
        mediaLibrary: project.mediaLibrary || [],
        audioDuration: project.audioDuration || null,
        audioTrimStart: project.audioTrimStart ?? 0,
        audioTrimEnd: project.audioTrimEnd ?? (project.audioDuration || null),
        bgmDuration: project.bgmDuration ?? null,
        bgmTrimStart: project.bgmTrimStart ?? 0,
        bgmTrimEnd: project.bgmTrimEnd ?? null,
        isPlaying: false,
        currentTime: 0,
        fps: 30,
        zoomLevel: 30,
        playbackSpeed: 1.0,
        hasUnsavedChanges: false,
        isAutoSaving: false,
        bufferState: initialBufferState,
        playbackQuality: 'auto',
      });

      // Preload after loading
      get().preloadMedia();
    } else {
      set({
        ...initialState,
        id: projectId,
        hasUnsavedChanges: false,
      });
    }
  },

  updateProjectName: (name) => set({ name, hasUnsavedChanges: true }),

  resetProject: () => set(initialState),
}));