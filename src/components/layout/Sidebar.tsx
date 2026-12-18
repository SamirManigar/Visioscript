import {
  FileText,
  Mic,
  Captions,
  Bot,
  Layers,
  Zap,
  Sparkles,
  Sliders,
  X,
  Download,
  Save,
  ArrowLeft,
  SlidersHorizontal,
  Film,
} from 'lucide-react';
import { useEffect } from 'react';

interface SidebarProps {
  activeTool: string;
  setActiveTool: (tool: string) => void;
  mobileLayout?: boolean;
  drawerOpen?: boolean;
  onCloseDrawer?: () => void;
  mobileView?: 'tools' | 'timeline';
  onSelectMobileView?: (view: 'tools' | 'timeline') => void;
  onSave?: () => void;
  onExport?: () => void;
  onBack?: () => void;
  canExport?: boolean;
}

const STUDIO_TOOLS = [
  { id: 'upload', icon: Layers, label: 'Media', desc: 'Upload clips & drag to timeline' },
  { id: 'reel', icon: Sliders, label: 'Reel', desc: 'Hook badge, location & outro card' },
  { id: 'captions', icon: Captions, label: 'Captions', desc: 'Styles, presets & transcript' },
  { id: 'script', icon: FileText, label: 'Script', desc: 'Voiceover script & AI rewrites' },
  { id: 'voice', icon: Mic, label: 'Voice & BGM', desc: 'Trim VO/BGM, mix & TTS voice' },
  { id: 'smart-align', icon: Zap, label: 'Align', desc: 'Auto-sync clips to audio' },
  { id: 'curator', icon: Sparkles, label: 'Curate', desc: 'Find best viral moments' },
];

export const Sidebar = ({
  activeTool,
  setActiveTool,
  mobileLayout = false,
  drawerOpen = false,
  onCloseDrawer,
  mobileView,
  onSelectMobileView,
  onSave,
  onExport,
  onBack,
  canExport = true,
}: SidebarProps) => {
  useEffect(() => {
    if (!drawerOpen || !onCloseDrawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, onCloseDrawer]);

  if (onCloseDrawer) {
    if (!drawerOpen) return null;
    return (
      <div
        className="fixed inset-0 z-50 md:hidden flex"
        role="dialog"
        aria-modal="true"
        aria-label="Editor navigation menu"
      >
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          onClick={onCloseDrawer}
        />
        <aside className="relative w-[285px] max-w-[84vw] h-full bg-[#0D0E13] border-r border-white/10 shadow-2xl flex flex-col z-10 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center text-amber-400">
                <Bot className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-extrabold text-white tracking-tight">Editor Menu</p>
                <p className="text-[10px] text-gray-400">Tools, Audio &amp; Timeline</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label="Close editor menu"
              className="w-9 h-9 rounded-xl bg-white/[0.05] hover:bg-white/10 flex items-center justify-center text-gray-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {mobileView && onSelectMobileView && (
            <div className="p-3 border-b border-white/[0.07]">
              <p className="text-[10px] uppercase tracking-wider font-bold text-gray-500 mb-2 px-1">
                Workspace View
              </p>
              <div className="grid grid-cols-2 gap-1.5 bg-[#151821] p-1 rounded-xl border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    onSelectMobileView('tools');
                    onCloseDrawer();
                  }}
                  className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                    mobileView === 'tools'
                      ? 'bg-amber-400 text-black'
                      : 'text-gray-300 hover:text-white'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Editor
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectMobileView('timeline');
                    onCloseDrawer();
                  }}
                  className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                    mobileView === 'timeline'
                      ? 'bg-amber-400 text-black'
                      : 'text-gray-300 hover:text-white'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  Timeline
                </button>
              </div>
            </div>
          )}

          <nav className="flex-1 overflow-y-auto modern-scrollbar p-2.5 space-y-1">
            <p className="text-[10px] uppercase tracking-wider font-bold text-gray-500 px-2 py-1">
              Studio Tools
            </p>
            {STUDIO_TOOLS.map((tool) => {
              const active = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    setActiveTool(tool.id);
                    onSelectMobileView?.('tools');
                    onCloseDrawer();
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition relative ${
                    active
                      ? 'bg-amber-400/15 border border-amber-400/35 text-white'
                      : 'border border-transparent text-gray-300 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      active ? 'bg-amber-400 text-black' : 'bg-white/[0.05] text-gray-400'
                    }`}
                  >
                    <tool.icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate">{tool.label}</div>
                    <div className="text-[10px] text-gray-400 truncate">{tool.desc}</div>
                  </div>
                </button>
              );
            })}
          </nav>

          <div className="p-3 border-t border-white/[0.08] space-y-2 bg-[#0A0B0F]">
            <div className="grid grid-cols-2 gap-2">
              {onSave && (
                <button
                  type="button"
                  onClick={() => {
                    onSave();
                    onCloseDrawer();
                  }}
                  className="py-2.5 px-3 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-semibold text-gray-200 flex items-center justify-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5 text-emerald-400" />
                  Save
                </button>
              )}
              {onExport && (
                <button
                  type="button"
                  onClick={() => {
                    onExport();
                    onCloseDrawer();
                  }}
                  disabled={!canExport}
                  className="py-2.5 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-xs font-extrabold text-black flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export
                </button>
              )}
            </div>
            {onBack && (
              <button
                type="button"
                onClick={() => {
                  onCloseDrawer();
                  onBack();
                }}
                className="w-full py-2 px-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-gray-400 hover:text-white flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Dashboard
              </button>
            )}
          </div>
        </aside>
      </div>
    );
  }

  if (mobileLayout) {
    return (
      <div className="w-full bg-[#0D0E13] border-t border-white/10 flex items-center gap-1 px-2 py-1.5 overflow-x-auto no-scrollbar shrink-0">
        {STUDIO_TOOLS.map((tool) => {
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              onClick={() => setActiveTool(tool.id)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold shrink-0 transition ${
                active
                  ? 'bg-amber-400/15 text-amber-300 border border-amber-400/35'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <tool.icon className="w-3.5 h-3.5" />
              <span>{tool.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="hidden md:flex w-[64px] bg-[#0D0E13] border-r border-white/[0.07] flex-col items-center py-5 gap-2.5 z-30 h-screen shrink-0">
      <div className="mb-3 text-amber-400">
        <Bot className="w-7 h-7" />
      </div>

      {STUDIO_TOOLS.map((tool) => {
        const active = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            onClick={() => setActiveTool(tool.id)}
            className={`flex flex-col items-center justify-center w-12 h-12 rounded-xl transition-all relative ${
              active
                ? 'bg-white/[0.08] text-white'
                : 'text-gray-500 hover:bg-white/[0.04] hover:text-gray-300'
            }`}
          >
            <tool.icon className={`w-4 h-4 mb-0.5 ${active ? 'text-amber-400' : ''}`} />
            <span className="text-[9px] font-medium">{tool.label}</span>
            {active && (
              <div className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-6 bg-amber-400 rounded-r-full" />
            )}
          </button>
        );
      })}
    </div>
  );
};
