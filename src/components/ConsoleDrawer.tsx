'use client';

import { memo } from 'react';
import { ChevronDown, Eraser, Play, Terminal } from 'lucide-react';

interface ConsoleDrawerProps {
  theme: 'dark' | 'light';
  language: string;
  isRunning: boolean;
  consoleTab: 'output' | 'preview';
  consoleOutput: string;
  htmlPreviewContent: string;
  onTabChange: (tab: 'output' | 'preview') => void;
  onRunCode: () => void;
  onClearOutput: () => void;
  onClose: () => void;
}

export const ConsoleDrawer = memo(function ConsoleDrawer({
  theme,
  language,
  isRunning,
  consoleTab,
  consoleOutput,
  htmlPreviewContent,
  onTabChange,
  onRunCode,
  onClearOutput,
  onClose,
}: ConsoleDrawerProps) {
  return (
    <div
      className={`h-56 w-full border-t flex flex-col transition-all z-20 shrink-0 ${
        theme === 'light'
          ? 'bg-slate-900 text-slate-100 border-slate-700'
          : 'bg-[#090a0f] text-slate-200 border-white/10'
      }`}
    >
      <div className="px-4 py-2 bg-black/40 flex items-center justify-between border-b border-white/5 shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-400">
            <Terminal size={14} className="text-indigo-400" />
            <span className="uppercase tracking-wider text-[10px]">Output Console</span>
          </div>
          <div className="flex bg-white/5 rounded-md p-0.5 border border-white/5">
            <button
              type="button"
              onClick={() => onTabChange('output')}
              className={`px-2.5 py-0.5 text-[10px] font-bold rounded ${
                consoleTab === 'output' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Console Log
            </button>
            {(language === 'html' || language === 'css') && (
              <button
                type="button"
                onClick={() => onTabChange('preview')}
                className={`px-2.5 py-0.5 text-[10px] font-bold rounded ${
                  consoleTab === 'preview' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Live HTML Preview
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRunCode}
            disabled={isRunning}
            aria-label="Re-run code"
            className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-all active:scale-95 shadow-sm"
            title="Re-run / Compile Code"
          >
            <Play size={10} className="fill-current" />
            <span>{isRunning ? 'Running...' : 'Run'}</span>
          </button>
          <button
            type="button"
            onClick={onClearOutput}
            aria-label="Clear console logs"
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-white/10 transition-colors"
            title="Clear Terminal Logs"
          >
            <Eraser size={14} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close output console"
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-white/10 transition-colors"
            title="Close Terminal"
          >
            <ChevronDown size={14} />
          </button>
        </div>
      </div>

      <div className="flex-1 p-3 overflow-y-auto font-mono text-xs leading-relaxed custom-scrollbar">
        {consoleTab === 'preview' ? (
          <iframe
            srcDoc={htmlPreviewContent}
            sandbox="allow-scripts"
            title="HTML Preview"
            className="w-full h-full bg-white rounded border border-slate-200"
          />
        ) : (
          <pre className="whitespace-pre-wrap font-mono text-slate-300 select-text">
            {consoleOutput || 'Console ready. Click "Run" in the header toolbar to execute code.'}
          </pre>
        )}
      </div>
    </div>
  );
});
