'use client';

import { useEffect, useRef } from 'react';
import { MessageSquare, Send, Users, X } from 'lucide-react';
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
  sidebarTab: 'chat' | 'people';
  onTabChange: (tab: 'chat' | 'people') => void;
  onClose: () => void;
  peerCount: number;
  activePeers: ActivePeerInfo[];
  chatMessages: ChatMessage[];
  newMessageText: string;
  onNewMessageChange: (text: string) => void;
  onSendMessage: (e: React.FormEvent) => void;
  localClientId: number;
  displayName: string;
}

export function CollabSidebar({
  theme,
  sidebarTab,
  onTabChange,
  onClose,
  peerCount,
  activePeers,
  chatMessages,
  newMessageText,
  onNewMessageChange,
  onSendMessage,
  localClientId,
  displayName,
}: CollabSidebarProps) {
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, sidebarTab]);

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
                ? 'text-indigo-200 hover:text-white font-medium'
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

  return (
    <>
      <div
        className="fixed inset-0 bg-black/50 z-30 md:hidden backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        aria-label="Workspace chat and participants"
        className={`
          fixed bottom-0 left-0 right-0 z-40 md:static md:z-auto
          w-full md:w-80
          h-[70vh] md:h-full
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
          className={`px-2 py-1.5 border-b flex items-center gap-1 shrink-0 bg-black/[0.05] ${
            theme === 'light' ? 'border-slate-200' : 'border-white/5'
          }`}
        >
          <button
            type="button"
            onClick={() => onTabChange('chat')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 text-[10px] font-bold uppercase tracking-widest rounded-md transition-all ${
              sidebarTab === 'chat'
                ? 'bg-indigo-500 text-white shadow-md'
                : theme === 'light'
                  ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'
                  : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
            }`}
          >
            <MessageSquare size={13} />
            Chat Room
          </button>
          <button
            type="button"
            onClick={() => onTabChange('people')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 text-[10px] font-bold uppercase tracking-widest rounded-md transition-all ${
              sidebarTab === 'people'
                ? 'bg-indigo-500 text-white shadow-md'
                : theme === 'light'
                  ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'
                  : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
            }`}
          >
            <Users size={13} />
            People ({peerCount})
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className={`md:hidden p-1.5 rounded-md ${
              theme === 'light' ? 'text-slate-500 hover:bg-slate-100' : 'text-slate-400 hover:bg-white/5'
            }`}
          >
            <X size={14} />
          </button>
        </div>

        {sidebarTab === 'chat' ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar flex flex-col gap-3">
              {chatMessages.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-4">
                  <MessageSquare size={24} className="text-slate-600 mb-2 opacity-50" />
                  <p className="text-[11px] text-slate-500 font-medium">
                    No messages yet. Send a note to connect!
                  </p>
                </div>
              ) : (
                chatMessages.map((msg, i) => {
                  const isMe =
                    msg.senderId !== undefined
                      ? msg.senderId === localClientId
                      : msg.sender === displayName;
                  return (
                    <div key={`${msg.timestamp}-${i}`} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                      <div className="flex items-center gap-1.5 mb-1">
                        <span
                          className="text-[9px] font-bold tracking-wide uppercase px-1 rounded"
                          style={{ color: msg.color, backgroundColor: `${msg.color}15` }}
                        >
                          {msg.sender}
                        </span>
                        <span className="text-[8px] text-slate-500 font-mono">
                          {formatTime(msg.timestamp)}
                        </span>
                      </div>
                      <div
                        className={`px-3 py-1.5 rounded-2xl text-xs max-w-[85%] break-words selection:bg-indigo-500/30 ${
                          isMe
                            ? 'bg-indigo-500 text-white rounded-tr-none'
                            : theme === 'light'
                              ? 'bg-slate-100 text-slate-800 rounded-tl-none border border-slate-200/50'
                              : 'bg-white/5 text-slate-200 rounded-tl-none'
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
              className={`p-3 border-t flex gap-1.5 shrink-0 ${
                theme === 'light' ? 'border-slate-200' : 'border-white/5'
              }`}
            >
              <input
                type="text"
                value={newMessageText}
                maxLength={MAX_CHAT_MESSAGE_LENGTH}
                onChange={(e) => onNewMessageChange(e.target.value)}
                placeholder="Type a message..."
                aria-label="Chat message"
                className={`flex-1 text-xs px-3 py-2 rounded-lg border focus:outline-none focus:border-indigo-500 transition-all ${
                  theme === 'light'
                    ? 'bg-slate-50 border-slate-200 text-slate-800'
                    : 'bg-black/30 border-white/5 text-slate-200'
                }`}
              />
              <button
                type="submit"
                aria-label="Send message"
                className="p-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white shadow-md active:scale-95 transition-all"
              >
                <Send size={13} />
              </button>
            </form>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 custom-scrollbar flex flex-col gap-2">
            {activePeers.length === 0 ? (
              <div className="text-center py-4 text-slate-500 text-xs font-medium">
                Waiting for connections...
              </div>
            ) : (
              activePeers.map((peer) => (
                <div
                  key={peer.clientId}
                  className={`flex items-center justify-between gap-3 py-2 px-2.5 rounded-lg transition-colors ${
                    theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-white/[0.02]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black text-white shadow-inner select-none shrink-0"
                      style={{ backgroundColor: peer.color }}
                    >
                      {peer.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span
                        className={`text-xs font-bold truncate ${
                          theme === 'light' ? 'text-slate-700' : 'text-slate-200'
                        }`}
                      >
                        {peer.name}
                        {peer.isLocal && (
                          <span className="ml-1.5 text-[8px] font-bold bg-indigo-500/10 text-indigo-400 px-1.5 py-0.5 rounded uppercase">
                            You
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: peer.color }}></span>
                </div>
              ))
            )}
          </div>
        )}
      </aside>
    </>
  );
}
