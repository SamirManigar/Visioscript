import React, { useEffect } from 'react';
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
} from 'lucide-react';

interface SidebarProps {
  activeTool: string;
  setActiveTool: (tool: string) => void;
  drawerOpen?: boolean;
  onCloseDrawer?: () => void;
  onSave?: () => void;
  onExport?: () => void;
  onBack?: () => void;
  canExport?: boolean;
  children?: React.ReactNode;
}

const STUDIO_TOOLS = [
  { id: 'upload', icon: Layers, label: 'Media' },
  { id: 'reel', icon: Sliders, label: 'Reel' },
  { id: 'captions', icon: Captions, label: 'Captions' },
  { id: 'script', icon: FileText, label: 'Script' },
  { id: 'voice', icon: Mic, label: 'Voice' },
  { id: 'smart-align', icon: Zap, label: 'Align' },
  { id: 'curator', icon: Sparkles, label: 'Curate' },
];

export const Sidebar = ({
  activeTool,
  setActiveTool,
  drawerOpen = false,
  onCloseDrawer,
  onSave,
  onExport,
  onBack,
  canExport = true,
  children,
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
        aria-label="Editor customization menu"
      >
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          onClick={onCloseDrawer}
        />
        <aside className="relative w-[94vw] max-w-[420px] h-full bg-[#0D0E13] border-r border-white/10 shadow-2xl flex flex-col z-10 overflow-hidden">
          {/* Drawer Top Bar */}
          <div className="px-3 py-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2 bg-[#0B0C10] shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-amber-400/15 border border-amber-400/35 flex items-center justify-center text-amber-400 shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white tracking-tight truncate">
                  Editor Settings
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onBack && (
                <button
                  type="button"
                  onClick={() => {
                    onCloseDrawer();
                    onBack();
                  }}
                  title="Back to Dashboard"
                  aria-label="Back to Dashboard"
                  className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/10 text-gray-300"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              )}
              {onSave && (
                <button
                  type="button"
                  onClick={onSave}
                  title="Save Project"
                  aria-label="Save Project"
                  className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/10 text-emerald-400"
                >
                  <Save className="w-3.5 h-3.5" />
                </button>
              )}
              {onExport && (
                <button
                  type="button"
                  onClick={() => {
                    onCloseDrawer();
                    onExport();
                  }}
                  disabled={!canExport}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-[11px] font-extrabold text-black flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  Export
                </button>
              )}
              <button
                type="button"
                onClick={onCloseDrawer}
                aria-label="Close editor menu"
                className="p-2 rounded-lg bg-white/[0.08] hover:bg-white/15 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Left Icon Side Menu + Customization Panel Body */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <nav
              aria-label="Editor tools"
              className="w-[56px] bg-[#0B0C10] border-r border-white/[0.07] flex flex-col items-center py-2.5 gap-1.5 overflow-y-auto no-scrollbar shrink-0"
            >
              {STUDIO_TOOLS.map((tool) => {
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      setActiveTool(tool.id);
                      if (tool.id === 'smart-align' || tool.id === 'curator') {
                        onCloseDrawer();
                      }
                    }}
                    className={`flex flex-col items-center justify-center w-12 h-12 rounded-xl transition-all relative shrink-0 ${
                      active
                        ? 'bg-amber-400/15 text-white border border-amber-400/35'
                        : 'text-gray-400 hover:bg-white/[0.05] hover:text-gray-200'
                    }`}
                  >
                    <tool.icon className={`w-4 h-4 mb-0.5 ${active ? 'text-amber-400' : ''}`} />
                    <span className="text-[9px] font-semibold leading-none">{tool.label}</span>
                    {active && (
                      <div className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-6 bg-amber-400 rounded-r-full" />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="flex-1 min-w-0 h-full overflow-hidden [&>div]:!w-full [&>div]:!h-full">
              {children}
            </div>
          </div>
        </aside>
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
