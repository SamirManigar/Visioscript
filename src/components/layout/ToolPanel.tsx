import { useTimelineStore, type Caption } from '@/core/stores/useTimelineStore';
import {
  Loader2,
  Mic,
  Bot,
  RefreshCw,
  Plus,
  Trash2,
  Edit3,
  Film,
  Image as ImageIcon,
  Sparkles,
  Music,
  Volume2,
  Scissors,
  Merge,
  Search,
  Wand2,
  UploadCloud,
} from 'lucide-react';
import EnhancedVoicePanel from '@/components/NEW/VoiceControlPanel';
import CaptionStyleEditor from '@/components/NEW/CaptionStyleEditor';
import { ScriptAssistant } from './ScriptAssistant';
import { CuratorPanel } from '@/components/studio/CuratorPanel';
import { processAudioSpeed } from '@/core/ffmpeg/actions';
import { fileToDataUrl, uploadMediaFile } from '@/lib/clientUpload';
import React, { useRef, useState } from 'react';

export interface CaptionGenOptions {
  provider: 'hybrid' | 'groq' | 'deepgram' | 'gemini';
  language: 'auto' | 'en' | 'hi';
  romanize: boolean;
}

interface ToolPanelProps {
  activeTool: string;
  isAnalyzing: boolean;
  isGeneratingVoice: boolean;
  isTranscribing: boolean;
  isDirectingReel?: boolean;
  previewVoiceUrl: string | null;
  handleGenerateVoice: () => void;
  handleApplyVoice: () => void;
  handleAutoCaption: (opts?: CaptionGenOptions) => void;
  handleRunReelDirector?: () => void;
  handleRegenerateScript: () => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onOpenCuratorModal?: () => void;
}

async function getAudioDuration(audioUrl: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio(audioUrl);
    audio.addEventListener('loadedmetadata', () => {
      if (audio.duration && isFinite(audio.duration)) {
        resolve(audio.duration);
      } else {
        reject(new Error('Invalid audio duration'));
      }
    });
    audio.addEventListener('error', () => reject(new Error('Failed to load audio')));
    audio.load();
    setTimeout(() => reject(new Error('Timeout loading audio')), 10000);
  });
}

async function uploadMediaLocally(file: File): Promise<string> {
  const { localUrl } = await uploadMediaFile(file, { localOnly: true });
  return localUrl;
}

