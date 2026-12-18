'use client';

import { useState, useRef, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Download, Loader2, AlertCircle, ArrowLeft, Save, Clock, Menu } from 'lucide-react';

// Core & Stores
import { useTimelineStore } from '../../../core/stores/useTimelineStore';
import { FFmpegClient } from '../../../core/ffmpeg/client';
import { mergeAudioWithVideo } from '../../../core/ffmpeg/actions';

// Utils
import { applySmartAlignment } from '@/core/utils/intelligentSmartAlign';
import { uploadMediaFile } from '@/lib/clientUpload';

// Components
import { Sidebar } from '../../../components/layout/Sidebar';
import { ToolPanel, type CaptionGenOptions } from '../../../components/layout/ToolPanel';
import { Canvas } from '../../../components/studio/Canvas';
import { Timeline } from '../../../components/studio/Timeline';
import { TimelineControls } from '../../../components/studio/TimelineControls';

// FIX: Import the SmartAlignModal component
import SmartAlignModal from '@/components/NEW/SmartAlignModal';
import { CuratorModal } from '@/components/modals/CuratorModal';
import { ExportModal } from '@/components/modals/ExportModal';

export default function StudioPage() {
  const params = useParams();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectId = params.projectId as string;

  // Local State
  const [activeTool, setActiveTool] = useState('upload');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isGeneratingVoice, setIsGeneratingVoice] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isDirectingReel, setIsDirectingReel] = useState(false);
  const [previewVoiceUrl, setPreviewVoiceUrl] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [showBackConfirm, setShowBackConfirm] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [showSmartAlign, setShowSmartAlign] = useState(false);
  const [showCuratorModal, setShowCuratorModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [mobileView, setMobileView] = useState<'tools' | 'timeline'>('tools');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);



  const {
    setOriginalVideo, originalVideoUrl, setScript, appendScript, generatedScript,
    audioUrl, setAudio, setCaptions, captions,
    setIsPlaying, setCurrentTime, setDuration, duration,
    loadProject, saveProject, hasUnsavedChanges, updateProjectName, name: projectName,
    voiceSettings, addMediaToLibrary, addDirectMediaItem, clips
  } = useTimelineStore();

  useEffect(() => {
    FFmpegClient.getInstance().then(() => setReady(true)).catch(e => console.error(e));
  }, []);

  // 1. Load Project on Mount
  useEffect(() => {
    if (projectId) {
      loadProject(projectId);
      const st = useTimelineStore.getState();
      if (st.reelTemplate?.enabled) {
        setActiveTool(st.captions.length > 0 ? 'captions' : 'reel');
      }
    }
  }, [projectId]);

  // 2. Auto-Save Implementation
  useEffect(() => {
    if (hasUnsavedChanges) {
      setAutoSaveStatus('unsaved');
    }

    const interval = setInterval(() => {
      if (useTimelineStore.getState().hasUnsavedChanges) {
        setAutoSaveStatus('saving');
        saveProject();
        setTimeout(() => setAutoSaveStatus('saved'), 1000);
      }
    }, 30000); // 30 seconds

    return () => clearInterval(interval);
  }, [hasUnsavedChanges]);

  // Warn user before leaving if upload in progress
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isUploading || hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = 'Upload in progress or unsaved changes. Are you sure you want to leave?';
        return e.returnValue;
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isUploading, hasUnsavedChanges]);

  const handleBack = () => {
    if (hasUnsavedChanges) {
      setShowBackConfirm(true);
    } else {
      router.push('/');
    }
  };

  // Trigger Smart Align modal when sidebar tool is selected
  useEffect(() => {
    if (activeTool === 'smart-align') {
      setShowSmartAlign(true);
    }
  }, [activeTool]);

  // --- Intelligent Smart Alignment Logic ---
  const handleSmartAlign = async () => {
    if (!audioUrl || !originalVideoUrl || !generatedScript) {
      alert("Need video, audio, and script to perform smart alignment!");
      return;
    }

    setIsProcessing(true);
    setProgress(0);

    try {
      // Import the intelligent auto-sync function
      const { executeIntelligentAutoSync } = await import('@/core/align/intelligentAutoSync');

      // Execute intelligent auto-regeneration
      const result = await executeIntelligentAutoSync(
        originalVideoUrl,
        duration,
        audioUrl,
        generatedScript,
        voiceSettings,
        (message: string, percent: number) => {
          console.log(`${message} (${percent}%)`);
          setProgress(percent);
        }
      );

      console.log('✅ Smart Align Complete:', result.stats);

      // Apply regenerated content (NEVER change video duration!)
      setScript(result.newScript);
      setAudio(result.newAudioUrl, result.stats.newDuration); // Only update audio
      setCaptions(result.newCaptions);
      // Video duration stays the same - we matched audio to video, not vice versa

      // Show success message
      const accuracy = (result.stats.matchAccuracy * 100).toFixed(1);
      alert(`🎯 Smart Align Complete!

Video Duration: ${duration.toFixed(1)}s (unchanged)
Old Audio: ${result.stats.originalDuration.toFixed(1)}s
New Audio: ${result.stats.newDuration.toFixed(1)}s

Match Accuracy: ${accuracy}%
Iterations: ${result.stats.iterations}

✅ Script optimized for ${duration.toFixed(1)}s
✅ Voice regenerated to match video
✅ Captions perfectly synced
✅ Video unchanged!`);

    } catch (error) {
      console.error('Smart Align failed:', error);
      alert('Smart Align failed. Please try again or adjust your script manually.');
    } finally {
      setIsProcessing(false);
      setShowSmartAlign(false);
    }
  };



  const extractVideoDuration = (videoUrl: string): Promise<number> => {
    return new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;

      video.onloadedmetadata = () => {
        const duration = video.duration;
        video.remove();
        if (duration && isFinite(duration) && duration > 0) {
          resolve(duration);
        } else {
          reject(new Error('Invalid video duration'));
        }
      };

      video.onerror = () => {
        video.remove();
        reject(new Error('Failed to load video metadata'));
      };

      video.src = videoUrl;
      video.load();
    });
  };

  const analyzeVideo = async (file: File) => {
    setIsAnalyzing(true);
    const { setScript, appendScript } = useTimelineStore.getState();

    try {
      // Step 0: Check cache first for instant results
      console.log('🔍 Checking analysis cache...');
      const { getCachedAnalysis, setCachedAnalysis } = await import('@/core/utils/analysisCache');
      const cachedScript = await getCachedAnalysis(file);

      if (cachedScript) {
        console.log('⚡ Using cached analysis - instant result!');
        setScript(cachedScript);
        setIsAnalyzing(false);
        return;
      }

      // Step 1: Validate video size
      const fileSizeMB = file.size / 1024 / 1024;
      console.log(`📹 Analyzing video: ${fileSizeMB.toFixed(2)} MB`);

      if (fileSizeMB > 100) {
        alert('⚠️ Video Too Large\n\nYour video is over 100 MB. For best results:\n• Use videos under 50 MB\n• Keep videos 30-60 seconds long\n• Consider compressing the video first\n\nLarge videos may fail or take a very long time to analyze.');
        setIsAnalyzing(false);
        return;
      }


      // Step 2: Extract lightweight visual frames (~200KB vs 100MB+ video payload)
      let frames: string[] = [];
      try {
        console.log('🎞️ Extracting visual frames for ultra-fast AI analysis...');
        const { extractFramesFromVideo } = await import('@/core/utils/frameExtractor');
        frames = await extractFramesFromVideo(file, { frameCount: 6, width: 512, height: 288, quality: 0.7 });
        console.log(`✅ Extracted ${frames.length} frames successfully.`);
      } catch (frameErr) {
        console.warn('Frame extraction failed, falling back to direct video stream:', frameErr);
      }

      let base64Video: string | null = null;
      if (frames.length === 0) {
        console.log('📦 Encoding raw video fallback...');
        base64Video = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.readAsDataURL(file);
          reader.onload = () => resolve((reader.result as string).split(',')[1]);
          reader.onerror = reject;
        });
      }

      // Step 3: Send video frames to AI API with optimized prompt
      const response = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: `You are a professional voiceover scriptwriter. Watch this video and write a natural, engaging voiceover script with timestamps.

FORMAT: (MM:SS - MM:SS) followed by narration text

STYLE:
• Natural, conversational tone
• Tell the story, don't describe
• Match video's energy and pacing
• Vivid, engaging language

AVOID:
• Meta-commentary ("In this video...")
• Scene descriptions ("We see...")
• Robotic narration

Write the complete timestamped voiceover script:`,
          frames: frames.length > 0 ? frames : undefined,
          videoData: base64Video || undefined,
          mimeType: file.type || 'video/mp4'
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        // Provide specific error messages
        if (response.status === 429) {
          throw new Error('API quota limit reached. Please try again later or check your API keys in .env.local');
        } else if (response.status === 413) {
          throw new Error('Video file too large for API. Try using a shorter video (30-60 seconds).');
        } else if (response.status >= 500) {
          throw new Error('API server error. Please try again in a few moments.');
        } else {
          throw new Error(errorData.error || errorData.details || 'API request failed');
        }
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      if (!reader) throw new Error('No response stream available');

      // Clear previous script and stream the response
      setScript("");
      console.log('📥 Streaming analysis results...');

      let streamedContent = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        streamedContent += chunk;
        appendScript(chunk);
      }

      console.log(`✅ Received ${streamedContent.length} characters`);

      // Get the final script after streaming completes
      const finalStreamedScript = useTimelineStore.getState().generatedScript;

      // Step 5: Clean up and deduplicate the script

      // First pass: Remove markdown formatting and unwanted intro text
      const cleanedScript = finalStreamedScript
        .replace(/[#\"*]/g, "")
        .replace(/\*\*/g, "")
        .replace(/###/g, "")
        // Remove common intro phrases from AI
        .replace(/Here'?s?\s+an?\s+engaging\s+narrator\s+voiceover\s+script\s+for\s+(the\s+)?video:?/gi, "")
        .replace(/Here'?s?\s+an?\s+voiceover\s+script:?/gi, "")
        .replace(/^Title:?\s*/gmi, "")
        .replace(/^Summary:?\s*/gmi, "")
        .trim();

      // IMPROVED DEDUPLICATION: Work with lines instead of sentences to preserve timestamp structure
      const lines = cleanedScript.split('\n').map(line => line.trim()).filter(line => line.length > 0);

      const seenContent = new Set<string>();
      const uniqueLines: string[] = [];

      for (const line of lines) {
        // Skip meta-commentary or intro text
        if (line.toLowerCase().includes('voiceover script') ||
          line.toLowerCase().includes('here\'s a') ||
          line.toLowerCase().includes('here is a') ||
          line.toLowerCase().includes('narrator:') ||
          line.toLowerCase().includes('watch this video') ||
          line.match(/^[\s\d\.\)\-\]]*Scene\s*\d+:?/i)) {
          console.log(`⏭️ Skipping meta line: "${line.substring(0, 60)}..."`);
          continue;
        }

        // Extract content without timestamp for duplicate checking
        let content = line;
        const timestampMatch = line.match(/^\((\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\)\s*/);

        if (timestampMatch) {
          // Remove timestamp from content for duplicate checking
          content = line.replace(/^\((\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\)\s*/, '').trim();
        }

        // Normalize for comparison (lowercase, normalize whitespace)
        const normalized = content.toLowerCase().replace(/\s+/g, ' ').trim();

        // Skip if too short (likely just noise)
        if (normalized.length < 5) continue;

        // Check for duplicates
        if (seenContent.has(normalized)) {
          console.log(`⏭️ Skipping duplicate: "${content.substring(0, 60)}..."`);
          continue;
        }

        seenContent.add(normalized);
        uniqueLines.push(line);
      }

      // Join lines with proper spacing (double newline for paragraph breaks)
      const finalScript = uniqueLines.join('\n\n').trim();

      // Remove any excessive whitespace
      const polishedScript = finalScript.replace(/\n\s*\n\s*\n+/g, '\n\n');

      setScript(polishedScript);

      // Step 6: Cache the result for future instant reuse
      console.log('💾 Caching analysis result...');
      await setCachedAnalysis(file, polishedScript);
      console.log('✅ Analysis complete and cached!');

    } catch (err: unknown) {
      console.error('❌ Video analysis failed:', err);

      // Provide helpful error messages
      const errorMessage = (err as { message?: string })?.message || 'Unknown error occurred';

      let userMessage = '❌ Video Analysis Failed\n\n';

      if (errorMessage.includes('quota') || errorMessage.includes('limit')) {
        userMessage += 'API quota limit reached.\n\nSuggestions:\n• Wait a few minutes and try again\n• Check if you have valid API keys in .env.local\n• Try again after 1:30 PM IST when quota resets';
      } else if (errorMessage.includes('too large') || errorMessage.includes('413')) {
        userMessage += 'Video is too large for processing.\n\nSuggestions:\n• Use a video under 50 MB\n• Keep videos 30-60 seconds long\n• Compress the video before uploading';
      } else if (errorMessage.includes('timeout') || errorMessage.includes('network')) {
        userMessage += 'Network or timeout error.\n\nSuggestions:\n• Check your internet connection\n• Try a shorter video\n• Try again in a few moments';
      } else if (errorMessage.includes('Compression failed')) {
        userMessage += errorMessage;
      } else {
        userMessage += `Error: ${errorMessage}\n\nSuggestions:\n• Try uploading a different video\n• Check console for details\n• Ensure video is a valid MP4 file`;
      }

      alert(userMessage);
    } finally {
      setIsAnalyzing(false);
      setIsProcessing(false);
    }
  };

  const uploadToDrive = async (file: File): Promise<string | null> => {
    setIsUploading(true);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const progressInterval = setInterval(() => {
        setUploadProgress(prev => Math.min(prev + 10, 90));
      }, 500);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData
      });

      clearInterval(progressInterval);
      setUploadProgress(100);

      if (!res.ok) {
        throw new Error('Upload failed');
      }

      const data = await res.json();

      setTimeout(() => {
        setIsUploading(false);
        setUploadProgress(0);
      }, 1000);

      return data.url;
    } catch (error) {
      console.error('Drive upload failed:', error);
      setIsUploading(false);
      setUploadProgress(0);
      return null;
    }
  };

  const handleRegenerateScript = async () => {
    if (!originalVideoUrl) return;
    if (generatedScript && !confirm("Regenerating will overwrite your current script. Continue?")) {
      return;
    }
    try {
      setIsAnalyzing(true);
      const response = await fetch(originalVideoUrl);
      if (!response.ok) throw new Error('Failed to fetch video for regeneration');
      const blob = await response.blob();
      const file = new File([blob], "regenerated_video.mp4", { type: blob.type || 'video/mp4' });
      await analyzeVideo(file);
    } catch (error) {
      console.error("Regeneration failed:", error);
      alert("Failed to regenerate script. Please ensure the video is accessible.");
      setIsAnalyzing(false);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const currentClips = useTimelineStore.getState().clips;
    const isAddingBroll = currentClips.length > 0 || files.length > 1;

    if (isAddingBroll) {
      setIsUploading(true);
      try {
        for (const f of files) {
          const localBlobUrl = URL.createObjectURL(f);
          let dur = 5;
          try {
            dur = await extractVideoDuration(localBlobUrl);
          } catch {
            // fallback
          }
          URL.revokeObjectURL(localBlobUrl);
          const { localUrl: uploadedUrl } = await uploadMediaFile(f, { localOnly: true });
          addDirectMediaItem({
            id: Math.random().toString(36).slice(2, 9),
            url: uploadedUrl,
            type: 'video',
            name: f.name,
            duration: dur,
          });
        }
      } finally {
        setIsUploading(false);
        e.target.value = '';
      }
      return;
    }

    const file = files[0];
    const localUrl = URL.createObjectURL(file);
    addMediaToLibrary(file, localUrl);
    setOriginalVideo(localUrl);

    try {
      const duration = await extractVideoDuration(localUrl);
      setDuration(duration);
    } catch {
      setDuration(60);
    }

    setActiveTool('script');

    const [driveUrl] = await Promise.all([
      uploadToDrive(file),
      analyzeVideo(file),
    ]);

    if (driveUrl) {
      setOriginalVideo(driveUrl);
    }
    e.target.value = '';
  };

  const handleGenerateVoice = async () => {
    if (!generatedScript) return;
    setIsGeneratingVoice(true);

    try {
      const lines = generatedScript.split('\n');
      const cleanLines = lines
        .map(line => {
          let text = line;
          text = text.replace(/[\(\[]\d{1,2}:\d{2}(?:.*?)[\)\]]/g, "");
          text = text.replace(/^[\s\d\.\)\-\]]*(?:Scene\s*\d+:?)?(?:Narrator:?)?\s*/i, "");
          text = text.replace(/[\(\[]\d{1,2}:\d{2}.*$/, "");
          return text.trim();
        })
        .filter(line => line.length > 0 && !line.match(/^\d+$/));

      const textToRead = cleanLines.join(' ');
      if (textToRead.length < 2) throw new Error("Script is empty after cleaning.");

      const response = await fetch('/api/ai/voice', {
        method: 'POST',
        body: JSON.stringify({
          text: textToRead,
          voiceId: voiceSettings.voiceId,
          speed: voiceSettings.speed,
          pitch: voiceSettings.pitch,
          stability: voiceSettings.stability,
          similarityBoost: voiceSettings.similarityBoost
        }),
      });

      if (!response.ok) throw new Error('Voice generation failed');

      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);

      console.log('✅ Voice generated, blob URL:', blobUrl);
      setPreviewVoiceUrl(blobUrl);
    } catch (e) {
      alert("Voice generation failed. Please check your API keys.");
      console.error(e);
    } finally {
      setIsGeneratingVoice(false);
    }
  };

  const handleApplyVoice = () => {
    // Just clear preview - duration extraction now in ToolPanel
    setPreviewVoiceUrl(null);
    saveProject();
  };

  const handleAutoCaption = async (opts?: CaptionGenOptions) => {
    const { clips, audioUrl, originalVideoUrl, reelTemplate, duration: totalDur } = useTimelineStore.getState();
    const hasSequence = Array.isArray(clips) && clips.length > 0;
    const provider = opts?.provider || 'hybrid';
    const language = opts?.language || 'auto';
    const romanize = opts?.romanize ?? true;

    if (!hasSequence && !audioUrl && !originalVideoUrl) {
      alert("Please add video clips or audio to your timeline before transcribing.");
      return;
    }

    setIsTranscribing(true);

    try {
      // If a unified voiceover audioUrl exists OR this is an Editorial Reel / single video, transcribe the master track directly
      if (audioUrl || !hasSequence || reelTemplate?.enabled) {
        const mediaToTranscribe = audioUrl || clips?.[0]?.url || originalVideoUrl;
        if (!mediaToTranscribe) return;

        const isServerOrHttpUrl =
          mediaToTranscribe.startsWith('/api/') ||
          mediaToTranscribe.startsWith('/downloads/') ||
          mediaToTranscribe.startsWith('http');

        const payload: Record<string, unknown> = {
          provider,
          language,
          romanize,
          duration: totalDur,
          instruction: reelTemplate?.enabled
            ? `Day: ${reelTemplate.dayLabel}. Title: ${reelTemplate.hookTitle}. Masjid/Location: ${reelTemplate.locationLabel}. ${reelTemplate.instructionPrompt || ''}`.trim()
            : '',
        };

        if (isServerOrHttpUrl) {
          payload.mediaUrl = mediaToTranscribe;
        } else {
          const responseMedia = await fetch(mediaToTranscribe);
          const blob = await responseMedia.blob();
          const base64Data = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.readAsDataURL(blob);
            reader.onload = () => resolve((reader.result as string).split(',')[1]);
          });
          payload.mediaData = base64Data;
          payload.mimeType = audioUrl ? 'audio/mpeg' : blob.type || 'video/mp4';
        }

        const response = await fetch('/api/ai/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const errJson = await response.json().catch(() => ({}));
          throw new Error(errJson.error || `Transcription API failed: ${response.status}`);
        }

        const data = await response.json();
        if (!data.captions || !Array.isArray(data.captions)) {
          throw new Error(data.error || 'No captions returned from API');
        }

        const cleanCaptions = (data.captions as Array<{ start: string | number; end: string | number; text?: string; words?: Array<{ word: string; start: number; end: number }> }>)
          .map((c) => ({
            start: parseFloat(String(c.start)),
            end: parseFloat(String(c.end)),
            text: (c.text || '').trim(),
            words: Array.isArray(c.words) ? c.words : undefined,
          }))
          .filter((c) => c.text.length > 0 && !/^\d+$/.test(c.text));

        setCaptions(cleanCaptions);
        saveProject();
        return;
      }

      if (hasSequence) {
        console.log(`🎙️ [AutoCaption] Generating full-timeline captions for ${clips.length} sequence clips...`);
        let accumulatedOffset = 0;
        const allTimelineCaptions: Array<{
          start: number;
          end: number;
          text: string;
        }> = [];

        for (let i = 0; i < clips.length; i++) {
          const clip = clips[i];
          const clipDuration = Math.max(0.5, (clip.end || 0) - (clip.start || 0));
          let transcribedForClip = false;

          // Priority 1: Check if clip has narration audio or media url to transcribe
          const audioToTranscribe = clip.narrationAudioUrl || clip.url;
          if (audioToTranscribe) {
            try {
              const resMedia = await fetch(audioToTranscribe);
              if (resMedia.ok) {
                const blob = await resMedia.blob();
                if (blob.size < 50 * 1024 * 1024) {
                  const base64Data = await new Promise<string>((resolve) => {
                    const reader = new FileReader();
                    reader.readAsDataURL(blob);
                    reader.onload = () => resolve((reader.result as string).split(',')[1]);
                  });

                  const res = await fetch('/api/ai/transcribe', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      mediaData: base64Data,
                      mimeType: clip.narrationAudioUrl ? 'audio/mpeg' : (blob.type || 'video/mp4'),
                    }),
                  });

                  if (res.ok) {
                    const data = await res.json();
                    if (Array.isArray(data.captions) && data.captions.length > 0) {
                      const validCaptions = (data.captions as Array<{ start: string | number; end: string | number; text?: string }>)
                        .map((c) => ({
                          start: parseFloat(String(c.start)) + accumulatedOffset,
                          end: Math.min(accumulatedOffset + clipDuration, parseFloat(String(c.end)) + accumulatedOffset),
                          text: (c.text || '').trim(),
                        }))
                        .filter((c) => c.text.length > 0 && !/^\d+$/.test(c.text));

                      if (validCaptions.length > 0) {
                        allTimelineCaptions.push(...validCaptions);
                        transcribedForClip = true;
                      }
                    }
                  }
                }
              }
            } catch (clipErr) {
              console.warn(`[AutoCaption] Clip ${i + 1} audio transcription attempt failed:`, clipErr);
            }
          }

          // Priority 2: If audio transcription was silent or unavailable, generate timed phrases from narrationScript or overlayText
          if (!transcribedForClip && (clip.narrationScript || clip.overlayText)) {
            const rawText = clip.narrationScript || clip.overlayText || '';
            const words = rawText.split(/\s+/).filter(Boolean);
            if (words.length > 0) {
              const chunkSize = 3;
              const phrases: string[] = [];
              for (let w = 0; w < words.length; w += chunkSize) {
                phrases.push(words.slice(w, w + chunkSize).join(' '));
              }
              const timePerPhrase = clipDuration / phrases.length;
              phrases.forEach((phrase, pIdx) => {
                allTimelineCaptions.push({
                  start: Math.round((accumulatedOffset + pIdx * timePerPhrase) * 100) / 100,
                  end: Math.round((accumulatedOffset + (pIdx + 1) * timePerPhrase) * 100) / 100,
                  text: phrase,
                });
              });
            }
          }

          accumulatedOffset += clipDuration;
        }

        if (allTimelineCaptions.length > 0) {
          setCaptions(allTimelineCaptions);
          console.log(`✅ [AutoCaption] Placed ${allTimelineCaptions.length} captions across full timeline!`);
        } else {
          alert('Could not detect speech or scripts in clips.');
        }

      } else {
        // Fallback for single clip master media
        const mediaToTranscribe = audioUrl || originalVideoUrl;
        const mimeType = audioUrl ? 'audio/mpeg' : 'video/mp4';
        if (!mediaToTranscribe) return;

        const responseMedia = await fetch(mediaToTranscribe);
        const blob = await responseMedia.blob();

        const base64Data = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.readAsDataURL(blob);
          reader.onload = () => resolve((reader.result as string).split(',')[1]);
        });

        const response = await fetch('/api/ai/transcribe', {
          method: 'POST',
          body: JSON.stringify({
            mediaData: base64Data,
            mimeType: mimeType
          }),
        });

        if (!response.ok) {
          throw new Error(`Transcription API failed: ${response.status} ${response.statusText}`);
        }

        const data = await response.json();
        if (!data.captions || !Array.isArray(data.captions)) {
          throw new Error(data.error || 'No captions returned from API');
        }

        const cleanCaptions = (data.captions as Array<{ start: string | number; end: string | number; text: string; words?: Array<{ word: string; start: number; end: number }> }>)
          .map((c) => ({
            ...c,
            start: parseFloat(String(c.start)),
            end: parseFloat(String(c.end))
          }))
          .filter((c) => {
            const text = c.text.trim();
            if (/^\d+$/.test(text)) return false;
            if (/^\d{1,2}:\d{2}$/.test(text)) return false;
            return text.length > 0;
          });

        setCaptions(cleanCaptions);
      }
    } catch (e: unknown) {
      const err = e as { message?: string };
      console.error('Transcription error:', e);
      alert(`Transcription failed: ${err?.message || 'Please try again.'}`);
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleRunReelDirector = async () => {
    const st = useTimelineStore.getState();
    const videoSrc = st.clips?.[0]?.url || st.originalVideoUrl;
    if (!videoSrc) {
      alert('Please upload a video first so AI can view it.');
      return;
    }
    setIsDirectingReel(true);
    try {
      const { extractFramesFromVideo } = await import('@/core/utils/frameExtractor');
      let frames: string[] = [];
      try {
        const res = await fetch(videoSrc);
        if (res.ok) {
          const blob = await res.blob();
          const file = new File([blob], 'reel_video.mp4', { type: blob.type || 'video/mp4' });
          frames = await extractFramesFromVideo(file, {
            frameCount: 10,
            width: 480,
            height: 270,
            quality: 0.65,
          });
        }
      } catch (frameErr) {
        console.warn('Could not extract frames for AI Director:', frameErr);
      }

      const transcript = st.captions.map((c) => c.text).join(' ') || st.generatedScript;
      const dirRes = await fetch('/api/ai/reel-director', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          frames,
          duration: st.duration,
          transcript,
          dayLabel: st.reelTemplate.dayLabel,
          hookTitle: st.reelTemplate.hookTitle,
          locationLabel: st.reelTemplate.locationLabel,
          instructionPrompt: st.reelTemplate.instructionPrompt || '',
        }),
      });
      if (!dirRes.ok) throw new Error('AI Reel Director request failed');
      const data = await dirRes.json();

      st.updateReelTemplate({
        enabled: true,
        dayLabel: data.dayLabel || st.reelTemplate.dayLabel,
        hookTitle: data.hookTitle || st.reelTemplate.hookTitle,
        locationLabel: data.locationLabel || st.reelTemplate.locationLabel,
        badgeSwitchTime: data.badgeSwitchTime || st.reelTemplate.badgeSwitchTime,
        outroTopLines: data.outroTopLines || st.reelTemplate.outroTopLines,
        outroPunchLines: data.outroPunchLines || st.reelTemplate.outroPunchLines,
        outroFooter: data.outroFooter || st.reelTemplate.outroFooter,
        visualSummary: data.visualSummary || st.reelTemplate.visualSummary,
      });

      if (!st.generatedScript && data.suggestedVoiceoverScript) {
        st.setScript(data.suggestedVoiceoverScript);
      }
      saveProject();
    } catch (err: unknown) {
      const errObj = err as { message?: string };
      console.error('AI Reel Director error:', err);
      alert(errObj?.message || 'AI Director failed. Please try again.');
    } finally {
      setIsDirectingReel(false);
    }
  };

  const handleFinalExport = async () => {
    if (!originalVideoUrl || !audioUrl) {
      alert('Please add both video and audio before exporting');
      return;
    }
    setIsProcessing(true);
    try {
      const finalUrl = await mergeAudioWithVideo(
        originalVideoUrl,
        audioUrl,
        (pct) => setProgress(pct)
      );

      const a = document.createElement('a');
      a.href = finalUrl;
      a.download = `aura-export-${projectId}.mp4`;
      a.click();
    } catch (e) {
      alert("Export failed. Please try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="flex flex-col md:flex-row h-[100dvh] bg-[#0B0C10] text-white overflow-hidden font-sans selection:bg-amber-500/30">

      {/* DESKTOP ZONE A: SIDEBAR */}
      <Sidebar activeTool={activeTool} setActiveTool={setActiveTool} />

      {/* DESKTOP ZONE B: TOOL PANEL */}
      <div className="hidden md:flex h-screen shrink-0">
        <ToolPanel
          activeTool={activeTool}
          isAnalyzing={isAnalyzing}
          isGeneratingVoice={isGeneratingVoice}
          isTranscribing={isTranscribing}
          isDirectingReel={isDirectingReel}
          previewVoiceUrl={previewVoiceUrl}
          handleGenerateVoice={handleGenerateVoice}
          handleApplyVoice={handleApplyVoice}
          handleAutoCaption={handleAutoCaption}
          handleRunReelDirector={handleRunReelDirector}
          handleRegenerateScript={handleRegenerateScript}
          fileInputRef={fileInputRef}
          handleFileSelect={handleFileSelect}
          onOpenCuratorModal={() => setShowCuratorModal(true)}
        />
      </div>

      {/* MAIN STAGE */}
      <div className="flex-1 flex flex-col relative min-w-0 min-h-0">

        {/* Header Area */}
        <div className="h-12 md:h-14 border-b border-white/[0.07] flex items-center justify-between gap-1.5 sm:gap-2 px-2.5 md:px-6 bg-[#0D0E13] shrink-0">
          <div className="flex items-center gap-1.5 md:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open editor side menu"
              className="md:hidden w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 flex items-center justify-center text-amber-300 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              onClick={handleBack}
              aria-label="Back to dashboard"
              className="flex items-center gap-1.5 px-2 md:px-3 py-1.5 text-xs md:text-sm text-gray-400 hover:text-white hover:bg-white/5 rounded-lg transition shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Back</span>
            </button>
            <div className="h-5 w-px bg-white/10 hidden sm:block" />
            <input
              type="text"
              value={projectName}
              onChange={(e) => updateProjectName(e.target.value)}
              className="bg-transparent text-xs md:text-sm font-semibold text-white focus:outline-none focus:bg-white/5 px-2 py-1 rounded min-w-0 flex-1 max-w-[220px] truncate"
            />

            <button
              type="button"
              onClick={() => {
                setAutoSaveStatus('saving');
                saveProject();
                setTimeout(() => setAutoSaveStatus('saved'), 400);
              }}
              title="Click to save project"
              className="flex items-center gap-1.5 text-[11px] shrink-0 px-2 py-1 rounded-lg hover:bg-white/5 transition"
            >
              {autoSaveStatus === 'saving' && (
                <>
                  <Loader2 className="w-3 h-3 animate-spin text-blue-400" />
                  <span className="hidden sm:inline text-blue-400">Saving</span>
                </>
              )}
              {autoSaveStatus === 'saved' && (
                <>
                  <Save className="w-3 h-3 text-emerald-400" />
                  <span className="hidden sm:inline text-emerald-400">Saved</span>
                </>
              )}
              {autoSaveStatus === 'unsaved' && (
                <>
                  <Clock className="w-3 h-3 text-amber-400" />
                  <span className="hidden sm:inline text-amber-400">Unsaved</span>
                </>
              )}
            </button>

            {isUploading && (
              <div className="hidden sm:flex items-center gap-1.5 bg-blue-500/10 border border-blue-500/30 rounded-full px-2.5 py-0.5">
                <Loader2 className="w-3 h-3 text-blue-400 animate-spin" />
                <span className="text-[11px] text-blue-300">{uploadProgress}%</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowExportModal(true)}
              disabled={!originalVideoUrl && clips.length === 0}
              className="bg-amber-400 hover:bg-amber-300 disabled:opacity-40 disabled:cursor-not-allowed text-black px-3 md:px-4 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>
        </div>

        {/* CANVAS PREVIEW */}
        <Canvas isProcessing={isProcessing} progress={progress} />

        {/* PLAYBACK CONTROLS */}
        <TimelineControls />

        {/* MOBILE VIEW SWITCHER */}
        <div className="md:hidden flex border-y border-white/[0.08] bg-[#0D0E13] shrink-0">
          <button
            onClick={() => setMobileView('tools')}
            className={`flex-1 py-2 text-xs font-bold transition ${
              mobileView === 'tools'
                ? 'text-amber-300 border-b-2 border-amber-400 bg-white/[0.03]'
                : 'text-gray-400'
            }`}
          >
            Editor
          </button>
          <button
            onClick={() => setMobileView('timeline')}
            className={`flex-1 py-2 text-xs font-bold transition ${
              mobileView === 'timeline'
                ? 'text-amber-300 border-b-2 border-amber-400 bg-white/[0.03]'
                : 'text-gray-400'
            }`}
          >
            Timeline
          </button>
        </div>

        {/* DESKTOP TIMELINE */}
        <div className="hidden md:block shrink-0">
          <Timeline />
        </div>

        {/* MOBILE ACTIVE PANE (TOOLS OR TIMELINE) */}
        <div className="md:hidden flex-1 min-h-0 flex flex-col overflow-hidden">
          {mobileView === 'tools' ? (
            <ToolPanel
              activeTool={activeTool}
              isAnalyzing={isAnalyzing}
              isGeneratingVoice={isGeneratingVoice}
              isTranscribing={isTranscribing}
              isDirectingReel={isDirectingReel}
              previewVoiceUrl={previewVoiceUrl}
              handleGenerateVoice={handleGenerateVoice}
              handleApplyVoice={handleApplyVoice}
              handleAutoCaption={handleAutoCaption}
              handleRunReelDirector={handleRunReelDirector}
              handleRegenerateScript={handleRegenerateScript}
              fileInputRef={fileInputRef}
              handleFileSelect={handleFileSelect}
              onOpenCuratorModal={() => setShowCuratorModal(true)}
            />
          ) : (
            <div className="flex-1 min-h-0 flex flex-col bg-[#0E1015] overflow-hidden [&>div]:!h-full">
              <Timeline />
            </div>
          )}
        </div>

        {/* MOBILE SLIDE-OUT SIDE MENU DRAWER */}
        <Sidebar
          activeTool={activeTool}
          setActiveTool={setActiveTool}
          drawerOpen={mobileDrawerOpen}
          onCloseDrawer={() => setMobileDrawerOpen(false)}
          mobileView={mobileView}
          onSelectMobileView={setMobileView}
          onSave={() => {
            setAutoSaveStatus('saving');
            saveProject();
            setTimeout(() => setAutoSaveStatus('saved'), 400);
          }}
          onExport={() => setShowExportModal(true)}
          onBack={handleBack}
          canExport={Boolean(originalVideoUrl || clips.length > 0)}
        />

        {/* MOBILE BOTTOM TOOL RAIL */}
        <div className="md:hidden shrink-0">
          <Sidebar
            activeTool={activeTool}
            setActiveTool={(t) => {
              setActiveTool(t);
              setMobileView('tools');
            }}
            mobileLayout
          />
        </div>

      </div>

      {/* Back Confirmation Modal */}
      {showBackConfirm && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-[#1a1a1a] border border-[#2a2a2a] rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl">
            <div className="flex items-start gap-4 mb-6">
              <div className="w-10 h-10 bg-yellow-500/10 rounded-full flex items-center justify-center flex-shrink-0">
                <AlertCircle className="w-5 h-5 text-yellow-400" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white mb-2">Unsaved Changes</h3>
                <p className="text-sm text-gray-400">You have unsaved changes. Do you want to save before leaving?</p>
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setShowBackConfirm(false)} className="flex-1 px-4 py-2 bg-[#252525] hover:bg-[#303030] text-white rounded-lg text-sm font-medium transition">Cancel</button>
              <button onClick={() => router.push('/')} className="flex-1 px-4 py-2 bg-red-600/10 hover:bg-red-600/20 text-red-400 rounded-lg text-sm font-medium transition">Don&apos;t Save</button>
              <button onClick={() => { saveProject(); router.push('/'); }} className="flex-1 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-sm font-medium transition">Save & Leave</button>
            </div>
          </div>
        </div>
      )}

      {/* Smart Align Modal */}
      {showSmartAlign && (
        <SmartAlignModal
          isOpen={showSmartAlign}
          onClose={() => {
            setShowSmartAlign(false);
            // Reset to captions tool when closing
            if (activeTool === 'smart-align') {
              setActiveTool('captions');
            }
          }}
          onApply={handleSmartAlign}
          isProcessing={isProcessing}
        />
      )}

      {/* AI Viral Curator Modal */}
      <CuratorModal
        isOpen={showCuratorModal}
        onClose={() => setShowCuratorModal(false)}
      />

      {/* Export Modal */}
      <ExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        projectId={projectId}
      />
    </div>
  );
}