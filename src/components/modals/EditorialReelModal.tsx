'use client';

import React, { useEffect, useState, useRef } from 'react';
import {
  X,
  UploadCloud,
  Film,
  Mic,
  Music,
  Sparkles,
  Loader2,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Trash2,
  Wand2,
  CheckCircle2,
  Volume2,
  RefreshCw,
  Plus,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  Caption,
  CaptionPreset,
  CaptionStyle,
  ReelTemplateConfig,
  TimelineClip,
  buildWordsFromText,
  defaultReelTemplate,
} from '@/core/stores/useTimelineStore';
import { extractTimestampedFrames } from '@/core/utils/frameExtractor';
import {
  fileToDataUrl,
  isVercelBlobConfiguredClient,
  uploadMediaFile,
} from '@/lib/clientUpload';
import {
  REEL_XFADE_SEC,
  fitClipsToTargetDuration,
  getEffectiveClipsDuration,
} from '@/core/utils/timelineMath';

interface EditorialReelModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface LocalMediaClip {
  id: string;
  file: File;
  name: string;
  duration: number;
  serverUrl?: string;
  dataUrl?: string;
  frames?: Array<{ time: number; dataUrl: string }>;
}

interface InspectedVoPart {
  index: number;
  name: string;
  url: string;
  dataUrl?: string;
  duration: number;
  trimStart: number;
  trimEnd: number;
  pauseAfter: number;
  transcript: string;
  segments?: Array<{
    start: number;
    end: number;
    text: string;
    words?: Array<{ word: string; start: number; end: number }>;
  }>;
}

interface PlannedVideoClip {
  clipIndex: number;
  trimStart: number;
  trimEnd: number;
  hookZoom: boolean;
  reason: string;
}

export const CAPTION_PRESET_STYLES: Record<
  CaptionPreset,
  { label: string; desc: string; style: CaptionStyle }
> = {
  'editorial-gold': {
    label: 'Editorial Gold',
    desc: 'Inter Bold + Gold word highlight',
    style: {
      color: '#FFFFFF',
      fontSize: 46,
      fontFamily: 'Inter, sans-serif',
      fontWeight: 'bold',
      textAlign: 'center',
      backgroundColor: 'transparent',
      position: 'bottom',
      opacity: 1,
      preset: 'editorial-gold',
      highlightColor: '#F5C443',
      shadow: true,
    },
  },
  'warm-serif': {
    label: 'Warm Serif',
    desc: 'Fraunces Serif + Gold highlight',
    style: {
      color: '#FFFFFF',
      fontSize: 46,
      fontFamily: 'Fraunces, serif',
      fontWeight: 'bold',
      textAlign: 'center',
      backgroundColor: 'transparent',
      position: 'bottom',
      opacity: 1,
      preset: 'warm-serif',
      highlightColor: '#F5C443',
      shadow: true,
    },
  },
  'clean-tech': {
    label: 'Clean Tech',
    desc: 'Inter Tight + Sky Blue highlight',
    style: {
      color: '#FFFFFF',
      fontSize: 44,
      fontFamily: 'Inter Tight, sans-serif',
      fontWeight: 'bold',
      textAlign: 'center',
      backgroundColor: 'transparent',
      position: 'bottom',
      opacity: 1,
      preset: 'clean-tech',
      highlightColor: '#4F9CF0',
      shadow: true,
    },
  },
  'classic-pill': {
    label: 'Classic Pill',
    desc: 'DM Sans + Dark pill backdrop',
    style: {
      color: '#FFFFFF',
      fontSize: 40,
      fontFamily: 'DM Sans, sans-serif',
      fontWeight: 'bold',
      textAlign: 'center',
      backgroundColor: 'rgba(10, 14, 22, 0.72)',
      position: 'bottom',
      opacity: 1,
      preset: 'classic-pill',
      highlightColor: '#F5C443',
      shadow: true,
    },
  },
  'minimal-white': {
    label: 'Minimal White',
    desc: 'Clean white subtitles only',
    style: {
      color: '#FFFFFF',
      fontSize: 42,
      fontFamily: 'Inter, sans-serif',
      fontWeight: 'bold',
      textAlign: 'center',
      backgroundColor: 'transparent',
      position: 'bottom',
      opacity: 1,
      preset: 'minimal-white',
      highlightColor: '#FFFFFF',
      shadow: true,
    },
  },
  'emerald-deen': {
    label: 'Emerald Deen',
    desc: 'Inter Bold + Fresh Emerald highlight',
    style: {
      color: '#FFFFFF',
      fontSize: 46,
      fontFamily: 'Inter, sans-serif',
      fontWeight: 'bold',
      textAlign: 'center',
      backgroundColor: 'transparent',
      position: 'bottom',
      opacity: 1,
      preset: 'emerald-deen',
      highlightColor: '#34D399',
      shadow: true,
    },
  },
  'royal-cream': {
    label: 'Royal Cream',
    desc: 'Fraunces Cream + Amber Gold glow',
    style: {
      color: '#FEF3C7',
      fontSize: 46,
      fontFamily: 'Fraunces, serif',
      fontWeight: 'bold',
      textAlign: 'center',
      backgroundColor: 'transparent',
      position: 'bottom',
      opacity: 1,
      preset: 'royal-cream',
      highlightColor: '#FBBF24',
      shadow: true,
    },
  },
  'bold-impact': {
    label: 'Bold Impact',
    desc: 'Large Viral Yellow highlight',
    style: {
      color: '#FFFFFF',
      fontSize: 50,
      fontFamily: 'Inter, sans-serif',
      fontWeight: 'bold',
      textAlign: 'center',
      backgroundColor: 'transparent',
      position: 'bottom',
      opacity: 1,
      preset: 'bold-impact',
      highlightColor: '#FFE600',
      shadow: true,
    },
  },
  'crimson-pulse': {
    label: 'Crimson Rose',
    desc: 'DM Sans + Dark Glass Pill & Rose',
    style: {
      color: '#FFFFFF',
      fontSize: 42,
      fontFamily: 'DM Sans, sans-serif',
      fontWeight: 'bold',
      textAlign: 'center',
      backgroundColor: 'rgba(18, 10, 16, 0.78)',
      position: 'bottom',
      opacity: 1,
      preset: 'crimson-pulse',
      highlightColor: '#FB7185',
      shadow: true,
    },
  },
  'cinema-slate': {
    label: 'Cinema Slate',
    desc: 'Inter Tight + Frosted Slate Pill',
    style: {
      color: '#F8FAFC',
      fontSize: 42,
      fontFamily: 'Inter Tight, sans-serif',
      fontWeight: 'bold',
      textAlign: 'center',
      backgroundColor: 'rgba(15, 23, 42, 0.74)',
      position: 'bottom',
      opacity: 1,
      preset: 'cinema-slate',
      highlightColor: '#93C5FD',
      shadow: true,
    },
  },
};

function readMediaDuration(file: File, kind: 'video' | 'audio'): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(kind);
    el.preload = 'metadata';
    const done = (dur: number) => {
      el.pause();
      el.removeAttribute('src');
      el.load();
      el.remove();
      URL.revokeObjectURL(url);
      resolve(dur > 0 && isFinite(dur) ? dur : 5);
    };
    el.onloadedmetadata = () => done(el.duration);
    el.onerror = () => done(5);
    el.src = url;
    el.load();
  });
}