export const ToolPanel = ({
  activeTool,
  isAnalyzing,
  isGeneratingVoice,
  isTranscribing,
  isDirectingReel = false,
  previewVoiceUrl,
  handleGenerateVoice,
  handleApplyVoice,
  handleAutoCaption,
  handleRunReelDirector,
  handleRegenerateScript,
  fileInputRef,
  handleFileSelect,
  onOpenCuratorModal,
}: ToolPanelProps) => {
  const {
    generatedScript,
    setScript,
    captions,
    voiceSettings,
    setVoiceSettings,
    defaultCaptionStyle,
    setDefaultCaptionStyle,
    updateCaption,
    addCaption,
    removeCaption,
    splitCaption,
    mergeWithNextCaption,
    replaceInCaptions,
    mediaLibrary,
    setOriginalVideo,
    originalVideoUrl,
    setAudio,
    clearAudio,
    audioUrl,
    audioDuration,
    audioTrimStart,
    audioTrimEnd,
    setAudioTrim,
    bgmUrl,
    setBgmUrl,
    bgmDuration,
    bgmTrimStart,
    bgmTrimEnd,
    setBgmTrim,
    bgmVolume,
    setBgmVolume,
    volume,
    setVolume,
    reelTemplate,
    updateReelTemplate,
    setCurrentTime,
    duration,
    clips,
    addClipToTimeline,
    alignClipsToVoiceover,
  } = useTimelineStore();

  const [captionOpts, setCaptionOpts] = useState<CaptionGenOptions>({
    provider: 'hybrid',
    language: 'auto',
    romanize: true,
  });

  const handleLineUpdate = (index: number, newText: string, timestamp: string | null) => {
    const lines = generatedScript.split('\n');
    lines[index] = timestamp ? `(${timestamp}) ${newText}` : newText;
    setScript(lines.join('\n'));
  };

  const handleApplyVoiceWithDuration = async () => {
    if (!previewVoiceUrl) return;
    try {
      let finalAudioUrl = previewVoiceUrl;
      if (voiceSettings.speed !== 1.0) {
        finalAudioUrl = await processAudioSpeed(previewVoiceUrl, voiceSettings.speed);
      }
      const dur = await getAudioDuration(finalAudioUrl);
      setAudio(finalAudioUrl, dur);
      handleApplyVoice();
    } catch (error) {
      console.error('Failed to apply voice:', error);
      setAudio(previewVoiceUrl, null as unknown as number);
      handleApplyVoice();
    }
  };

  return (
    <div className="w-full md:w-[340px] bg-[#111318] md:border-r border-white/[0.07] h-full md:h-screen flex flex-col shrink-0 z-20 overflow-hidden">
      {/* CURATOR PANEL */}
      {activeTool === 'curator' && (
        <CuratorPanel onOpenCuratorModal={onOpenCuratorModal || (() => {})} />
      )}

      {/* REEL / TEMPLATE OVERLAYS & AUDIO PANEL */}
      {activeTool === 'reel' && (
        <ReelOverlayPanel
          reelTemplate={reelTemplate}
          updateReelTemplate={updateReelTemplate}
          audioUrl={audioUrl}
          setAudio={setAudio}
          bgmUrl={bgmUrl}
          setBgmUrl={setBgmUrl}
          bgmVolume={bgmVolume}
          setBgmVolume={setBgmVolume}
          duration={duration}
          setCurrentTime={setCurrentTime}
          isDirectingReel={isDirectingReel}
          handleRunReelDirector={handleRunReelDirector}
        />
      )}

      {/* MEDIA LIBRARY PANEL */}
      {activeTool === 'upload' && (
        <div className="flex flex-col h-full">
          <div className="p-4 sm:p-5 border-b border-white/[0.07] flex justify-between items-center bg-[#14161D] sticky top-0 z-10">
            <div>
              <h2 className="text-base font-bold text-white">Project Media</h2>
              <p className="text-[10px] text-gray-500">Drag clips onto timeline or tap +</p>
            </div>
            <span className="text-[10px] text-gray-400 bg-[#1a1d26] px-2 py-1 rounded-full border border-white/10">
              {mediaLibrary.length} assets
            </span>
          </div>

          <div className="p-4 flex-1 overflow-y-auto modern-scrollbar space-y-4">
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border border-dashed border-gray-700 rounded-xl h-20 flex flex-col items-center justify-center bg-[#161922] hover:bg-[#1c202b] hover:border-amber-400/60 cursor-pointer transition group"
            >
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept="video/*"
                multiple
                onChange={handleFileSelect}
              />
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 bg-amber-400/10 rounded-full flex items-center justify-center group-hover:bg-amber-400/20 transition">
                  <Plus className="w-4 h-4 text-amber-400" />
                </div>
                <span className="text-xs font-bold text-gray-200 group-hover:text-white">Import Video Clip(s)</span>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2">Library</p>
              {mediaLibrary.map((media) => (
                <div
                  key={media.id}
                  draggable={media.type === 'video'}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(
                      'application/x-visioscript-asset',
                      JSON.stringify({
                        url: media.url,
                        name: media.name,
                        duration: media.duration,
                        thumbnail: media.thumbnail,
                      })
                    );
                  }}
                  onClick={() => media.type === 'video' && clips.length === 0 && setOriginalVideo(media.url)}
                  className={`flex items-center gap-2.5 p-2 rounded-xl border cursor-grab active:cursor-grabbing group hover:bg-[#1a1d26] transition ${
                    originalVideoUrl === media.url
                      ? 'bg-[#171a24] border-amber-400/40'
                      : 'bg-[#13151c] border-white/[0.06] hover:border-white/15'
                  }`}
                >
                  <div className="w-14 h-10 bg-black rounded-lg overflow-hidden relative border border-white/10 shrink-0">
                    {media.thumbnail ? (
                      <img src={media.thumbnail} alt="" className="w-full h-full object-cover opacity-85" />
                    ) : media.type === 'video' ? (
                      <video src={media.url} muted className="w-full h-full object-cover opacity-80" />
                    ) : (
                      <img src={media.url} alt="" className="w-full h-full object-cover opacity-80" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-xs truncate font-medium ${
                        originalVideoUrl === media.url ? 'text-amber-300' : 'text-gray-200'
                      }`}
                    >
                      {media.name}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[9px] text-gray-500 uppercase bg-white/5 px-1.5 rounded flex items-center gap-1">
                        {media.type === 'video' ? <Film className="w-2.5 h-2.5" /> : <ImageIcon className="w-2.5 h-2.5" />}
                        {media.duration ? `${media.duration.toFixed(1)}s` : media.type}
                      </span>
                    </div>
                  </div>

                  {media.type === 'video' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        addClipToTimeline({
                          url: media.url,
                          name: media.name,
                          duration: media.duration,
                          thumbnail: media.thumbnail,
                        });
                      }}
                      className="px-2 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/30 border border-amber-400/35 text-[10px] font-bold text-amber-300 shrink-0"
                      title="Append clip to timeline"
                    >
                      + Timeline
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SCRIPT EDITOR PANEL */}
      {activeTool === 'script' && (
        <div className="flex flex-col h-full">
          <div className="p-5 border-b border-[#1f1f1f] sticky top-0 bg-[#141414] z-10 flex justify-between items-center">
            <h2 className="text-base font-bold text-white">AI Script</h2>
            <button onClick={handleRegenerateScript} className="p-2 bg-[#1f1f1f] hover:bg-[#2a2a2a] rounded-lg transition">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 p-4 overflow-y-auto modern-scrollbar space-y-3">
            {isAnalyzing ? (
              <div className="flex flex-col items-center justify-center h-full space-y-6 animate-in fade-in duration-500">
                <div className="relative">
                  <div className="w-16 h-16 bg-gradient-to-br from-purple-500/20 to-blue-500/20 rounded-2xl flex items-center justify-center border border-purple-500/30">
                    <Bot className="w-8 h-8 text-purple-400 animate-pulse" />
                  </div>
                </div>
                <div className="text-center space-y-2">
                  <h3 className="text-sm font-bold text-white">AI is analyzing your video...</h3>
                  <p className="text-xs text-gray-400">Generating voiceover script</p>
                </div>
              </div>
            ) : generatedScript ? (
              <>
                {generatedScript.split('\n').map((line, i) => {
                  if (!line.trim()) return null;
                  return (
                    <div key={i} className="group bg-[#1a1a1a] border border-gray-800 rounded-xl p-3">
                      <textarea
                        className="w-full bg-transparent text-gray-200 text-sm outline-none resize-none"
                        value={line}
                        rows={Math.max(2, Math.ceil(line.length / 35))}
                        onChange={(e) => handleLineUpdate(i, e.target.value, null)}
                      />
                    </div>
                  );
                })}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-gray-500 text-xs text-center p-6">
                <Edit3 className="w-8 h-8 opacity-20 mb-2" />
                Video must be analyzed first to generate script.
              </div>
            )}
          </div>

          {generatedScript && <ScriptAssistant currentScript={generatedScript} onUpdateScript={setScript} />}
        </div>
      )}

      {/* VOICE & AUDIO MIXER PANEL */}
      {activeTool === 'voice' && (
        <VoiceAudioMixerPanel
          audioUrl={audioUrl}
          audioDuration={audioDuration}
          audioTrimStart={audioTrimStart}
          audioTrimEnd={audioTrimEnd}
          setAudioTrim={setAudioTrim}
          setAudio={setAudio}
          clearAudio={clearAudio}
          bgmUrl={bgmUrl}
          setBgmUrl={setBgmUrl}
          bgmDuration={bgmDuration}
          bgmTrimStart={bgmTrimStart}
          bgmTrimEnd={bgmTrimEnd}
          setBgmTrim={setBgmTrim}
          bgmVolume={bgmVolume}
          setBgmVolume={setBgmVolume}
          volume={volume}
          setVolume={setVolume}
          muteRawVideo={reelTemplate.muteOriginalVideoAudio}
          onToggleMuteRawVideo={(muted) => updateReelTemplate({ muteOriginalVideoAudio: muted })}
          duration={duration}
          onAlignVideoToVo={clips.length > 0 ? alignClipsToVoiceover : undefined}
          ttsPanel={
            <EnhancedVoicePanel
              settings={voiceSettings}
              onSettingsChange={setVoiceSettings}
              onGenerate={handleGenerateVoice}
              isGenerating={isGeneratingVoice}
              previewUrl={previewVoiceUrl}
              onApply={handleApplyVoiceWithDuration}
              script={generatedScript}
            />
          }
        />
      )}

      {/* CAPTION EDITOR PANEL */}
      {activeTool === 'captions' && (
        <div className="flex flex-col h-full bg-[#141414]">
          <div className="p-4 border-b border-[#1f1f1f] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">Captions Studio</h2>
                <p className="text-[10px] text-gray-500">Multi-engine AI transcription &amp; fine editing</p>
              </div>
            </div>

            {/* Engine & Language Controls */}
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={captionOpts.provider}
                onChange={(e) =>
                  setCaptionOpts((p) => ({ ...p, provider: e.target.value as CaptionGenOptions['provider'] }))
                }
                className="bg-[#1a1a1a] border border-[#2a2a2a] rounded-lg px-2 py-1.5 text-[11px] text-white outline-none"
              >
                <option value="hybrid">Hybrid AI (Best)</option>
                <option value="groq">Groq Whisper (Free)</option>
                <option value="deepgram">Deepgram Nova-3</option>
                <option value="gemini">Gemini Vision+Audio</option>
              </select>

              <select
                value={captionOpts.language}
                onChange={(e) =>
                  setCaptionOpts((p) => ({ ...p, language: e.target.value as CaptionGenOptions['language'] }))
                }
                className="bg-[#1a1a1a] border border-[#2a2a2a] rounded-lg px-2 py-1.5 text-[11px] text-white outline-none"
              >
                <option value="auto">Auto (Hinglish/En)</option>
                <option value="en">English</option>
                <option value="hi">Hindi / Urdu</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-gray-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={captionOpts.romanize}
                  onChange={(e) => setCaptionOpts((p) => ({ ...p, romanize: e.target.checked }))}
                  className="accent-amber-400"
                />
                Romanize Hinglish
              </label>

              <button
                onClick={() => handleAutoCaption(captionOpts)}
                disabled={isTranscribing}
                className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition"
              >
                {isTranscribing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                {captions.length > 0 ? 'Regenerate' : 'Auto-Generate'}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto modern-scrollbar">
            {captions.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-6 space-y-4">
                <div className="w-16 h-16 bg-gradient-to-br from-amber-500/15 to-purple-500/15 rounded-full flex items-center justify-center border border-amber-500/30">
                  <Bot className="w-7 h-7 text-amber-400" />
                </div>
                <div className="text-center space-y-1">
                  <h3 className="text-sm font-bold text-white">No Captions Yet</h3>
                  <p className="text-[11px] text-gray-500 max-w-[230px] mx-auto leading-relaxed">
                    Choose an AI engine above and click Auto-Generate, or add lines manually.
                  </p>
                </div>
                <button
                  onClick={() =>
                    addCaption({ start: 0.5, end: 2.5, text: 'Assalamu alaikum bhaiyon,' })
                  }
                  className="px-4 py-2 bg-[#1e1e1e] hover:bg-[#282828] border border-white/10 rounded-lg text-xs font-semibold text-gray-200 flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Add First Caption Line
                </button>
              </div>
            ) : (
              <CaptionTabsPanel
                captions={captions}
                defaultCaptionStyle={defaultCaptionStyle}
                setDefaultCaptionStyle={setDefaultCaptionStyle}
                updateCaption={updateCaption}
                addCaption={addCaption}
                removeCaption={removeCaption}
                splitCaption={splitCaption}
                mergeWithNextCaption={mergeWithNextCaption}
                replaceInCaptions={replaceInCaptions}
                setCurrentTime={setCurrentTime}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ========== REEL OVERLAY & AUDIO MIX PANEL ==========
const ReelOverlayPanel = ({
  reelTemplate,
  updateReelTemplate,
  audioUrl,
  setAudio,
  bgmUrl,
  setBgmUrl,
  bgmVolume,
  setBgmVolume,
  duration,
  setCurrentTime,
  isDirectingReel,
  handleRunReelDirector,
}: {
  reelTemplate: ReturnType<typeof useTimelineStore.getState>['reelTemplate'];
  updateReelTemplate: ReturnType<typeof useTimelineStore.getState>['updateReelTemplate'];
  audioUrl: string | null;
  setAudio: (url: string, duration: number) => void;
  bgmUrl: string | null;
  setBgmUrl: (url: string | null) => void;
  bgmVolume: number;
  setBgmVolume: (vol: number) => void;
  duration: number;
  setCurrentTime: (t: number) => void;
  isDirectingReel: boolean;
  handleRunReelDirector?: () => void;
}) => {
  const voInputRef = useRef<HTMLInputElement>(null);
  const bgmInputRef = useRef<HTMLInputElement>(null);
  const [uploadingKind, setUploadingKind] = useState<'vo' | 'bgm' | null>(null);

  const handleUploadVo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadingKind('vo');
    try {
      const items = await Promise.all(
        files.map(async (f) => ({
          url: await uploadMediaLocally(f),
          dataUrl: f.size <= 3_000_000 ? await fileToDataUrl(f).catch(() => undefined) : undefined,
          pauseAfter: 0.35,
        }))
      );
      const mergeRes = await fetch('/api/audio/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voItems: items, trimSilence: true, gapSeconds: 0.35 }),
      });
      if (!mergeRes.ok) throw new Error('Audio merge failed');
      const data = await mergeRes.json();
      setAudio(data.url, data.duration || duration);
    } catch {
      alert('Failed to upload voiceover audio.');
    } finally {
      setUploadingKind(null);
      e.target.value = '';
    }
  };

  const handleUploadBgm = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingKind('bgm');
    try {
      const rawUrl = await uploadMediaLocally(file);
      const bgmDataUrl = file.size <= 3_000_000 ? await fileToDataUrl(file).catch(() => null) : null;
      const normRes = await fetch('/api/audio/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'normalize_bgm', bgmUrl: rawUrl, bgmDataUrl }),
      });
      if (normRes.ok) {
        const d = await normRes.json();
        setBgmUrl(d.url || rawUrl);
      } else {
        setBgmUrl(rawUrl);
      }
    } catch {
      alert('Failed to upload BGM file.');
    } finally {
      setUploadingKind(null);
      e.target.value = '';
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-5 border-b border-[#1f1f1f] flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            Reel &amp; Audio Studio
          </h2>
          <p className="text-[10px] text-gray-500">Day/Masjid overlays, AI Director, VO &amp; BGM</p>
        </div>
        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 cursor-pointer">
          <input
            type="checkbox"
            checked={reelTemplate.enabled}
            onChange={(e) => updateReelTemplate({ enabled: e.target.checked })}
            className="accent-amber-400"
          />
          Active
        </label>
      </div>

      <div className="flex-1 p-4 overflow-y-auto modern-scrollbar space-y-5">
        {/* Dynamic Badges */}
        <div className="bg-[#1a1a1a] border border-gray-800 rounded-xl p-3.5 space-y-3">
          <p className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">Top Badges</p>

          <div>
            <label className="text-[10px] text-gray-400 block mb-1">Day / Series Label</label>
            <input
              type="text"
              value={reelTemplate.dayLabel}
              onChange={(e) => updateReelTemplate({ dayLabel: e.target.value.toUpperCase() })}
              className="w-full bg-[#111] border border-gray-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
            />
            <div className="flex gap-1 mt-1.5">
              {['DAY 1', 'DAY 14', 'DAY 23', 'DAY 30'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => updateReelTemplate({ dayLabel: d })}
                  className="text-[10px] px-2 py-0.5 bg-black/40 border border-white/10 rounded text-gray-300 hover:border-amber-400"
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[10px] text-gray-400">Hook Title</label>
              <div className="flex items-center gap-1 bg-[#111] border border-gray-800 rounded px-1">
                <button
                  type="button"
                  onClick={() =>
                    updateReelTemplate({
                      hookFontSize: Math.max(20, (reelTemplate.hookFontSize ?? 36) - 1),
                    })
                  }
                  className="px-1 text-gray-400 hover:text-white text-xs font-bold"
                  title="Decrease hook size by 1"
                >
                  −
                </button>
                <input
                  type="number"
                  min={20}
                  max={56}
                  step={1}
                  value={reelTemplate.hookFontSize ?? 36}
                  onChange={(e) =>
                    updateReelTemplate({
                      hookFontSize: Math.max(20, Math.min(56, Math.round(Number(e.target.value) || 36))),
                    })
                  }
                  className="w-8 bg-transparent text-center text-[10px] font-mono text-amber-300 outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateReelTemplate({
                      hookFontSize: Math.min(56, (reelTemplate.hookFontSize ?? 36) + 1),
                    })
                  }
                  className="px-1 text-gray-400 hover:text-white text-xs font-bold"
                  title="Increase hook size by 1"
                >
                  +
                </button>
              </div>
            </div>
            <input
              type="text"
              value={reelTemplate.hookTitle}
              onChange={(e) => updateReelTemplate({ hookTitle: e.target.value.toUpperCase() })}
              className="w-full bg-[#111] border border-gray-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[10px] text-gray-400">Masjid / Location Name</label>
              <div className="flex items-center gap-1 bg-[#111] border border-gray-800 rounded px-1">
                <button
                  type="button"
                  onClick={() =>
                    updateReelTemplate({
                      locationFontSize: Math.max(16, (reelTemplate.locationFontSize ?? 30) - 1),
                    })
                  }
                  className="px-1 text-gray-400 hover:text-white text-xs font-bold"
                  title="Decrease location size by 1"
                >
                  −
                </button>
                <input
                  type="number"
                  min={16}
                  max={48}
                  step={1}
                  value={reelTemplate.locationFontSize ?? 30}
                  onChange={(e) =>
                    updateReelTemplate({
                      locationFontSize: Math.max(16, Math.min(48, Math.round(Number(e.target.value) || 30))),
                    })
                  }
                  className="w-8 bg-transparent text-center text-[10px] font-mono text-amber-300 outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateReelTemplate({
                      locationFontSize: Math.min(48, (reelTemplate.locationFontSize ?? 30) + 1),
                    })
                  }
                  className="px-1 text-gray-400 hover:text-white text-xs font-bold"
                  title="Increase location size by 1"
                >
                  +
                </button>
              </div>
            </div>
            <input
              type="text"
              value={reelTemplate.locationLabel}
              onChange={(e) => updateReelTemplate({ locationLabel: e.target.value.toUpperCase() })}
              className="w-full bg-[#111] border border-gray-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-gray-400 mb-1">
              <span>Switch Hook → Location At</span>
              <span className="font-mono text-amber-300">{reelTemplate.badgeSwitchTime.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min="2"
              max={Math.max(15, Math.floor(duration))}
              step="0.2"
              value={reelTemplate.badgeSwitchTime}
              onChange={(e) => updateReelTemplate({ badgeSwitchTime: parseFloat(e.target.value) })}
              className="w-full h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-400"
            />
          </div>
        </div>

        {/* AI Instructions & Vision Director */}
        <div className="bg-[#1a1a1a] border border-gray-800 rounded-xl p-3.5 space-y-2.5">
          <p className="text-[10px] font-bold text-purple-400 uppercase tracking-wider">AI Vision Director</p>
          <textarea
            value={reelTemplate.instructionPrompt || ''}
            onChange={(e) => updateReelTemplate({ instructionPrompt: e.target.value })}
            rows={2}
            placeholder="Instructions for AI (e.g. Day 23 at Noor Masjid, emotional Fajr outro)..."
            className="w-full bg-[#111] border border-gray-800 focus:border-purple-400 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none resize-none"
          />
          {handleRunReelDirector && (
            <button
              type="button"
              onClick={handleRunReelDirector}
              disabled={isDirectingReel}
              className="w-full py-2 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition"
            >
              {isDirectingReel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {isDirectingReel ? 'AI Viewing Video...' : 'Analyze Video & Craft Outro'}
            </button>
          )}
          {reelTemplate.visualSummary && (
            <p className="text-[10px] text-gray-400 leading-relaxed bg-black/30 p-2 rounded-lg">
              {reelTemplate.visualSummary}
            </p>
          )}
        </div>

        {/* Outro Card Settings */}
        <div className="bg-[#1a1a1a] border border-gray-800 rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">Outro Quote Card</p>
            <input
              type="checkbox"
              checked={reelTemplate.outroEnabled}
              onChange={(e) => updateReelTemplate({ outroEnabled: e.target.checked })}
              className="accent-amber-400"
            />
          </div>

          {reelTemplate.outroEnabled && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between gap-1 bg-[#111] border border-gray-800 rounded px-2 py-1">
                  <span className="text-[10px] text-gray-400">Start (s)</span>
                  <input
                    type="number"
                    step="0.1"
                    value={reelTemplate.outroStart}
                    onChange={(e) => updateReelTemplate({ outroStart: Math.max(0, parseFloat(e.target.value) || 0) })}
                    className="w-14 bg-transparent text-xs text-white text-right font-mono outline-none"
                  />
                </div>
                <div className="flex items-center justify-between gap-1 bg-[#111] border border-gray-800 rounded px-2 py-1">
                  <span className="text-[10px] text-gray-400">Dur (s)</span>
                  <input
                    type="number"
                    min="2"
                    max="15"
                    step="0.5"
                    value={reelTemplate.outroDuration ?? 5.0}
                    onChange={(e) =>
                      updateReelTemplate({ outroDuration: Math.max(2, Math.min(15, parseFloat(e.target.value) || 5.0)) })
                    }
                    className="w-12 bg-transparent text-xs text-amber-300 text-right font-mono outline-none"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCurrentTime(Math.min(duration, (reelTemplate.outroStart || 0) + 0.8))}
                className="w-full py-1.5 rounded-lg bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/30 text-[11px] font-bold text-amber-300 transition"
              >
                Preview Outro Frame
              </button>

              <input
                type="text"
                value={reelTemplate.outroTopLines[0]}
                onChange={(e) =>
                  updateReelTemplate({ outroTopLines: [e.target.value, reelTemplate.outroTopLines[1]] })
                }
                placeholder="White line 1"
                className="w-full bg-[#111] border border-gray-800 rounded px-2.5 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={reelTemplate.outroTopLines[1]}
                onChange={(e) =>
                  updateReelTemplate({ outroTopLines: [reelTemplate.outroTopLines[0], e.target.value] })
                }
                placeholder="White line 2"
                className="w-full bg-[#111] border border-gray-800 rounded px-2.5 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={reelTemplate.outroPunchLines[0]}
                onChange={(e) =>
                  updateReelTemplate({ outroPunchLines: [e.target.value, reelTemplate.outroPunchLines[1]] })
                }
                placeholder="Gold serif line 1"
                className="w-full bg-[#111] border border-gray-800 rounded px-2.5 py-1.5 text-xs text-amber-300"
              />
              <input
                type="text"
                value={reelTemplate.outroPunchLines[1]}
                onChange={(e) =>
                  updateReelTemplate({ outroPunchLines: [reelTemplate.outroPunchLines[0], e.target.value] })
                }
                placeholder="White serif line 2"
                className="w-full bg-[#111] border border-gray-800 rounded px-2.5 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={reelTemplate.outroFooter}
                onChange={(e) => updateReelTemplate({ outroFooter: e.target.value.toUpperCase() })}
                placeholder="Footer line"
                className="w-full bg-[#111] border border-gray-800 rounded px-2.5 py-1.5 text-xs text-gray-300"
              />
            </div>
          )}
        </div>

        {/* Voiceover & BGM Mix */}
        <div className="bg-[#1a1a1a] border border-gray-800 rounded-xl p-3.5 space-y-3">
          <p className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">Voiceover &amp; BGM Mix</p>

          <input
            ref={voInputRef}
            type="file"
            accept="audio/*,video/mp4,.m4a,.mp3,.wav,.mpeg,.ogg,.aac"
            multiple
            className="hidden"
            onChange={handleUploadVo}
          />
          <button
            type="button"
            onClick={() => voInputRef.current?.click()}
            disabled={uploadingKind === 'vo'}
            className="w-full py-2 px-3 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 rounded-lg text-xs font-semibold text-emerald-300 flex items-center justify-center gap-2 transition"
          >
            {uploadingKind === 'vo' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
            {audioUrl ? 'Replace Voiceover (1 or more)' : 'Upload Voiceover (1 or more)'}
          </button>

          <label className="flex items-center gap-2 text-[11px] text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={reelTemplate.muteOriginalVideoAudio}
              onChange={(e) => updateReelTemplate({ muteOriginalVideoAudio: e.target.checked })}
              className="accent-emerald-500"
            />
            Mute raw video clip audio
          </label>

          <div className="pt-2 border-t border-white/10 space-y-2">
            <input
              ref={bgmInputRef}
              type="file"
              accept="audio/*,video/mp4,.mp4,.m4a,.mp3,.wav"
              className="hidden"
              onChange={handleUploadBgm}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => bgmInputRef.current?.click()}
                disabled={uploadingKind === 'bgm'}
                className="flex-1 py-2 px-3 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded-lg text-xs font-semibold text-amber-300 flex items-center justify-center gap-1.5 transition"
              >
                {uploadingKind === 'bgm' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Music className="w-3.5 h-3.5" />}
                {bgmUrl ? 'Change BGM' : 'Upload BGM'}
              </button>
              {bgmUrl && (
                <button
                  type="button"
                  onClick={() => setBgmUrl(null)}
                  className="px-2.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 rounded-lg text-red-400"
                  title="Remove BGM"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div>
              <div className="flex justify-between text-[10px] text-gray-400 mb-1">
                <span className="flex items-center gap-1">
                  <Volume2 className="w-3 h-3 text-amber-400" /> BGM Volume (Auto-Ducked)
                </span>
                <span className="font-mono text-amber-300">{Math.round(bgmVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="0.4"
                step="0.01"
                value={bgmVolume}
                onChange={(e) => setBgmVolume(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-400"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ========== TABBED CAPTION EDITOR PANEL ==========
const CaptionTabsPanel = ({
  captions,
  defaultCaptionStyle,
  setDefaultCaptionStyle,
  updateCaption,
  addCaption,
  removeCaption,
  splitCaption,
  mergeWithNextCaption,
  replaceInCaptions,
  setCurrentTime,
}: {
  captions: Caption[];
  defaultCaptionStyle: ReturnType<typeof useTimelineStore.getState>['defaultCaptionStyle'];
  setDefaultCaptionStyle: ReturnType<typeof useTimelineStore.getState>['setDefaultCaptionStyle'];
  updateCaption: ReturnType<typeof useTimelineStore.getState>['updateCaption'];
  addCaption: ReturnType<typeof useTimelineStore.getState>['addCaption'];
  removeCaption: ReturnType<typeof useTimelineStore.getState>['removeCaption'];
  splitCaption: ReturnType<typeof useTimelineStore.getState>['splitCaption'];
  mergeWithNextCaption: ReturnType<typeof useTimelineStore.getState>['mergeWithNextCaption'];
  replaceInCaptions: ReturnType<typeof useTimelineStore.getState>['replaceInCaptions'];
  setCurrentTime: (t: number) => void;
}) => {
  const [activeTab, setActiveTab] = useState<'script' | 'edit'>('script');
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [showFindReplace, setShowFindReplace] = useState(false);

  const nudgeTime = (idx: number, field: 'start' | 'end', delta: number) => {
    const cap = captions[idx];
    if (!cap) return;
    const nextVal = Math.max(0, Number((cap[field] + delta).toFixed(2)));
    if (field === 'start' && nextVal < cap.end - 0.1) {
      updateCaption(idx, { start: nextVal });
    } else if (field === 'end' && nextVal > cap.start + 0.1) {
      updateCaption(idx, { end: nextVal });
    }
  };

  const handleAddLine = () => {
    const lastEnd = captions.length > 0 ? captions[captions.length - 1].end : 0;
    addCaption({
      start: Number((lastEnd + 0.2).toFixed(2)),
      end: Number((lastEnd + 2.2).toFixed(2)),
      text: 'New caption line',
    });
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex border-b border-[#1f1f1f] bg-[#141414] sticky top-0 z-10">
        <button
          onClick={() => setActiveTab('script')}
          className={`flex-1 py-2.5 px-4 text-xs font-bold transition-all relative ${
            activeTab === 'script'
              ? 'text-white bg-[#1a1a1a]'
              : 'text-gray-500 hover:text-gray-300 hover:bg-[#181818]'
          }`}
        >
          Lines ({captions.length})
          {activeTab === 'script' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-400" />}
        </button>
        <button
          onClick={() => setActiveTab('edit')}
          className={`flex-1 py-2.5 px-4 text-xs font-bold transition-all relative ${
            activeTab === 'edit'
              ? 'text-white bg-[#1a1a1a]'
              : 'text-gray-500 hover:text-gray-300 hover:bg-[#181818]'
          }`}
        >
          Style &amp; Presets
          {activeTab === 'edit' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-400" />}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto modern-scrollbar">
        {activeTab === 'script' ? (
          <div className="p-3 space-y-2.5">
            {/* Toolbar: Find & Replace + Add Line */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowFindReplace(!showFindReplace)}
                className="text-[11px] px-2.5 py-1 rounded-lg bg-[#1a1a1a] border border-gray-800 hover:border-gray-600 text-gray-300 flex items-center gap-1"
              >
                <Search className="w-3 h-3" /> Find &amp; Replace
              </button>
              <button
                type="button"
                onClick={handleAddLine}
                className="text-[11px] px-2.5 py-1 rounded-lg bg-[#1a1a1a] border border-gray-800 hover:border-amber-400 text-amber-300 flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Add Line
              </button>
            </div>

            {showFindReplace && (
              <div className="bg-[#1a1a1a] border border-gray-800 rounded-lg p-2.5 space-y-2">
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={findText}
                    onChange={(e) => setFindText(e.target.value)}
                    placeholder="Find word..."
                    className="bg-[#111] border border-gray-800 rounded px-2 py-1 text-[11px] text-white outline-none"
                  />
                  <input
                    type="text"
                    value={replaceText}
                    onChange={(e) => setReplaceText(e.target.value)}
                    placeholder="Replace with..."
                    className="bg-[#111] border border-gray-800 rounded px-2 py-1 text-[11px] text-white outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const count = replaceInCaptions(findText, replaceText);
                    if (count > 0) setFindText('');
                  }}
                  className="w-full py-1 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 rounded text-[11px] font-bold text-amber-300"
                >
                  Replace All
                </button>
              </div>
            )}

            {captions.map((cap, i) => (
              <div
                key={i}
                className="bg-[#1a1a1a] p-2.5 rounded-lg border border-gray-800 hover:border-gray-700 transition focus-within:border-amber-500/50 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => nudgeTime(i, 'start', -0.1)}
                      className="px-1 text-[10px] bg-black/40 text-gray-400 hover:text-white rounded"
                      title="Start -0.1s"
                    >
                      -
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurrentTime(cap.start)}
                      className="text-[10px] font-mono text-amber-300 bg-amber-500/10 px-1.5 py-0.5 rounded hover:bg-amber-500/20"
                      title="Jump to timestamp"
                    >
                      {Number(cap.start).toFixed(2)}s
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeTime(i, 'start', 0.1)}
                      className="px-1 text-[10px] bg-black/40 text-gray-400 hover:text-white rounded"
                      title="Start +0.1s"
                    >
                      +
                    </button>
                    <span className="text-[10px] text-gray-600">→</span>
                    <button
                      type="button"
                      onClick={() => nudgeTime(i, 'end', -0.1)}
                      className="px-1 text-[10px] bg-black/40 text-gray-400 hover:text-white rounded"
                      title="End -0.1s"
                    >
                      -
                    </button>
                    <span className="text-[10px] font-mono text-gray-300 bg-black/40 px-1.5 py-0.5 rounded">
                      {Number(cap.end).toFixed(2)}s
                    </span>
                    <button
                      type="button"
                      onClick={() => nudgeTime(i, 'end', 0.1)}
                      className="px-1 text-[10px] bg-black/40 text-gray-400 hover:text-white rounded"
                      title="End +0.1s"
                    >
                      +
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => splitCaption(i)}
                      className="p-1 text-gray-500 hover:text-blue-400"
                      title="Split into 2 lines"
                    >
                      <Scissors className="w-3 h-3" />
                    </button>
                    {i < captions.length - 1 && (
                      <button
                        type="button"
                        onClick={() => mergeWithNextCaption(i)}
                        className="p-1 text-gray-500 hover:text-emerald-400"
                        title="Merge with next line"
                      >
                        <Merge className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeCaption(i)}
                      className="p-1 text-gray-500 hover:text-red-400"
                      title="Delete line"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <textarea
                  value={cap.text}
                  onChange={(e) => updateCaption(i, { text: e.target.value })}
                  className="w-full bg-transparent text-xs text-gray-100 outline-none resize-none leading-relaxed"
                  rows={Math.max(1, Math.ceil(cap.text.length / 32))}
                />
              </div>
            ))}
          </div>
        ) : (
          <CaptionStyleEditor style={defaultCaptionStyle} onChange={setDefaultCaptionStyle} />
        )}
      </div>
    </div>
  );
};

// ========== REUSABLE AUDIO TRIM CONTROLS ==========
const AudioTrimControls = ({
  label,
  totalDuration,
  trimStart,
  trimEnd,
  accentClass = 'emerald',
  onChange,
}: {
  label: string;
  totalDuration: number | null;
  trimStart: number;
  trimEnd: number | null;
  accentClass?: 'emerald' | 'amber';
  onChange: (start: number, end: number | null, skipHistory?: boolean) => void;
}) => {
  const maxDur = totalDuration && totalDuration > 0.4 ? Number(totalDuration.toFixed(2)) : 60;
  const startVal = Math.max(0, Math.min(maxDur - 0.2, trimStart || 0));
  const endVal = trimEnd && trimEnd > startVal + 0.2 ? Math.min(maxDur, trimEnd) : maxDur;
  const span = Math.max(0.2, endVal - startVal);
  const isTrimmed = startVal > 0.05 || (totalDuration ? endVal < maxDur - 0.05 : trimEnd !== null);
  const accentText = accentClass === 'amber' ? 'text-amber-300' : 'text-emerald-300';
  const sliderAccent = accentClass === 'amber' ? 'accent-amber-400' : 'accent-emerald-400';

  return (
    <div className="bg-black/30 border border-white/[0.08] rounded-xl p-2.5 space-y-2">
      <div className="flex items-center justify-between text-[10px]">
        <span className="font-bold text-gray-300 flex items-center gap-1">
          <Scissors className="w-3 h-3 text-gray-400" />
          {label} Trim
        </span>
        <div className="flex items-center gap-1.5">
          <span className={`font-mono font-bold ${accentText}`}>
            {startVal.toFixed(1)}s–{endVal.toFixed(1)}s ({span.toFixed(1)}s)
          </span>
          {isTrimmed && (
            <button
              type="button"
              onClick={() => onChange(0, totalDuration ? maxDur : null)}
              className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/15 text-[9px] text-gray-300 font-semibold"
              title="Reset trim to full audio"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-gray-400 w-7">In</span>
          <button
            type="button"
            onClick={() => onChange(Math.max(0, startVal - 0.2), endVal)}
            className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] font-mono text-gray-300"
          >
            -0.2
          </button>
          <input
            type="range"
            min="0"
            max={Math.max(0.2, endVal - 0.2)}
            step="0.1"
            value={startVal}
            onChange={(e) => onChange(parseFloat(e.target.value), endVal, true)}
            className={`flex-1 h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer ${sliderAccent}`}
          />
          <button
            type="button"
            onClick={() => onChange(Math.min(endVal - 0.2, startVal + 0.2), endVal)}
            className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] font-mono text-gray-300"
          >
            +0.2
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[10px] text-gray-400 w-7">Out</span>
          <button
            type="button"
            onClick={() => onChange(startVal, Math.max(startVal + 0.2, endVal - 0.2))}
            className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] font-mono text-gray-300"
          >
            -0.2
          </button>
          <input
            type="range"
            min={Math.min(maxDur, startVal + 0.2)}
            max={maxDur}
            step="0.1"
            value={endVal}
            onChange={(e) => onChange(startVal, parseFloat(e.target.value), true)}
            className={`flex-1 h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer ${sliderAccent}`}
          />
          <button
            type="button"
            onClick={() => onChange(startVal, Math.min(maxDur, endVal + 0.2))}
            className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] font-mono text-gray-300"
          >
            +0.2
          </button>
        </div>
      </div>
    </div>
  );
};

// ========== UNIFIED VOICE & AUDIO MIXER PANEL ==========
const VoiceAudioMixerPanel = ({
  audioUrl,
  audioDuration,
  audioTrimStart,
  audioTrimEnd,
  setAudioTrim,
  setAudio,
  clearAudio,
  bgmUrl,
  setBgmUrl,
  bgmDuration,
  bgmTrimStart,
  bgmTrimEnd,
  setBgmTrim,
  bgmVolume,
  setBgmVolume,
  volume,
  setVolume,
  muteRawVideo,
  onToggleMuteRawVideo,
  duration,
  onAlignVideoToVo,
  ttsPanel,
}: {
  audioUrl: string | null;
  audioDuration: number | null;
  audioTrimStart: number;
  audioTrimEnd: number | null;
  setAudioTrim: (start: number, end: number | null, skipHistory?: boolean) => void;
  setAudio: (url: string, duration: number) => void;
  clearAudio: () => void;
  bgmUrl: string | null;
  setBgmUrl: (url: string | null) => void;
  bgmDuration: number | null;
  bgmTrimStart: number;
  bgmTrimEnd: number | null;
  setBgmTrim: (start: number, end: number | null, skipHistory?: boolean) => void;
  bgmVolume: number;
  setBgmVolume: (vol: number) => void;
  volume: number;
  setVolume: (vol: number) => void;
  muteRawVideo: boolean;
  onToggleMuteRawVideo: (muted: boolean) => void;
  duration: number;
  onAlignVideoToVo?: () => boolean;
  ttsPanel: React.ReactNode;
}) => {
  const [tab, setTab] = useState<'mixer' | 'tts'>('mixer');
  const [busy, setBusy] = useState<'vo' | 'bgm' | null>(null);
  const voRef = useRef<HTMLInputElement>(null);
  const bgmRef = useRef<HTMLInputElement>(null);

  const handleUploadVo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setBusy('vo');
    try {
      const items = await Promise.all(
        files.map(async (f) => ({
          url: await uploadMediaLocally(f),
          dataUrl: f.size <= 3_000_000 ? await fileToDataUrl(f).catch(() => undefined) : undefined,
          pauseAfter: 0.35,
        }))
      );
      const res = await fetch('/api/audio/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voItems: items, trimSilence: true, gapSeconds: 0.35 }),
      });
      if (!res.ok) throw new Error('Failed to process voiceover');
      const data = await res.json();
      setAudio(data.url, data.duration || duration);
    } catch {
      alert('Failed to process voiceover audio.');
    } finally {
      setBusy(null);
      e.target.value = '';
    }
  };

  const handleUploadBgm = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy('bgm');
    try {
      const rawUrl = await uploadMediaLocally(file);
      const bgmDataUrl = file.size <= 3_000_000 ? await fileToDataUrl(file).catch(() => null) : null;
      const normRes = await fetch('/api/audio/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'normalize_bgm', bgmUrl: rawUrl, bgmDataUrl }),
      });
      if (normRes.ok) {
        const d = await normRes.json();
        setBgmUrl(d.url || rawUrl);
      } else {
        setBgmUrl(rawUrl);
      }
    } catch {
      alert('Failed to process BGM file.');
    } finally {
      setBusy(null);
      e.target.value = '';
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex border-b border-white/[0.08] bg-[#111318] sticky top-0 z-10">
        <button
          onClick={() => setTab('mixer')}
          className={`flex-1 py-3 text-xs font-bold relative ${
            tab === 'mixer' ? 'text-white bg-[#171922]' : 'text-gray-400 hover:text-white'
          }`}
        >
          Voice &amp; BGM Mixer
          {tab === 'mixer' && <div className="absolute bottom-0 inset-x-0 h-0.5 bg-amber-400" />}
        </button>
        <button
          onClick={() => setTab('tts')}
          className={`flex-1 py-3 text-xs font-bold relative ${
            tab === 'tts' ? 'text-white bg-[#171922]' : 'text-gray-400 hover:text-white'
          }`}
        >
          AI TTS Voice
          {tab === 'tts' && <div className="absolute bottom-0 inset-x-0 h-0.5 bg-purple-400" />}
        </button>
      </div>

      {tab === 'tts' ? (
        <div className="flex-1 overflow-y-auto modern-scrollbar">{ttsPanel}</div>
      ) : (
        <div className="flex-1 p-4 overflow-y-auto modern-scrollbar space-y-4">
          {/* Voiceover Card */}
          <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white flex items-center gap-2">
                <Mic className="w-4 h-4 text-emerald-400" /> Voiceover Track
              </span>
              <span className="text-[10px] font-mono text-emerald-300">
                {audioUrl ? `Active${audioDuration ? ` • ${audioDuration.toFixed(1)}s` : ''}` : 'None'}
              </span>
            </div>

            <input
              ref={voRef}
              type="file"
              accept="audio/*,video/mp4,.m4a,.mp3,.wav,.mpeg,.ogg,.aac"
              multiple
              className="hidden"
              onChange={handleUploadVo}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => voRef.current?.click()}
                disabled={busy === 'vo'}
                className="flex-1 py-2.5 px-3 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 rounded-xl text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5 transition"
              >
                {busy === 'vo' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                {audioUrl ? 'Replace VO (1+ files)' : 'Upload VO (1+ files)'}
              </button>
              {audioUrl && (
                <button
                  type="button"
                  onClick={clearAudio}
                  className="px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400"
                  title="Remove Voiceover"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {audioUrl && (
              <AudioTrimControls
                label="Voiceover"
                totalDuration={audioDuration}
                trimStart={audioTrimStart}
                trimEnd={audioTrimEnd}
                accentClass="emerald"
                onChange={setAudioTrim}
              />
            )}

            {audioUrl && onAlignVideoToVo && (() => {
              const voStart = Math.max(0, audioTrimStart || 0);
              const voEnd =
                audioTrimEnd && audioTrimEnd > voStart + 0.1
                  ? audioTrimEnd
                  : audioDuration || 0;
              const trimmedVoDur = Math.max(0, voEnd - voStart);
              return (
                <button
                  type="button"
                  onClick={() => onAlignVideoToVo()}
                  className="w-full py-2 px-3 rounded-xl border border-amber-400/35 bg-amber-400/10 hover:bg-amber-400/20 text-xs font-bold text-amber-300 flex items-center justify-center gap-1.5 transition"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Match Video Clips to VO ({trimmedVoDur > 0 ? trimmedVoDur.toFixed(1) : '--'}s)
                </button>
              );
            })()}

            {/* Mute Raw Video Audio Toggle */}
            <button
              type="button"
              onClick={() => onToggleMuteRawVideo(!muteRawVideo)}
              className={`w-full py-2 px-3 rounded-xl border flex items-center justify-between text-xs font-semibold transition ${
                muteRawVideo
                  ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                  : 'bg-black/30 border-white/10 text-gray-400'
              }`}
            >
              <span>Mute Raw Video Sound</span>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-black/40">
                {muteRawVideo ? 'MUTED' : 'ON'}
              </span>
            </button>

            <div>
              <div className="flex justify-between text-[11px] text-gray-400 mb-1">
                <span>Preview Master Volume</span>
                <span className="font-mono text-white">{Math.round(volume * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={volume}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-emerald-400"
              />
            </div>
          </div>

          {/* BGM Card */}
          <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white flex items-center gap-2">
                <Music className="w-4 h-4 text-amber-400" /> Background Music
              </span>
              <span className="text-[10px] font-mono text-amber-300">
                {bgmUrl ? `Active • ${Math.round(bgmVolume * 100)}%` : 'None'}
              </span>
            </div>

            <input
              ref={bgmRef}
              type="file"
              accept="audio/*,video/mp4,.mp4,.m4a,.mp3,.wav"
              className="hidden"
              onChange={handleUploadBgm}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => bgmRef.current?.click()}
                disabled={busy === 'bgm'}
                className="flex-1 py-2.5 px-3 bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 rounded-xl text-xs font-bold text-amber-300 flex items-center justify-center gap-1.5 transition"
              >
                {busy === 'bgm' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Music className="w-3.5 h-3.5" />}
                {bgmUrl ? 'Change BGM (Audio/MP4)' : 'Upload BGM (Audio/MP4)'}
              </button>
              {bgmUrl && (
                <button
                  type="button"
                  onClick={() => setBgmUrl(null)}
                  className="px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400"
                  title="Remove BGM"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {bgmUrl && (
              <AudioTrimControls
                label="BGM Loop"
                totalDuration={bgmDuration}
                trimStart={bgmTrimStart}
                trimEnd={bgmTrimEnd}
                accentClass="amber"
                onChange={setBgmTrim}
              />
            )}

            <div>
              <div className="flex justify-between text-[11px] text-gray-400 mb-1">
                <span>BGM Volume (Auto-Ducked)</span>
                <span className="font-mono text-amber-300">{Math.round(bgmVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="0.45"
                step="0.01"
                value={bgmVolume}
                onChange={(e) => setBgmVolume(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-400"
              />
              <div className="flex gap-1.5 mt-2">
                {[
                  { label: 'Subtle 14%', val: 0.14 },
                  { label: 'Balanced 22%', val: 0.22 },
                  { label: 'Rich 32%', val: 0.32 },
                ].map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setBgmVolume(p.val)}
                    className={`flex-1 py-1 rounded-lg border text-[10px] font-semibold transition ${
                      Math.abs(bgmVolume - p.val) < 0.02
                        ? 'bg-amber-400/20 border-amber-400 text-amber-300'
                        : 'bg-black/30 border-white/10 text-gray-400 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
