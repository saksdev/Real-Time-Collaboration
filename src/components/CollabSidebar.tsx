'use client';

import { memo, useEffect, useRef } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import { MAX_CHAT_MESSAGE_LENGTH } from '@/lib/validation';

export interface ChatMessage {
  senderId?: number;
  sender: string;
  color: string;
  text: string;
  timestamp: number;
}

export interface ActivePeerInfo {
  clientId: number;
  name: string;
  color: string;
  isLocal: boolean;
}

interface CollabSidebarProps {
  theme: 'dark' | 'light';
  onClose: () => void;
  peerCount: number;
  chatMessages: ChatMessage[];
  newMessageText: string;
  onNewMessageChange: (text: string) => void;
  onSendMessage: (e: React.FormEvent) => void;
  localClientId: number;
  displayName: string;
}

export const CollabSidebar = memo(function CollabSidebar({
  theme,
  onClose,
  peerCount,
  chatMessages,
  newMessageText,
  onNewMessageChange,
  onSendMessage,
  localClientId,
  displayName,
}: CollabSidebarProps) {
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const formatTime = (timestamp: number) =>
    new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const renderMessageText = (text: string, isMe: boolean) => {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const parts = text.split(urlRegex);
    return parts.map((part, i) => {
      if (part.match(urlRegex)) {
        return (
          <a
            key={i}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className={`underline break-all ${
              isMe
                ? 'text-indigo-100 hover:text-white font-medium'
                : theme === 'light'
                  ? 'text-indigo-600 hover:text-indigo-800 font-medium'
                  : 'text-indigo-400 hover:text-indigo-300 font-medium'
            }`}
          >
            {part}
          </a>
        );
      }
      return part;
    });
  };

  const canSend = newMessageText.trim().length > 0;

  return (
    <>
      <div
        className="fixed inset-0 bg-black/50 z-30 md:hidden backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        aria-label="Room chat"
        className={`
          fixed bottom-0 left-0 right-0 z-40 md:static md:z-auto
          w-full md:w-80 lg:w-84
          h-[72vh] md:h-full
          rounded-t-2xl md:rounded-none
          border-t md:border-t-0 md:border-l
          flex flex-col
          shadow-2xl md:shadow-none
          transition-all duration-300
          ${theme === 'light' ? 'bg-white border-slate-200' : 'bg-[#0f111a] border-white/5'}
        `}
      >
        <div className="md:hidden flex justify-center pt-2 pb-1 shrink-0">
          <div className={`w-10 h-1 rounded-full ${theme === 'light' ? 'bg-slate-200' : 'bg-white/10'}`} />
        </div>

        <div
          className={`px-3.5 py-2.5 border-b flex items-center justify-between shrink-0 ${
            theme === 'light' ? 'bg-slate-50/80 border-slate-200' : 'bg-black/20 border-white/5'
          }`}
        >
          <div className="flex items-center gap-2">
            <MessageSquare size={14} className="text-indigo-400" />
            <span
              className={`text-xs font-bold uppercase tracking-wider ${
                theme === 'light' ? 'text-slate-700' : 'text-slate-200'
              }`}
            >
              Room Chat
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {peerCount} online
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chat"
              className={`p-1 rounded-lg transition-colors ${
                theme === 'light'
                  ? 'text-slate-500 hover:bg-slate-200/70'
                  : 'text-slate-400 hover:bg-white/10 hover:text-white'
              }`}
              title="Close Chat"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-3.5 custom-scrollbar flex flex-col gap-2.5">
            {chatMessages.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center mb-3 ${
                    theme === 'light' ? 'bg-indigo-50 text-indigo-500' : 'bg-indigo-500/10 text-indigo-400'
                  }`}
                >
                  <MessageSquare size={20} />
                </div>
                <p className={`text-xs font-semibold mb-1 ${theme === 'light' ? 'text-slate-700' : 'text-slate-300'}`}>
                  No messages yet
                </p>
                <p className="text-[11px] text-slate-500">
                  Send a message or link to collaborate with everyone in this room.
                </p>
              </div>
            ) : (
              chatMessages.map((msg, i) => {
                const isMe =
                  msg.senderId !== undefined
                    ? msg.senderId === localClientId
                    : msg.sender === displayName;
                const prev = i > 0 ? chatMessages[i - 1] : null;
                const sameSenderAsPrev =
                  prev !== null &&
                  ((msg.senderId !== undefined && prev.senderId === msg.senderId) ||
                    (msg.senderId === undefined && prev.sender === msg.sender)) &&
                  msg.timestamp - prev.timestamp < 120000;

                return (
                  <div
                    key={`${msg.timestamp}-${i}`}
                    className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} ${
                      sameSenderAsPrev ? 'mt-0' : 'mt-1.5'
                    }`}
                  >
                    {!sameSenderAsPrev && (
                      <div className={`flex items-center gap-1.5 mb-1 ${isMe ? 'flex-row-reverse' : ''}`}>
                        {!isMe && (
                          <span
                            className="w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-black text-white shrink-0"
                            style={{ backgroundColor: msg.color || '#6366f1' }}
                          >
                            {(msg.sender || '?').charAt(0).toUpperCase()}
                          </span>
                        )}
                        <span
                          className="text-[10px] font-bold tracking-wide"
                          style={{ color: isMe ? (theme === 'light' ? '#4f46e5' : '#818cf8') : msg.color }}
                        >
                          {isMe ? 'You' : msg.sender}
                        </span>
                        <span className="text-[9px] text-slate-500 font-mono">
                          {formatTime(msg.timestamp)}
                        </span>
                      </div>
                    )}
                    <div
                      className={`px-3 py-2 rounded-2xl text-xs leading-relaxed max-w-[86%] break-words selection:bg-indigo-500/30 ${
                        isMe
                          ? 'bg-indigo-500 text-white rounded-tr-sm shadow-sm shadow-indigo-500/20'
                          : theme === 'light'
                            ? 'bg-slate-100 text-slate-800 rounded-tl-sm border border-slate-200/70'
                            : 'bg-white/[0.06] text-slate-100 rounded-tl-sm border border-white/5'
                      }`}
                    >
                      {renderMessageText(msg.text, isMe)}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={onSendMessage}
            className={`p-3 border-t flex flex-col gap-1.5 shrink-0 ${
              theme === 'light' ? 'border-slate-200 bg-slate-50/60' : 'border-white/5 bg-black/20'
            }`}
          >
            <div className="flex gap-2 items-center">
              <input
                ref={inputRef}
                type="text"
                value={newMessageText}
                maxLength={MAX_CHAT_MESSAGE_LENGTH}
                onChange={(e) => onNewMessageChange(e.target.value)}
                placeholder="Write a message..."
                aria-label="Chat message"
                className={`flex-1 text-xs px-3.5 py-2.5 rounded-xl border focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 transition-all ${
                  theme === 'light'
                    ? 'bg-white border-slate-200 text-slate-800 placeholder-slate-400'
                    : 'bg-black/40 border-white/10 text-slate-100 placeholder-slate-500'
                }`}
              />
              <button
                type="submit"
                disabled={!canSend}
                aria-label="Send message"
                className="p-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 disabled:opacity-40 disabled:hover:bg-indigo-500 text-white shadow-md shadow-indigo-500/20 active:scale-95 transition-all"
              >
                <Send size={14} />
              </button>
            </div>
            {newMessageText.length > MAX_CHAT_MESSAGE_LENGTH - 300 && (
              <span className="text-[10px] text-right text-slate-500 font-mono">
                {newMessageText.length}/{MAX_CHAT_MESSAGE_LENGTH}
              </span>
            )}
          </form>
        </div>
      </aside>
    </>
  );
});
