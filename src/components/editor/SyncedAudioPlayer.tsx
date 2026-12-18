// Synced Audio Player - Sample-accurate Web Audio API engine (VO + Auto-Ducked BGM) with HTMLAudio fallback
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTimelineStore } from '@/core/stores/useTimelineStore';
import {
  getSharedAudioContext,
  registerAudioElements,
  registerAudioEngineCallbacks,
  setAutoplayBlocked,
  unlockAudioOnGesture,
} from '@/core/utils/audioController';

const decodedBufferCache = new Map<string, AudioBuffer>();

async function loadDecodedAudio(url: string): Promise<AudioBuffer> {
  const cached = decodedBufferCache.get(url);
  if (cached) return cached;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
  const arr = await res.arrayBuffer();

  const ctx = getSharedAudioContext();
  if (!ctx) throw new Error('AudioContext unavailable');
  const buf = await ctx.decodeAudioData(arr.slice(0));

  if (decodedBufferCache.size > 10) {
    const firstKey = decodedBufferCache.keys().next().value;
    if (firstKey) decodedBufferCache.delete(firstKey);
  }
  decodedBufferCache.set(url, buf);
  return buf;
}

export const SyncedAudioPlayer = () => {
  const voFallbackElRef = useRef<HTMLAudioElement | null>(null);
  const bgmFallbackElRef = useRef<HTMLAudioElement | null>(null);

  const voBufferRef = useRef<AudioBuffer | null>(null);
  const bgmBufferRef = useRef<AudioBuffer | null>(null);
  const voSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const bgmSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const voGainRef = useRef<GainNode | null>(null);
  const bgmGainRef = useRef<GainNode | null>(null);

  const startCtxTimeRef = useRef<number>(0);
  const startTimelineTimeRef = useRef<number>(0);
  const isEnginePlayingRef = useRef<boolean>(false);

  const [voFallbackUrl, setVoFallbackUrl] = useState<string | null>(null);
  const [bgmFallbackUrl, setBgmFallbackUrl] = useState<string | null>(null);

  const {
    audioUrl,
    audioDuration,
    audioTrimStart,
    audioTrimEnd,
    bgmUrl,
    bgmTrimStart,
    bgmTrimEnd,
    bgmVolume,
    captions,
    currentTime,
    isPlaying,
    playbackSpeed,
    volume,
    isMuted,
  } = useTimelineStore();

  const voFallbackMode = !!audioUrl && voFallbackUrl === audioUrl;
  const bgmFallbackMode = !!bgmUrl && bgmFallbackUrl === bgmUrl;

  const effectiveVoStart = Math.max(0, audioTrimStart || 0);
  const effectiveVoSpan =
    audioDuration && audioDuration > 0
      ? Math.max(0.2, (audioTrimEnd && audioTrimEnd > effectiveVoStart ? audioTrimEnd : audioDuration) - effectiveVoStart)
      : 999;

  const isVoiceActiveNow =
    !!audioUrl &&
    (captions.length > 0
      ? captions.some((c) => currentTime >= c.start - 0.15 && currentTime <= c.end + 0.25)
      : currentTime <= effectiveVoSpan);

  const computeGains = useCallback(
    (voiceActive: boolean) => {
      const st = useTimelineStore.getState();
      const master = st.isMuted ? 0 : Math.max(0, Math.min(1, st.volume));
      const base = Math.max(0, Math.min(1, st.bgmVolume ?? 0.22));
      const duckedBgm = voiceActive
        ? Math.min(0.85, base * 1.15)
        : Math.min(0.95, base * 1.75);
      return {
        voGain: master,
        bgmGain: Math.max(0, Math.min(1, duckedBgm * master)),
      };
    },
    []
  );

  const stopWebAudioNodes = useCallback(() => {
    try {
      voSourceRef.current?.stop();
    } catch {
      // ignore
    }
    try {
      voSourceRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      bgmSourceRef.current?.stop();
    } catch {
      // ignore
    }
    try {
      bgmSourceRef.current?.disconnect();
    } catch {
      // ignore
    }
    voSourceRef.current = null;
    bgmSourceRef.current = null;
    isEnginePlayingRef.current = false;
  }, []);

  const startWebAudioAt = useCallback(
    (timelineTime: number) => {
      const ctx = getSharedAudioContext();
      if (!ctx) return;

      if (ctx.state === 'suspended') {
        ctx
          .resume()
          .then(() => setAutoplayBlocked(false))
          .catch(() => setAutoplayBlocked(true));
      } else {
        setAutoplayBlocked(false);
      }

      stopWebAudioNodes();

      const st = useTimelineStore.getState();
      const voStart = Math.max(0, st.audioTrimStart || 0);
      const voRawEnd =
        st.audioTrimEnd && st.audioTrimEnd > voStart + 0.1
          ? st.audioTrimEnd
          : st.audioDuration || voBufferRef.current?.duration || 999;
      const voSpan = Math.max(0.2, voRawEnd - voStart);

      const voiceActive =
        !!st.audioUrl &&
        (st.captions.length > 0
          ? st.captions.some((c) => timelineTime >= c.start - 0.15 && timelineTime <= c.end + 0.25)
          : timelineTime <= voSpan);
      const { voGain, bgmGain } = computeGains(voiceActive);

      if (!voGainRef.current) {
        voGainRef.current = ctx.createGain();
        voGainRef.current.connect(ctx.destination);
      }
      if (!bgmGainRef.current) {
        bgmGainRef.current = ctx.createGain();
        bgmGainRef.current.connect(ctx.destination);
      }

      voGainRef.current.gain.setValueAtTime(voGain, ctx.currentTime);
      bgmGainRef.current.gain.setValueAtTime(bgmGain, ctx.currentTime);

      const rate = st.playbackSpeed || 1.0;

      if (voBufferRef.current && st.audioUrl && !voFallbackMode) {
        const buf = voBufferRef.current;
        const clampedEnd = Math.min(buf.duration, voRawEnd);
        const remaining = clampedEnd - (voStart + timelineTime);
        if (remaining > 0.03) {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.playbackRate.value = rate;
          src.connect(voGainRef.current);
          src.start(0, Math.max(0, voStart + timelineTime), remaining);
          voSourceRef.current = src;
        }
      }

      if (bgmBufferRef.current && st.bgmUrl && !bgmFallbackMode) {
        const buf = bgmBufferRef.current;
        if (buf.duration > 0.1) {
          const bStart = Math.max(0, Math.min(buf.duration - 0.2, st.bgmTrimStart || 0));
          const bEnd =
            st.bgmTrimEnd && st.bgmTrimEnd > bStart + 0.2
              ? Math.min(buf.duration, st.bgmTrimEnd)
              : buf.duration;
          const bSpan = Math.max(0.2, bEnd - bStart);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          src.loopStart = bStart;
          src.loopEnd = bEnd;
          src.playbackRate.value = rate;
          src.connect(bgmGainRef.current);
          src.start(0, bStart + (timelineTime % bSpan));
          bgmSourceRef.current = src;
        }
      }

      startCtxTimeRef.current = ctx.currentTime;
      startTimelineTimeRef.current = timelineTime;
      isEnginePlayingRef.current = true;
    },
    [computeGains, stopWebAudioNodes, voFallbackMode, bgmFallbackMode]
  );

  // Global gesture unlock listener
  useEffect(() => {
    const onGesture = () => unlockAudioOnGesture();
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, []);

  // Register callbacks + fallback refs with synchronous audioController
  useEffect(() => {
    registerAudioElements(
      voFallbackMode ? voFallbackElRef.current : null,
      bgmFallbackMode ? bgmFallbackElRef.current : null
    );
    registerAudioEngineCallbacks({
      onGesturePlay: (t) => startWebAudioAt(t),
      onGesturePause: () => stopWebAudioNodes(),
    });
    return () => {
      registerAudioElements(null, null);
      registerAudioEngineCallbacks({});
    };
  }, [startWebAudioAt, stopWebAudioNodes, voFallbackMode, bgmFallbackMode]);

  // Decode Voiceover into Web Audio buffer when audioUrl changes
  useEffect(() => {
    let cancelled = false;
    voBufferRef.current = null;

    if (!audioUrl) {
      if (voSourceRef.current) {
        try {
          voSourceRef.current.stop();
        } catch {
          // ignore
        }
        voSourceRef.current = null;
      }
      return;
    }

    loadDecodedAudio(audioUrl)
      .then((buf) => {
        if (cancelled) return;
        voBufferRef.current = buf;
        setVoFallbackUrl(null);
        const st = useTimelineStore.getState();
        if (st.isPlaying) {
          startWebAudioAt(st.currentTime);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('VO WebAudio decode fallback to <audio>:', err);
        setVoFallbackUrl(audioUrl);
      });

    return () => {
      cancelled = true;
    };
  }, [audioUrl, startWebAudioAt]);

  // Decode BGM into Web Audio buffer when bgmUrl changes
  useEffect(() => {
    let cancelled = false;
    bgmBufferRef.current = null;

    if (!bgmUrl) {
      if (bgmSourceRef.current) {
        try {
          bgmSourceRef.current.stop();
        } catch {
          // ignore
        }
        bgmSourceRef.current = null;
      }
      return;
    }

    loadDecodedAudio(bgmUrl)
      .then((buf) => {
        if (cancelled) return;
        bgmBufferRef.current = buf;
        useTimelineStore.getState().setBgmDuration(Number(buf.duration.toFixed(2)));
        setBgmFallbackUrl(null);
        const st = useTimelineStore.getState();
        if (st.isPlaying) {
          startWebAudioAt(st.currentTime);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('BGM WebAudio decode fallback to <audio>:', err);
        setBgmFallbackUrl(bgmUrl);
      });

    return () => {
      cancelled = true;
    };
  }, [bgmUrl, startWebAudioAt]);

  // Update GainNodes & fallback volumes smoothly
  useEffect(() => {
    const ctx = getSharedAudioContext();
    const { voGain, bgmGain } = computeGains(isVoiceActiveNow);

    if (ctx) {
      if (voGainRef.current) {
        voGainRef.current.gain.setTargetAtTime(voGain, ctx.currentTime, 0.03);
      }
      if (bgmGainRef.current) {
        bgmGainRef.current.gain.setTargetAtTime(bgmGain, ctx.currentTime, 0.08);
      }
      if (voSourceRef.current) {
        voSourceRef.current.playbackRate.value = playbackSpeed;
      }
      if (bgmSourceRef.current) {
        bgmSourceRef.current.playbackRate.value = playbackSpeed;
      }
    }

    if (voFallbackElRef.current) {
      voFallbackElRef.current.volume = voGain;
      voFallbackElRef.current.muted = isMuted;
      voFallbackElRef.current.playbackRate = playbackSpeed;
    }
    if (bgmFallbackElRef.current) {
      bgmFallbackElRef.current.volume = bgmGain;
      bgmFallbackElRef.current.muted = isMuted;
      bgmFallbackElRef.current.playbackRate = playbackSpeed;
    }
  }, [volume, isMuted, bgmVolume, isVoiceActiveNow, playbackSpeed, computeGains]);

  // Restart WebAudio when VO/BGM trim points change during playback
  useEffect(() => {
    if (isPlaying && isEnginePlayingRef.current) {
      startWebAudioAt(useTimelineStore.getState().currentTime);
    }
  }, [audioTrimStart, audioTrimEnd, bgmTrimStart, bgmTrimEnd, isPlaying, startWebAudioAt]);

  // Play / Pause transitions
  useEffect(() => {
    if (isPlaying) {
      const st = useTimelineStore.getState();
      const t = st.currentTime;
      if (!isEnginePlayingRef.current) {
        startWebAudioAt(t);
      }
      if (voFallbackMode && voFallbackElRef.current && audioUrl) {
        const el = voFallbackElRef.current;
        const vStart = Math.max(0, st.audioTrimStart || 0);
        if (el.readyState >= 1) el.currentTime = vStart + t;
        el.play().catch(() => {});
      }
      if (bgmFallbackMode && bgmFallbackElRef.current && bgmUrl) {
        const el = bgmFallbackElRef.current;
        const bStart = Math.max(0, st.bgmTrimStart || 0);
        const bEnd = st.bgmTrimEnd && st.bgmTrimEnd > bStart + 0.2 ? st.bgmTrimEnd : el.duration || st.bgmDuration || 30;
        const bSpan = Math.max(0.2, bEnd - bStart);
        if (el.readyState >= 1 && el.duration > 0) el.currentTime = bStart + (t % bSpan);
        el.play().catch(() => {});
      }
    } else {
      stopWebAudioNodes();
      if (voFallbackElRef.current && !voFallbackElRef.current.paused) voFallbackElRef.current.pause();
      if (bgmFallbackElRef.current && !bgmFallbackElRef.current.paused) bgmFallbackElRef.current.pause();
    }
  }, [isPlaying, audioUrl, bgmUrl, voFallbackMode, bgmFallbackMode, startWebAudioAt, stopWebAudioNodes]);

  // Resync on explicit Seek / Skip / Timestamp jump while playing
  useEffect(() => {
    if (!isPlaying) return;

    const ctx = getSharedAudioContext();
    if (ctx && isEnginePlayingRef.current) {
      const elapsed = (ctx.currentTime - startCtxTimeRef.current) * (playbackSpeed || 1);
      const expected = startTimelineTimeRef.current + elapsed;
      if (Math.abs(expected - currentTime) > 0.45) {
        startWebAudioAt(currentTime);
      }
    }

    if (voFallbackMode && voFallbackElRef.current && voFallbackElRef.current.readyState >= 1) {
      const drift = Math.abs(voFallbackElRef.current.currentTime - currentTime);
      if (drift > 0.45) voFallbackElRef.current.currentTime = currentTime;
    }
    if (bgmFallbackMode && bgmFallbackElRef.current && bgmFallbackElRef.current.readyState >= 1) {
      const d = bgmFallbackElRef.current.duration || 1;
      const target = currentTime % d;
      if (Math.abs(bgmFallbackElRef.current.currentTime - target) > 0.55) {
        bgmFallbackElRef.current.currentTime = target;
      }
    }
  }, [currentTime, isPlaying, playbackSpeed, voFallbackMode, bgmFallbackMode, startWebAudioAt]);

  // Cleanup on unmount
  useEffect(() => {
    return () => stopWebAudioNodes();
  }, [stopWebAudioNodes]);

  return (
    <>
      {voFallbackMode && audioUrl && (
        <audio
          key={`fb-vo-${audioUrl}`}
          ref={voFallbackElRef}
          src={audioUrl}
          preload="auto"
          playsInline
          style={{ display: 'none' }}
          onCanPlay={() => {
            const st = useTimelineStore.getState();
            if (voFallbackElRef.current && st.isPlaying) {
              voFallbackElRef.current.currentTime = st.currentTime;
              voFallbackElRef.current.play().catch(() => {});
            }
          }}
        />
      )}
      {bgmFallbackMode && bgmUrl && (
        <audio
          key={`fb-bgm-${bgmUrl}`}
          ref={bgmFallbackElRef}
          src={bgmUrl}
          preload="auto"
          loop
          playsInline
          style={{ display: 'none' }}
          onCanPlay={() => {
            const st = useTimelineStore.getState();
            if (bgmFallbackElRef.current && st.isPlaying) {
              const dur = bgmFallbackElRef.current.duration || 1;
              bgmFallbackElRef.current.currentTime = st.currentTime % dur;
              bgmFallbackElRef.current.play().catch(() => {});
            }
          }}
        />
      )}
    </>
  );
};
