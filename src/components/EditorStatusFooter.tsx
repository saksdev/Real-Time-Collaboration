'use client';

import { memo, useEffect, useState } from 'react';
import type { editor } from 'monaco-editor';

interface EditorStatusFooterProps {
  editorInstance: editor.IStandaloneCodeEditor | null;
  theme: 'dark' | 'light';
  language: string;
  statusLabel: string;
  statusColorClass: string;
}

export const EditorStatusFooter = memo(function EditorStatusFooter({
  editorInstance,
  theme,
  language,
  statusLabel,
  statusColorClass,
}: EditorStatusFooterProps) {
  const [cursorPos, setCursorPos] = useState({ line: 1, column: 1 });
  const [stats, setStats] = useState({ lines: 1, chars: 0 });

  useEffect(() => {
    if (!editorInstance) return;

    const updateStats = () => {
      const model = editorInstance.getModel();
      if (model) {
        setStats({
          lines: model.getLineCount(),
          chars: model.getValueLength(),
        });
      }
    };

    const pos = editorInstance.getPosition();
    if (pos) {
      setCursorPos({ line: pos.lineNumber, column: pos.column });
    }
    updateStats();

    const contentDisposable = editorInstance.onDidChangeModelContent(updateStats);
    const cursorDisposable = editorInstance.onDidChangeCursorPosition(
      (e: editor.ICursorPositionChangedEvent) => {
        setCursorPos({
          line: e.position.lineNumber,
          column: e.position.column,
        });
      }
    );

    return () => {
      contentDisposable.dispose();
      cursorDisposable.dispose();
    };
  }, [editorInstance]);

  return (
    <footer
      className={`px-3 sm:px-6 py-1.5 sm:py-2 flex items-center justify-between text-[11px] font-mono border-t ${
        theme === 'light'
          ? 'bg-slate-100 border-slate-200 text-slate-500'
          : 'bg-[#08090d] border-white/5 text-slate-400'
      } select-none shrink-0`}
    >
      <div className="flex items-center gap-2 sm:gap-4">
        <div className="flex items-center gap-1">
          <span className="font-semibold text-slate-500">Pos:</span>
          <span>
            Ln {cursorPos.line}, Col {cursorPos.column}
          </span>
        </div>
        <div className="hidden sm:flex items-center gap-4">
          <div className="w-px h-3 bg-slate-400/20"></div>
          <div>{stats.lines} lines</div>
          <div className="w-px h-3 bg-slate-400/20"></div>
          <div>{stats.chars} chars</div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="hidden md:inline text-[10px] text-slate-500 uppercase tracking-wider">
          LF • 2 Spaces • {language}
        </span>
        <div className="flex items-center gap-1.5">
          <div className={`w-1.5 h-1.5 rounded-full ${statusColorClass}`}></div>
          <span className="uppercase text-[9px] font-bold tracking-widest">{statusLabel}</span>
        </div>
      </div>
    </footer>
  );
});