async function uploadLocalFile(file: File): Promise<string> {
  const { localUrl } = await uploadMediaFile(file, { localOnly: true });
  return localUrl;
}

export const EditorialReelModal: React.FC<EditorialReelModalProps> = ({ isOpen, onClose }) => {
  const router = useRouter();
  const videoInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const bgmInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Media & Prompt
  const [videoClips, setVideoClips] = useState<LocalMediaClip[]>([]);
  const [voiceClips, setVoiceClips] = useState<LocalMediaClip[]>([]);
  const [useVideoAudio, setUseVideoAudio] = useState(false);
  const [muteOriginalVideo, setMuteOriginalVideo] = useState(true);
  const [bgmFile, setBgmFile] = useState<{ file: File; name: string; duration: number; normalizedUrl?: string } | null>(null);
  const [bgmVolume, setBgmVolume] = useState(0.22);

  const [dayLabel, setDayLabel] = useState('DAY 1');
  const [hookTitle, setHookTitle] = useState('RIJAL UL FAJR');
  const [locationLabel, setLocationLabel] = useState('HOUSING BOARD, MAPUSA GOA');
  const [instructionPrompt, setInstructionPrompt] = useState('');
  const [transcriptionProvider, setTranscriptionProvider] = useState<'hybrid' | 'groq' | 'deepgram'>('hybrid');
  const [language, setLanguage] = useState<'auto' | 'en' | 'hi'>('auto');
  const [romanize, setRomanize] = useState(true);

  // Step 2: AI Analyzed Storyboard & Arrangement Plan
  const [directorNotes, setDirectorNotes] = useState('');
  const [clipDescriptions, setClipDescriptions] = useState<Record<number, string>>({});
  const [plannedVo, setPlannedVo] = useState<InspectedVoPart[]>([]);
  const [plannedVideo, setPlannedVideo] = useState<PlannedVideoClip[]>([]);
  const [allInspectedVo, setAllInspectedVo] = useState<InspectedVoPart[]>([]);
  const [rearrangeFeedback, setRearrangeFeedback] = useState('');
  const [normalizedBgmUrl, setNormalizedBgmUrl] = useState<string | null>(null);

  // Step 3: Outro, Badge Sizes & Caption Style
  const [badgeSwitchTime, setBadgeSwitchTime] = useState(7.5);
  const [hookFontSize, setHookFontSize] = useState(36);
  const [locationFontSize, setLocationFontSize] = useState(30);
  const [outroEnabled, setOutroEnabled] = useState(true);
  const [outroDurationSec, setOutroDurationSec] = useState(5.0);
  const [outroTop1, setOutroTop1] = useState('Neend toh sab ki');
  const [outroTop2, setOutroTop2] = useState('poori ho jaati hai...');
  const [outroPunch1, setOutroPunch1] = useState('Lekin muqaddar unhi ka jagta hai');
  const [outroPunch2, setOutroPunch2] = useState('jo Fajr mein uth jaate hain.');
  const [outroFooter, setOutroFooter] = useState('INSHAALLAH KAL FAJR MEIN MULAQAT HOGI');
  const [captionPreset, setCaptionPreset] = useState<CaptionPreset>('editorial-gold');

  // Progress
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusStep, setStatusStep] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [missingCloudBlob, setMissingCloudBlob] = useState(false);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const isLocalHost =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (isLocalHost) return;
    isVercelBlobConfiguredClient().then((ok) => {
      if (!ok) setMissingCloudBlob(true);
    });
  }, [isOpen]);

  if (!isOpen) return null;

  const totalVideoDur = videoClips.reduce((s, c) => s + c.duration, 0);
  const totalVoiceDur = voiceClips.reduce((s, c) => s + c.duration, 0);

  const handleVideosSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const added: LocalMediaClip[] = [];
    for (const file of files) {
      const duration = await readMediaDuration(file, 'video');
      added.push({
        id: Math.random().toString(36).slice(2, 9),
        file,
        name: file.name,
        duration,
      });
    }
    setVideoClips((prev) => [...prev, ...added]);
    e.target.value = '';
  };

  const handleVoiceSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const added: LocalMediaClip[] = [];
    for (const file of files) {
      const isVid = file.type.startsWith('video') || file.name.toLowerCase().endsWith('.mp4');
      const duration = await readMediaDuration(file, isVid ? 'video' : 'audio');
      added.push({
        id: Math.random().toString(36).slice(2, 9),
        file,
        name: file.name,
        duration,
      });
    }
    setVoiceClips((prev) => [...prev, ...added]);
    setUseVideoAudio(false);
    e.target.value = '';
  };

  const handleBgmSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVid = file.type.startsWith('video') || file.name.toLowerCase().endsWith('.mp4');
    const duration = await readMediaDuration(file, isVid ? 'video' : 'audio');
    setBgmFile({ file, name: file.name, duration });
    setNormalizedBgmUrl(null);
    e.target.value = '';
  };

  // STEP 1 -> STEP 2: Upload media, inspect EVERY VO clip, view EVERY video clip with Gemini, propose arranged storyboard
  const handleAnalyzeWithAi = async () => {
    if (videoClips.length === 0) {
      setErrorMsg('Upload at least one video clip first.');
      return;
    }
    setErrorMsg(null);
    setIsProcessing(true);

    try {
      // 1. Upload videos, VO clips, and BGM in parallel (+ small dataUrl fallbacks for stateless hosts)
      setStatusStep(`1/4 Uploading ${videoClips.length} video(s) & ${voiceClips.length} voiceover(s)...`);
      const [uploadedVideos, uploadedVoEntries, rawBgmUrl, bgmSmallDataUrl] = await Promise.all([
        Promise.all(
          videoClips.map(async (c) => ({
            ...c,
            serverUrl: c.serverUrl || (await uploadLocalFile(c.file)),
          }))
        ),
        !useVideoAudio && voiceClips.length > 0
          ? Promise.all(
              voiceClips.map(async (vc) => ({
                url: vc.serverUrl || (await uploadLocalFile(vc.file)),
                dataUrl:
                  vc.dataUrl ||
                  (vc.file.size <= 3_000_000 ? await fileToDataUrl(vc.file).catch(() => undefined) : undefined),
              }))
            )
          : Promise.resolve([] as Array<{ url: string; dataUrl?: string }>),
        bgmFile ? uploadLocalFile(bgmFile.file) : Promise.resolve(null),
        bgmFile && bgmFile.file.size <= 3_000_000
          ? fileToDataUrl(bgmFile.file).catch(() => null)
          : Promise.resolve(null),
      ]);

      const uploadedVoUrls = uploadedVoEntries.map((v) => v.url);
      const uploadedVoDataUrls = uploadedVoEntries.map((v) => v.dataUrl || null);

      // 2. Extract timestamped frames from EVERY uploaded video clip + normalize BGM
      setStatusStep(`2/4 Extracting frames from all ${uploadedVideos.length} video clips...`);
      const framesPerClip = uploadedVideos.length > 8 ? 3 : 4;
      const [clipsWithFrames, normBgm] = await Promise.all([
        Promise.all(
          uploadedVideos.map(async (vc, idx) => {
            if (vc.frames && vc.frames.length > 0) return { ...vc, idx };
            try {
              const frames = await extractTimestampedFrames(vc.file, framesPerClip, 320, 180);
              return { ...vc, idx, frames };
            } catch {
              return { ...vc, idx, frames: [] };
            }
          })
        ),
        rawBgmUrl
          ? fetch('/api/audio/inspect', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'normalize_bgm',
                bgmUrl: rawBgmUrl,
                bgmDataUrl: bgmSmallDataUrl,
              }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((d) => d?.url || rawBgmUrl)
              .catch(() => rawBgmUrl)
          : Promise.resolve(null),
      ]);

      setVideoClips(clipsWithFrames);
      setNormalizedBgmUrl(normBgm);

      // 3. Inspect & transcribe EVERY individual voiceover clip
      let inspectedVoList: InspectedVoPart[] = [];
      if (uploadedVoUrls.length > 0) {
        setStatusStep(`3/4 Transcribing & trimming all ${uploadedVoUrls.length} voiceover part(s)...`);
        const voInspectRes = await fetch('/api/audio/inspect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'inspect_vo',
            audioUrls: uploadedVoUrls,
            audioDataUrls: uploadedVoDataUrls,
            provider: transcriptionProvider,
            language,
            romanize,
            instruction: `Day: ${dayLabel}. Hook: ${hookTitle}. Masjid: ${locationLabel}. ${instructionPrompt}`,
          }),
        });
        if (!voInspectRes.ok) {
          throw new Error('Failed to transcribe voiceover parts.');
        }
        const voInspectData = await voInspectRes.json();
        inspectedVoList = (voInspectData.parts || []).map((p: InspectedVoPart, idx: number) => ({
          ...p,
          dataUrl: uploadedVoEntries[idx]?.dataUrl,
          name: voiceClips[idx]?.name || `VO #${idx + 1}`,
          pauseAfter: 0.35,
        }));
      }
      setAllInspectedVo(inspectedVoList);

      // 4. Ask Gemini 2.5 Flash Director to inspect all clip frames + VO transcripts & arrange the reel
      setStatusStep('4/4 Gemini AI finding best moments & arranging storyboard...');
      const planRes = await fetch('/api/ai/reel-director-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clips: clipsWithFrames.map((c, idx) => ({
            index: idx,
            name: c.name,
            duration: c.duration,
            frames: c.frames || [],
          })),
          voParts: inspectedVoList.map((v) => ({
            index: v.index,
            name: v.name,
            duration: v.duration,
            trimStart: v.trimStart,
            trimEnd: v.trimEnd,
            transcript: v.transcript,
          })),
          dayLabel: dayLabel.trim(),
          hookTitle: hookTitle.trim(),
          locationLabel: locationLabel.trim(),
          instructionPrompt: instructionPrompt.trim(),
        }),
      });

      if (!planRes.ok) {
        const errJ = await planRes.json().catch(() => ({}));
        throw new Error(errJ.error || 'AI Storyboard Director failed.');
      }

      const plan = await planRes.json();
      applyDirectorPlan(plan, inspectedVoList);
      setStep(2);
    } catch (err: unknown) {
      const e = err as { message?: string };
      setErrorMsg(e?.message || 'AI analysis failed. Please check API keys and try again.');
    } finally {
      setIsProcessing(false);
      setStatusStep('');
    }
  };

  const alignPlannedVideoToDuration = (
    seq: PlannedVideoClip[],
    targetEffectiveDur: number,
    sources: LocalMediaClip[] = videoClips
  ): PlannedVideoClip[] => {
    if (seq.length === 0 || targetEffectiveDur <= 0.5 || sources.length === 0) return seq;

    const toClipLike = (item: PlannedVideoClip) => ({
      ...item,
      start: item.trimStart,
      end: item.trimEnd,
      sourceDuration: sources[item.clipIndex]?.duration || item.trimEnd,
    });

    let working = fitClipsToTargetDuration(seq.map(toClipLike), targetEffectiveDur, REEL_XFADE_SEC).map(
      (c) => ({
        clipIndex: c.clipIndex,
        trimStart: c.start,
        trimEnd: c.end,
        hookZoom: c.hookZoom,
        reason: c.reason,
      })
    );

    let eff = getEffectiveClipsDuration(
      working.map((w) => ({ start: w.trimStart, end: w.trimEnd })),
      REEL_XFADE_SEC
    );

    // If still shorter than target VO duration, append unused source clips (or loop longest unused slices)
    let guard = 0;
    while (eff < targetEffectiveDur - 0.35 && guard < sources.length * 2) {
      guard++;
      const usedSet = new Set(working.map((w) => w.clipIndex));
      const unusedIdx = sources.findIndex((_, i) => !usedSet.has(i));
      const pickIdx = unusedIdx !== -1 ? unusedIdx : guard % sources.length;
      const src = sources[pickIdx];
      if (!src) break;
      const remainNeeded = targetEffectiveDur - eff + REEL_XFADE_SEC;
      const segDur = Math.min(src.duration, Math.max(1.2, Math.min(4.5, remainNeeded)));
      working.push({
        clipIndex: pickIdx,
        trimStart: 0,
        trimEnd: Number(segDur.toFixed(2)),
        hookZoom: false,
        reason: unusedIdx !== -1 ? 'Added highlight to match voiceover' : 'Extended pacing to match voiceover',
      });
      working = fitClipsToTargetDuration(working.map(toClipLike), targetEffectiveDur, REEL_XFADE_SEC).map(
        (c) => ({
          clipIndex: c.clipIndex,
          trimStart: c.start,
          trimEnd: c.end,
          hookZoom: c.hookZoom,
          reason: c.reason,
        })
      );
      eff = getEffectiveClipsDuration(
        working.map((w) => ({ start: w.trimStart, end: w.trimEnd })),
        REEL_XFADE_SEC
      );
    }

    return working;
  };

  const applyDirectorPlan = (
    plan: {
      directorNotes?: string;
      clipDescriptions?: Array<{ clipIndex: number; summary: string }>;
      voPlan?: Array<{
        voIndex: number;
        trimStart: number;
        trimEnd: number;
        pauseAfter: number;
        cleanedTranscript: string;
      }>;
      videoSequence?: PlannedVideoClip[];
      dayLabel?: string;
      hookTitle?: string;
      locationLabel?: string;
      badgeSwitchTime?: number;
      outroTopLines?: [string, string];
      outroPunchLines?: [string, string];
      outroFooter?: string;
    },
    voSource: InspectedVoPart[]
  ) => {
    setDirectorNotes(plan.directorNotes || '');
    const descMap: Record<number, string> = {};
    for (const d of plan.clipDescriptions || []) {
      descMap[d.clipIndex] = d.summary;
    }
    setClipDescriptions(descMap);

    let finalVoList: InspectedVoPart[] = [];
    if (Array.isArray(plan.voPlan) && voSource.length > 0) {
      const voMap = new Map(voSource.map((v) => [v.index, v]));
      finalVoList = plan.voPlan
        .filter((item) => voMap.has(item.voIndex))
        .map((item) => {
          const base = voMap.get(item.voIndex)!;
          return {
            ...base,
            trimStart: item.trimStart,
            trimEnd: item.trimEnd,
            pauseAfter: item.pauseAfter ?? 0.35,
            transcript: item.cleanedTranscript || base.transcript,
          };
        });
      setPlannedVo(finalVoList);
    }

    if (Array.isArray(plan.videoSequence)) {
      const voGoal = finalVoList.length > 0
        ? finalVoList.reduce(
            (s, v, idx) =>
              s + Math.max(0.3, v.trimEnd - v.trimStart) + (idx < finalVoList.length - 1 ? v.pauseAfter : 0),
            0.35
          )
        : 0;
      const aligned = voGoal > 0.5
        ? alignPlannedVideoToDuration(plan.videoSequence, voGoal, videoClips)
        : plan.videoSequence;
      setPlannedVideo(aligned);
    }

    if (plan.dayLabel) setDayLabel(plan.dayLabel);
    if (plan.hookTitle) setHookTitle(plan.hookTitle);
    if (plan.locationLabel) setLocationLabel(plan.locationLabel);
    if (plan.badgeSwitchTime) setBadgeSwitchTime(plan.badgeSwitchTime);
    if (plan.outroTopLines) {
      setOutroTop1(plan.outroTopLines[0] || '');
      setOutroTop2(plan.outroTopLines[1] || '');
    }
    if (plan.outroPunchLines) {
      setOutroPunch1(plan.outroPunchLines[0] || '');
      setOutroPunch2(plan.outroPunchLines[1] || '');
    }
    if (plan.outroFooter) setOutroFooter(plan.outroFooter);
  };

  // Re-arrange storyboard with AI using user's custom instructions
  const handleRearrangeWithAi = async () => {
    if (!rearrangeFeedback.trim()) return;
    setErrorMsg(null);
    setIsProcessing(true);
    setStatusStep('AI re-arranging storyboard from your instructions...');
    try {
      const planRes = await fetch('/api/ai/reel-director-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clips: videoClips.map((c, idx) => ({
            index: idx,
            name: c.name,
            duration: c.duration,
            frames: c.frames || [],
          })),
          voParts: (plannedVo.length > 0 ? plannedVo : allInspectedVo).map((v) => ({
            index: v.index,
            name: v.name,
            duration: v.duration,
            trimStart: v.trimStart,
            trimEnd: v.trimEnd,
            transcript: v.transcript,
          })),
          dayLabel: dayLabel.trim(),
          hookTitle: hookTitle.trim(),
          locationLabel: locationLabel.trim(),
          instructionPrompt: instructionPrompt.trim(),
          userFeedback: rearrangeFeedback.trim(),
        }),
      });
      if (!planRes.ok) throw new Error('Failed to re-arrange storyboard.');
      const plan = await planRes.json();
      applyDirectorPlan(plan, allInspectedVo.length > 0 ? allInspectedVo : plannedVo);
      setRearrangeFeedback('');
    } catch (err: unknown) {
      const e = err as { message?: string };
      setErrorMsg(e?.message || 'Could not re-arrange.');
    } finally {
      setIsProcessing(false);
      setStatusStep('');
    }
  };

  const movePlannedVo = (idx: number, dir: -1 | 1) => {
    setPlannedVo((prev) => {
      const next = [...prev];
      const t = idx + dir;
      if (t < 0 || t >= next.length) return prev;
      [next[idx], next[t]] = [next[t], next[idx]];
      return next;
    });
  };

  const movePlannedVideo = (idx: number, dir: -1 | 1) => {
    setPlannedVideo((prev) => {
      const next = [...prev];
      const t = idx + dir;
      if (t < 0 || t >= next.length) return prev;
      [next[idx], next[t]] = [next[t], next[idx]];
      return next;
    });
  };

  // STEP 3 -> BUILD FINAL POLISHED PROJECT
  const handleBuildFinalProject = async () => {
    if (plannedVideo.length === 0) {
      setErrorMsg('Please keep at least one video clip in the storyboard.');
      return;
    }

    setErrorMsg(null);
    setIsProcessing(true);

    try {
      // 1. Merge ordered & trimmed Voiceover parts into master VO + exact timeline offsets
      let mergedVoUrl: string | null = null;
      let mergedVoDur = 0;
      const finalCaptions: Caption[] = [];

      if (plannedVo.length > 0 && !useVideoAudio) {
        setStatusStep(`Merging ${plannedVo.length} trimmed voiceover parts...`);
        const mergeRes = await fetch('/api/audio/merge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            voItems: plannedVo.map((v) => ({
              url: v.url,
              dataUrl: v.dataUrl,
              trimStart: v.trimStart,
              trimEnd: v.trimEnd,
              pauseAfter: v.pauseAfter,
            })),
            leadSilence: 0.35,
          }),
        });
        if (!mergeRes.ok) {
          const mErr = await mergeRes.json().catch(() => ({}));
          throw new Error(mErr.error || 'Failed to merge voiceover parts.');
        }
        const mergeData = await mergeRes.json();
        mergedVoUrl = mergeData.url;
        mergedVoDur = Number(mergeData.duration || 0);

        // Map each VO part's transcript & words accurately onto the merged timeline!
        const offsets: Array<{ index: number; timelineStart: number; timelineEnd: number }> =
          mergeData.offsets || [];

        for (let i = 0; i < plannedVo.length; i++) {
          const vp = plannedVo[i];
          const off = offsets[i];
          if (!off || !vp.transcript.trim()) continue;

          // Split longer VO transcripts into clean 1-2 line caption chunks (max 6 words / 38 chars)
          const tokens = vp.transcript.trim().split(/\s+/).filter(Boolean);
          const segDur = Math.max(0.3, off.timelineEnd - off.timelineStart);

          // If segment words exist and text wasn't heavily altered, use original proportional word boundaries
          const chunks: string[][] = [];
          let cur: string[] = [];
          for (const w of tokens) {
            const nextLen = cur.reduce((s, x) => s + x.length + 1, 0) + w.length;
            const prevEndsPunct = cur.length > 0 && /[.?!।,]$/.test(cur[cur.length - 1]);
            if (cur.length > 0 && (cur.length >= 6 || nextLen > 38 || prevEndsPunct)) {
              chunks.push(cur);
              cur = [];
            }
            cur.push(w);
          }
          if (cur.length > 0) chunks.push(cur);

          const totalChars = tokens.reduce((s, t) => s + Math.max(1, t.length), 0);
          let cursor = off.timelineStart;
          for (const grp of chunks) {
            const grpChars = grp.reduce((s, t) => s + Math.max(1, t.length), 0);
            const grpDur = segDur * (grpChars / Math.max(1, totalChars));
            const cStart = Number(cursor.toFixed(2));
            const cEnd = Number((cursor + grpDur).toFixed(2));
            const text = grp.join(' ');
            finalCaptions.push({
              start: cStart,
              end: cEnd,
              text,
              words: buildWordsFromText(text, cStart, cEnd),
            });
            cursor += grpDur;
          }
        }
      } else if (useVideoAudio && videoClips[0]?.serverUrl) {
        setStatusStep('Extracting captions from video audio...');
        try {
          const trRes = await fetch('/api/ai/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mediaUrl: videoClips[0].serverUrl,
              provider: transcriptionProvider,
              language,
              romanize,
              instruction: `Day: ${dayLabel}. Hook: ${hookTitle}. Masjid: ${locationLabel}.`,
            }),
          });
          if (trRes.ok) {
            const d = await trRes.json();
            if (Array.isArray(d.captions)) finalCaptions.push(...d.captions);
          }
        } catch {
          // optional
        }
      }

      // 2. Build arranged TimelineClip[] aligned EXACTLY to combined voiceover duration
      const alignedPlanned =
        mergedVoDur > 0.5
          ? alignPlannedVideoToDuration(plannedVideo, mergedVoDur, videoClips)
          : plannedVideo;

      const timelineClips: TimelineClip[] = alignedPlanned.map((pv, idx) => {
        const src = videoClips[pv.clipIndex];
        return {
          id: `${src.id}_${idx}`,
          url: src.serverUrl || '',
          title: src.name,
          start: pv.trimStart,
          end: pv.trimEnd,
          sourceDuration: src.duration,
          rank: idx + 1,
          overlayText: pv.reason,
          thumbnail: src.frames?.[0]?.dataUrl,
        };
      });

      const effectiveVideoDur = getEffectiveClipsDuration(timelineClips, REEL_XFADE_SEC);
      const baseDur = effectiveVideoDur;
      const outroDur = outroEnabled ? Math.max(1, Number(outroDurationSec || 5.0)) : 0;
      const totalDuration = Number((baseDur + outroDur).toFixed(2));

      const projectId = Math.random().toString(36).substring(2, 9);
      const resolvedDay = dayLabel.trim().toUpperCase() || 'DAY 1';
      const resolvedHook = hookTitle.trim().toUpperCase() || 'RIJAL UL FAJR';
      const resolvedLoc = locationLabel.trim().toUpperCase() || 'HOUSING BOARD, MAPUSA GOA';

      const reelTemplate: ReelTemplateConfig = {
        ...defaultReelTemplate,
        enabled: true,
        dayLabel: resolvedDay,
        hookTitle: resolvedHook,
        locationLabel: resolvedLoc,
        hookFontSize,
        locationFontSize,
        badgeSwitchTime: Number(badgeSwitchTime || 7.5),
        muteOriginalVideoAudio: mergedVoUrl ? muteOriginalVideo : false,
        outroEnabled,
        outroStart: Number(baseDur.toFixed(2)),
        outroDuration: outroDur,
        outroTopLines: [outroTop1, outroTop2],
        outroPunchLines: [outroPunch1, outroPunch2],
        outroFooter: outroFooter.toUpperCase(),
        instructionPrompt: instructionPrompt.trim(),
        visualSummary: directorNotes,
      };

      const projectName = `${resolvedDay} • ${resolvedHook}`;
      const projectData = {
        id: projectId,
        name: projectName,
        originalVideoUrl: timelineClips[0]?.url || null,
        clips: timelineClips,
        mediaLibrary: videoClips.map((vc) => ({
          id: vc.id,
          url: vc.serverUrl || '',
          type: 'video',
          name: vc.name,
          duration: vc.duration,
          thumbnail: vc.frames?.[0]?.dataUrl,
        })),
        generatedScript: plannedVo.map((v) => v.transcript).join('\n'),
        captions: finalCaptions,
        audioUrl: mergedVoUrl,
        audioDuration: mergedVoDur || null,
        bgmUrl: normalizedBgmUrl,
        bgmVolume,
        enableAntiCopyright: false,
        aspectRatio: '9:16' as const,
        reelTemplate,
        voiceSettings: {
          voiceId: 'pNInz6obpgDQGcFmaJgB',
          speed: 1.0,
          pitch: 1.0,
          stability: 0.5,
          similarityBoost: 0.75,
        },
        defaultCaptionStyle: CAPTION_PRESET_STYLES[captionPreset].style,
        duration: totalDuration,
        lastSaved: new Date(),
      };

      const existingProjects = JSON.parse(localStorage.getItem('aura-projects') || '[]');
      localStorage.setItem(
        'aura-projects',
        JSON.stringify([
          {
            id: projectId,
            name: projectName,
            thumbnail: timelineClips[0]?.thumbnail || '',
            lastEdited: new Date(),
            duration: totalDuration,
          },
          ...existingProjects,
        ])
      );
      localStorage.setItem(`aura-project-${projectId}`, JSON.stringify(projectData));

      onClose();
      router.push(`/project/${projectId}`);
    } catch (err: unknown) {
      const e = err as { message?: string };
      setErrorMsg(e?.message || 'Failed to build final project.');
    } finally {
      setIsProcessing(false);
      setStatusStep('');
    }
  };

  const plannedVideoDur = getEffectiveClipsDuration(
    plannedVideo.map((p) => ({ start: p.trimStart, end: p.trimEnd })),
    REEL_XFADE_SEC
  );
  const plannedVoDur =
    plannedVo.length > 0
      ? plannedVo.reduce(
          (s, v, idx) =>
            s + Math.max(0.3, v.trimEnd - v.trimStart) + (idx < plannedVo.length - 1 ? v.pauseAfter : 0),
          0.35
        )
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
      <div className="w-full sm:max-w-3xl bg-[#111318] border border-white/10 sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col max-h-[94vh] overflow-hidden text-white">

        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-400 flex items-center justify-center text-black shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">Editorial Reel Studio</h2>
              <p className="text-[11px] text-gray-400">
                {step === 1 && 'Step 1 of 3 • Upload Media & Instructions'}
                {step === 2 && 'Step 2 of 3 • Review AI Storyboard & Voiceover Parts'}
                {step === 3 && 'Step 3 of 3 • Outro Card & Caption Style'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isProcessing}
            className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stepper */}
        <div className="px-5 py-2.5 bg-[#0D0F14] border-b border-white/[0.06] grid grid-cols-3 gap-2">
          {[
            { n: 1 as const, label: '1. Media & Info' },
            { n: 2 as const, label: '2. AI Storyboard' },
            { n: 3 as const, label: '3. Style & Build' },
          ].map((s) => (
            <button
              key={s.n}
              type="button"
              disabled={isProcessing || (s.n > 1 && plannedVideo.length === 0)}
              onClick={() => setStep(s.n)}
              className={`py-2 rounded-lg text-xs font-semibold transition ${
                step === s.n
                  ? 'bg-amber-400/15 text-amber-300 border border-amber-400/40'
                  : 'text-gray-400 hover:text-white disabled:opacity-40'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 modern-scrollbar">
          {errorMsg && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-300">
              {errorMsg}
            </div>
          )}
          {missingCloudBlob && (
            <div className="p-3 bg-amber-500/10 border border-amber-400/35 rounded-xl text-xs text-amber-200">
              Cloud media storage (<code className="font-mono">BLOB_READ_WRITE_TOKEN</code>) is not connected on this deployment yet — preview &amp; MP4 export of uploaded videos will 404 across serverless containers. In Vercel Dashboard, open <strong>Storage → Create → Blob</strong> and redeploy.
            </div>
          )}

          {/* STEP 1: MEDIA + DAY/MASJID + INSTRUCTIONS */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* Video Clips */}
                <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Film className="w-4 h-4 text-purple-400" /> Videos
                    </span>
                    <span className="text-[10px] font-mono text-gray-400">
                      {videoClips.length} • {totalVideoDur.toFixed(0)}s
                    </span>
                  </div>
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/*"
                    multiple
                    className="hidden"
                    onChange={handleVideosSelected}
                  />
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="w-full py-2.5 border border-dashed border-purple-400/40 hover:border-purple-400 bg-purple-500/5 rounded-xl text-xs font-semibold text-purple-300 flex items-center justify-center gap-1.5"
                  >
                    <UploadCloud className="w-4 h-4" />
                    {videoClips.length > 0 ? 'Add Videos' : 'Select Videos'}
                  </button>
                  {videoClips.length > 0 && (
                    <div className="space-y-1 max-h-28 overflow-y-auto modern-scrollbar">
                      {videoClips.map((c, idx) => (
                        <div key={c.id} className="flex items-center gap-1.5 bg-black/40 px-2 py-1 rounded text-[11px]">
                          <span className="truncate flex-1 text-gray-200">{idx + 1}. {c.name}</span>
                          <span className="text-[10px] font-mono text-gray-500">{c.duration.toFixed(1)}s</span>
                          <button
                            type="button"
                            onClick={() => setVideoClips((p) => p.filter((x) => x.id !== c.id))}
                            className="text-gray-400 hover:text-red-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Voiceover Clips */}
                <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Mic className="w-4 h-4 text-emerald-400" /> Voiceover(s)
                    </span>
                    {voiceClips.length > 0 && (
                      <span className="text-[10px] font-mono text-emerald-400">
                        {voiceClips.length} • {totalVoiceDur.toFixed(0)}s
                      </span>
                    )}
                  </div>
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/*,video/mp4,.m4a,.mp3,.wav,.mpeg,.ogg,.aac"
                    multiple
                    className="hidden"
                    onChange={handleVoiceSelected}
                  />
                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    className="w-full py-2.5 border border-dashed border-emerald-400/40 hover:border-emerald-400 bg-emerald-500/5 rounded-xl text-xs font-semibold text-emerald-300 flex items-center justify-center gap-1.5"
                  >
                    <Mic className="w-4 h-4" />
                    {voiceClips.length > 0 ? 'Add More Audio' : 'Select Audio(s)'}
                  </button>
                  {voiceClips.length > 0 ? (
                    <div className="space-y-1 max-h-28 overflow-y-auto modern-scrollbar">
                      {voiceClips.map((vc, idx) => (
                        <div key={vc.id} className="flex items-center gap-1.5 bg-black/40 px-2 py-1 rounded text-[11px]">
                          <span className="truncate flex-1 text-gray-200">{idx + 1}. {vc.name}</span>
                          <span className="text-[10px] font-mono text-gray-500">{vc.duration.toFixed(1)}s</span>
                          <button
                            type="button"
                            onClick={() => setVoiceClips((p) => p.filter((x) => x.id !== vc.id))}
                            className="text-gray-400 hover:text-red-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <label className="flex items-center gap-2 text-[11px] text-gray-400 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={useVideoAudio}
                        onChange={(e) => setUseVideoAudio(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      Use video&apos;s own audio
                    </label>
                  )}
                </div>

                {/* BGM */}
                <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Music className="w-4 h-4 text-amber-400" /> BGM
                    </span>
                    <span className="text-[10px] font-mono text-amber-300">{Math.round(bgmVolume * 100)}%</span>
                  </div>
                  <input
                    ref={bgmInputRef}
                    type="file"
                    accept="audio/*,video/mp4,.mp4,.m4a,.mp3,.wav"
                    className="hidden"
                    onChange={handleBgmSelected}
                  />
                  <button
                    type="button"
                    onClick={() => bgmInputRef.current?.click()}
                    className="w-full py-2.5 border border-dashed border-amber-400/40 hover:border-amber-400 bg-amber-500/5 rounded-xl text-xs font-semibold text-amber-300 flex items-center justify-center gap-1.5"
                  >
                    <Music className="w-4 h-4" />
                    {bgmFile ? 'Replace BGM' : 'Upload BGM / MP4'}
                  </button>
                  {bgmFile && (
                    <div className="flex items-center justify-between bg-black/40 px-2 py-1 rounded text-[11px]">
                      <span className="truncate">{bgmFile.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setBgmFile(null);
                          setNormalizedBgmUrl(null);
                        }}
                        className="text-gray-400 hover:text-red-400 ml-1"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-1">
                    <Volume2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <input
                      type="range"
                      min="0"
                      max="0.45"
                      step="0.01"
                      value={bgmVolume}
                      onChange={(e) => setBgmVolume(parseFloat(e.target.value))}
                      className="w-full h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-400"
                    />
                  </div>
                </div>
              </div>

              {/* Dynamic Day / Hook / Masjid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] text-gray-400 font-semibold block mb-1">Day Badge</label>
                  <input
                    type="text"
                    value={dayLabel}
                    onChange={(e) => setDayLabel(e.target.value)}
                    className="w-full bg-[#161922] border border-white/10 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                  <div className="flex gap-1.5 mt-1.5">
                    {['DAY 1', 'DAY 14', 'DAY 23'].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDayLabel(d)}
                        className={`text-[10px] px-2 py-0.5 rounded border ${
                          dayLabel.toUpperCase() === d
                            ? 'bg-amber-400/20 border-amber-400 text-amber-300'
                            : 'bg-white/[0.03] border-white/10 text-gray-400'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-[11px] text-gray-400 font-semibold block mb-1">Hook Title</label>
                  <input
                    type="text"
                    value={hookTitle}
                    onChange={(e) => setHookTitle(e.target.value)}
                    className="w-full bg-[#161922] border border-white/10 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-gray-400 font-semibold block mb-1">Masjid / Location</label>
                  <input
                    type="text"
                    value={locationLabel}
                    onChange={(e) => setLocationLabel(e.target.value)}
                    className="w-full bg-[#161922] border border-white/10 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={transcriptionProvider}
                  onChange={(e) => setTranscriptionProvider(e.target.value as typeof transcriptionProvider)}
                  className="bg-[#161922] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                >
                  <option value="hybrid">Caption Engine: Hybrid AI (Whisper + Gemini)</option>
                  <option value="groq">Caption Engine: Groq Whisper (Free)</option>
                  <option value="deepgram">Caption Engine: Deepgram Nova-3</option>
                </select>
                <div className="flex items-center gap-3 bg-[#161922] border border-white/10 rounded-xl px-3 py-2">
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as typeof language)}
                    className="bg-transparent text-xs text-white outline-none flex-1"
                  >
                    <option value="auto" className="bg-[#161922]">Auto (Hinglish/En)</option>
                    <option value="en" className="bg-[#161922]">English</option>
                    <option value="hi" className="bg-[#161922]">Hindi / Urdu</option>
                  </select>
                  <label className="flex items-center gap-1.5 text-[11px] text-gray-300 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={romanize}
                      onChange={(e) => setRomanize(e.target.checked)}
                      className="accent-amber-400"
                    />
                    Roman Hinglish
                  </label>
                </div>
              </div>

              <div>
                <label className="text-[11px] text-gray-400 font-semibold block mb-1">
                  Instructions for AI Director (Optional)
                </label>
                <textarea
                  value={instructionPrompt}
                  onChange={(e) => setInstructionPrompt(e.target.value)}
                  rows={2}
                  placeholder="e.g. Pick best steady clips, put salam first, match wudu clip to wudu line, craft Fajr outro..."
                  className="w-full bg-[#161922] border border-white/10 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white outline-none resize-none"
                />
              </div>
            </div>
          )}

          {/* STEP 2: AI STORYBOARD & VOICEOVER PARTS REVIEW */}
          {step === 2 && (
            <div className="space-y-4">
              {directorNotes && (
                <div className="bg-amber-400/10 border border-amber-400/30 rounded-xl p-3 text-xs text-amber-200 flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>{directorNotes}</span>
                </div>
              )}

              {/* Voiceover Parts Plan */}
              {plannedVo.length > 0 && (
                <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-400">
                      Voiceover Parts ({plannedVo.length} • {plannedVoDur.toFixed(1)}s)
                    </span>
                    <label className="flex items-center gap-1.5 text-[11px] text-gray-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={muteOriginalVideo}
                        onChange={(e) => setMuteOriginalVideo(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      Mute raw video audio
                    </label>
                  </div>

                  <div className="space-y-2 max-h-48 overflow-y-auto modern-scrollbar pr-1">
                    {plannedVo.map((vp, idx) => (
                      <div key={`${vp.index}-${idx}`} className="bg-black/40 border border-white/[0.06] rounded-lg p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-white truncate">
                            Part {idx + 1}: {vp.name}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <input
                              type="number"
                              step="0.1"
                              value={vp.trimStart}
                              onChange={(e) => {
                                const val = Math.max(0, parseFloat(e.target.value) || 0);
                                setPlannedVo((p) => p.map((x, i) => (i === idx ? { ...x, trimStart: val } : x)));
                              }}
                              className="w-14 bg-[#111318] border border-white/10 rounded px-1.5 py-0.5 text-[10px] font-mono text-center"
                            />
                            <span className="text-[10px] text-gray-500">-</span>
                            <input
                              type="number"
                              step="0.1"
                              value={vp.trimEnd}
                              onChange={(e) => {
                                const val = Math.min(vp.duration, parseFloat(e.target.value) || vp.duration);
                                setPlannedVo((p) => p.map((x, i) => (i === idx ? { ...x, trimEnd: val } : x)));
                              }}
                              className="w-14 bg-[#111318] border border-white/10 rounded px-1.5 py-0.5 text-[10px] font-mono text-center"
                            />
                            <button
                              type="button"
                              onClick={() => movePlannedVo(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 text-gray-400 hover:text-white disabled:opacity-25"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => movePlannedVo(idx, 1)}
                              disabled={idx === plannedVo.length - 1}
                              className="p-1 text-gray-400 hover:text-white disabled:opacity-25"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPlannedVo((p) => p.filter((_, i) => i !== idx))}
                              className="p-1 text-gray-400 hover:text-red-400"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <textarea
                          value={vp.transcript}
                          onChange={(e) =>
                            setPlannedVo((p) =>
                              p.map((x, i) => (i === idx ? { ...x, transcript: e.target.value } : x))
                            )
                          }
                          rows={2}
                          className="w-full bg-[#111318] border border-white/5 rounded px-2 py-1 text-[11px] text-gray-200 outline-none resize-none"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Video Sequence Plan */}
              <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-purple-300">
                    Arranged Best Moments ({plannedVideo.length} clips • {plannedVideoDur.toFixed(1)}s)
                  </span>
                  <div className="flex items-center gap-2">
                    {plannedVoDur > 0.5 && (
                      <button
                        type="button"
                        onClick={() => setPlannedVideo((p) => alignPlannedVideoToDuration(p, plannedVoDur))}
                        className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25"
                      >
                        Match VO ({plannedVoDur.toFixed(1)}s)
                      </button>
                    )}
                    {videoClips.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPlannedVideo((p) => [
                            ...p,
                            {
                              clipIndex: 0,
                              trimStart: 0,
                              trimEnd: Number(Math.min(videoClips[0].duration, 3.5).toFixed(2)),
                              hookZoom: false,
                              reason: 'Added clip',
                            },
                          ])
                        }
                        className="text-[11px] text-purple-300 hover:text-white flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Add Clip
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto modern-scrollbar pr-1">
                  {plannedVideo.map((pv, idx) => {
                    const src = videoClips[pv.clipIndex];
                    if (!src) return null;
                    const thumb = src.frames?.[0]?.dataUrl;
                    return (
                      <div key={idx} className="flex items-center gap-2.5 bg-black/40 border border-white/[0.06] rounded-lg p-2">
                        {thumb ? (
                          <img src={thumb} alt="" className="w-12 h-16 object-cover rounded bg-black shrink-0" />
                        ) : (
                          <div className="w-12 h-16 rounded bg-black flex items-center justify-center shrink-0">
                            <Film className="w-4 h-4 text-gray-600" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300">
                              #{idx + 1}
                            </span>
                            <select
                              value={pv.clipIndex}
                              onChange={(e) => {
                                const ci = Number(e.target.value);
                                const c = videoClips[ci];
                                setPlannedVideo((p) =>
                                  p.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          clipIndex: ci,
                                          trimStart: 0,
                                          trimEnd: Number(Math.min(c.duration, 3.5).toFixed(2)),
                                        }
                                      : x
                                  )
                                );
                              }}
                              className="bg-[#111318] border border-white/10 rounded px-1.5 py-0.5 text-[11px] text-white truncate max-w-[160px]"
                            >
                              {videoClips.map((c, ci) => (
                                <option key={c.id} value={ci}>
                                  {c.name} ({c.duration.toFixed(1)}s)
                                </option>
                              ))}
                            </select>
                          </div>
                          <p className="text-[10px] text-gray-400 truncate">
                            {pv.reason || clipDescriptions[pv.clipIndex] || 'Selected highlight'}
                          </p>
                          <div className="flex items-center gap-1.5 text-[10px]">
                            <span className="text-gray-500">Trim:</span>
                            <input
                              type="number"
                              step="0.1"
                              value={pv.trimStart}
                              onChange={(e) => {
                                const val = Math.max(0, parseFloat(e.target.value) || 0);
                                setPlannedVideo((p) => p.map((x, i) => (i === idx ? { ...x, trimStart: val } : x)));
                              }}
                              className="w-12 bg-[#111318] border border-white/10 rounded px-1 py-0.5 font-mono text-center"
                            />
                            <span className="text-gray-500">to</span>
                            <input
                              type="number"
                              step="0.1"
                              value={pv.trimEnd}
                              onChange={(e) => {
                                const val = Math.min(src.duration, parseFloat(e.target.value) || src.duration);
                                setPlannedVideo((p) => p.map((x, i) => (i === idx ? { ...x, trimEnd: val } : x)));
                              }}
                              className="w-12 bg-[#111318] border border-white/10 rounded px-1 py-0.5 font-mono text-center"
                            />
                            <span className="text-gray-400 font-mono">
                              ({Math.max(0.5, pv.trimEnd - pv.trimStart).toFixed(1)}s)
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => movePlannedVideo(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 text-gray-400 hover:text-white disabled:opacity-25"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => movePlannedVideo(idx, 1)}
                            disabled={idx === plannedVideo.length - 1}
                            className="p-1 text-gray-400 hover:text-white disabled:opacity-25"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPlannedVideo((p) => p.filter((_, i) => i !== idx))}
                            className="p-1 text-gray-400 hover:text-red-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Tell AI how to arrange */}
              <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-3 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={rearrangeFeedback}
                  onChange={(e) => setRearrangeFeedback(e.target.value)}
                  placeholder="Tell AI how to re-arrange (e.g. 'Put wudu clip 2nd, put salam voice 1st')..."
                  className="flex-1 bg-[#0D0F14] border border-white/10 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={handleRearrangeWithAi}
                  disabled={isProcessing || !rearrangeFeedback.trim()}
                  className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-xs font-bold text-white flex items-center justify-center gap-1.5 shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Re-Arrange
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: OUTRO & CAPTION STYLE */}
          {step === 3 && (
            <div className="space-y-4">
              {/* Top Badge Sizes */}
              <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-gray-300">Hook Title Size</span>
                  <div className="flex items-center gap-1 bg-[#0D0F14] border border-white/10 rounded-lg px-1.5 py-0.5">
                    <button
                      type="button"
                      onClick={() => setHookFontSize((v) => Math.max(20, v - 1))}
                      className="px-1.5 text-gray-400 hover:text-white text-xs font-bold"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={20}
                      max={56}
                      step={1}
                      value={hookFontSize}
                      onChange={(e) => setHookFontSize(Math.max(20, Math.min(56, Number(e.target.value) || 36)))}
                      className="w-10 bg-transparent text-center text-xs font-mono text-amber-300 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setHookFontSize((v) => Math.min(56, v + 1))}
                      className="px-1.5 text-gray-400 hover:text-white text-xs font-bold"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-gray-300">Location Size</span>
                  <div className="flex items-center gap-1 bg-[#0D0F14] border border-white/10 rounded-lg px-1.5 py-0.5">
                    <button
                      type="button"
                      onClick={() => setLocationFontSize((v) => Math.max(16, v - 1))}
                      className="px-1.5 text-gray-400 hover:text-white text-xs font-bold"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={16}
                      max={48}
                      step={1}
                      value={locationFontSize}
                      onChange={(e) => setLocationFontSize(Math.max(16, Math.min(48, Number(e.target.value) || 30)))}
                      className="w-10 bg-transparent text-center text-xs font-mono text-amber-300 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setLocationFontSize((v) => Math.min(48, v + 1))}
                      className="px-1.5 text-gray-400 hover:text-white text-xs font-bold"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs font-bold text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={outroEnabled}
                      onChange={(e) => setOutroEnabled(e.target.checked)}
                      className="accent-amber-400"
                    />
                    Blurred Outro Quote Card
                  </label>
                  <div className="flex items-center gap-3">
                    {outroEnabled && (
                      <div className="flex items-center gap-1 bg-[#0D0F14] border border-white/10 rounded-lg px-2 py-0.5">
                        <span className="text-[10px] text-gray-400">Dur:</span>
                        <input
                          type="number"
                          min={2}
                          max={12}
                          step={0.5}
                          value={outroDurationSec}
                          onChange={(e) => setOutroDurationSec(Math.max(2, Math.min(12, parseFloat(e.target.value) || 5)))}
                          className="w-10 bg-transparent text-center text-[11px] font-mono text-amber-300 outline-none"
                        />
                        <span className="text-[10px] text-gray-500">s</span>
                      </div>
                    )}
                    <span className="text-[11px] text-amber-300 font-mono">Switch @ {badgeSwitchTime.toFixed(1)}s</span>
                  </div>
                </div>

                {outroEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={outroTop1}
                      onChange={(e) => setOutroTop1(e.target.value)}
                      className="bg-[#0D0F14] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={outroTop2}
                      onChange={(e) => setOutroTop2(e.target.value)}
                      className="bg-[#0D0F14] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={outroPunch1}
                      onChange={(e) => setOutroPunch1(e.target.value)}
                      className="bg-[#0D0F14] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-amber-300"
                    />
                    <input
                      type="text"
                      value={outroPunch2}
                      onChange={(e) => setOutroPunch2(e.target.value)}
                      className="bg-[#0D0F14] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={outroFooter}
                      onChange={(e) => setOutroFooter(e.target.value)}
                      className="sm:col-span-2 bg-[#0D0F14] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-gray-300"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="text-[11px] text-gray-400 font-semibold block mb-2">Caption Style</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(Object.keys(CAPTION_PRESET_STYLES) as CaptionPreset[]).map((key) => {
                    const preset = CAPTION_PRESET_STYLES[key];
                    const active = captionPreset === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setCaptionPreset(key)}
                        className={`p-3 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-amber-400/15 border-amber-400'
                            : 'bg-[#161922] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-bold text-white">{preset.label}</div>
                          <div className="text-[11px] text-gray-400">{preset.desc}</div>
                        </div>
                        {active && <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-white/[0.08] bg-[#0D0F14] flex items-center justify-between gap-3">
          {isProcessing ? (
            <div className="flex items-center gap-2 text-xs text-amber-300 font-medium">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{statusStep}</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => (step > 1 ? setStep((s) => (s - 1) as 1 | 2) : onClose())}
              className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-300 flex items-center gap-1.5"
            >
              {step > 1 && <ArrowLeft className="w-3.5 h-3.5" />}
              {step > 1 ? 'Back' : 'Cancel'}
            </button>
          )}

          {step === 1 && (
            <button
              type="button"
              disabled={isProcessing || videoClips.length === 0}
              onClick={handleAnalyzeWithAi}
              className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-black font-extrabold text-xs flex items-center gap-1.5 transition"
            >
              <Sparkles className="w-4 h-4" />
              Analyze Clips &amp; Voiceovers
            </button>
          )}

          {step === 2 && (
            <button
              type="button"
              disabled={isProcessing || plannedVideo.length === 0}
              onClick={() => setStep(3)}
              className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-black font-bold text-xs flex items-center gap-1.5 transition"
            >
              Next: Outro &amp; Style <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {step === 3 && (
            <button
              type="button"
              onClick={handleBuildFinalProject}
              disabled={isProcessing || plannedVideo.length === 0}
              className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-black font-extrabold text-xs flex items-center gap-2 transition"
            >
              <Wand2 className="w-4 h-4" />
              Build Polished Reel
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
