'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { User, ChevronRight, ArrowLeft } from 'lucide-react';
import dynamic from 'next/dynamic';
import { copyTextSafe } from '@/lib/clipboard';
import {
  MAX_DISPLAY_NAME_LENGTH,
  PEER_PALETTE,
  normalizeRoomId,
  sanitizeDisplayName,
  sanitizeHexColor,
} from '@/lib/validation';

const Editor = dynamic(() => import('@/components/Editor'), {
  ssr: false,
  loading: () => (
    <div className="flex flex-col items-center justify-center h-screen bg-[#0d0d12] text-slate-400">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 border-4 border-indigo-500/20 border-t-indigo-500 rounded-full animate-spin"></div>
        <p className="animate-pulse font-medium text-xs uppercase tracking-widest text-slate-400">
          Initializing Workspace...
        </p>
      </div>
    </div>
  ),
});

function getOrAssignPeerColor(): string {
  const existing = localStorage.getItem('docsync_color');
  const validated = sanitizeHexColor(existing || undefined, '');
  if (validated) return validated;
  const assigned = PEER_PALETTE[Math.floor(Math.random() * PEER_PALETTE.length)];
  localStorage.setItem('docsync_color', assigned);
  return assigned;
}

function NameEntryModal({ onJoin, roomId }: { onJoin: (name: string) => void; roomId: string }) {
  const [name, setName] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeDisplayName(name);
    if (cleaned) {
      onJoin(cleaned);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="identify-heading"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
    >
      <div className="absolute inset-0 bg-[#0d0d12]/80 backdrop-blur-xl animate-in fade-in duration-700" />

      <div className="glass-card w-full max-w-md rounded-3xl p-1 relative z-10 animate-in zoom-in-95 slide-in-from-bottom-8 duration-700 shadow-[0_0_50px_rgba(99,102,241,0.2)]">
        <div className="bg-slate-900/40 backdrop-blur-3xl rounded-[22px] p-8 sm:p-10">
          <div className="flex flex-col items-center mb-8 text-center">
            <div className="w-12 h-12 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-4">
              <User size={24} />
            </div>
            <h2 id="identify-heading" className="text-2xl font-black text-white tracking-tight mb-2">
              Identify Yourself
            </h2>
            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-400 py-1 px-3 bg-indigo-500/10 rounded-full border border-indigo-500/10">
              Joining Room: {roomId}
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="space-y-2">
              <label
                htmlFor="alias-input"
                className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 ml-1"
              >
                Your Alias
              </label>
              <input
                id="alias-input"
                autoFocus
                type="text"
                maxLength={MAX_DISPLAY_NAME_LENGTH}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="How should others see you?"
                required
                className="w-full bg-black/20 border border-white/5 rounded-xl px-5 py-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all font-medium"
              />
            </div>

            <button
              type="submit"
              className="w-full bg-indigo-500 hover:bg-indigo-600 text-white font-black py-4 px-6 rounded-xl shadow-lg shadow-indigo-500/20 flex items-center justify-center gap-3 transition-all transform hover:-translate-y-1 active:scale-95"
            >
              <span className="uppercase tracking-[0.15em] text-sm">Join Collaboration</span>
              <ChevronRight size={18} />
            </button>
          </form>

          <div className="mt-6 flex flex-col items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
            >
              <ArrowLeft size={13} />
              <span>Back to Home</span>
            </Link>
            <p className="text-[10px] text-slate-500 text-center font-medium leading-relaxed uppercase tracking-widest opacity-50">
              Real-time synchronization will begin <br /> after you enter the vault.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function WorkspacePage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const router = useRouter();
  const resolvedParams = use(params);
  const roomId = normalizeRoomId(resolvedParams.roomId) || 'DEFAULT';

  const [displayName, setDisplayName] = useState('');
  const [color, setColor] = useState('');
  const [isMounted, setIsMounted] = useState(false);
  const [showNameModal, setShowNameModal] = useState(false);

  useEffect(() => {
    const storedName = sanitizeDisplayName(localStorage.getItem('docsync_display_name') || '');
    if (!storedName) {
      setShowNameModal(true);
    } else {
      setDisplayName(storedName);
      setColor(getOrAssignPeerColor());
      setIsMounted(true);
    }
  }, []);

  const handleJoin = (name: string) => {
    const cleaned = sanitizeDisplayName(name);
    if (!cleaned) return;
    localStorage.setItem('docsync_display_name', cleaned);
    setDisplayName(cleaned);
    setShowNameModal(false);
    setColor(getOrAssignPeerColor());
    setIsMounted(true);
  };

  const handleExit = () => {
    router.push('/');
  };

  if (showNameModal) {
    return <NameEntryModal onJoin={handleJoin} roomId={roomId} />;
  }

  if (!isMounted) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#0d0d12] text-slate-400">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-indigo-500/20 border-t-indigo-500 rounded-full animate-spin"></div>
          <p className="animate-pulse font-medium tracking-wide">Initializing Workspace...</p>
        </div>
      </div>
    );
  }

  const copyInviteLink = async () => {
    await copyTextSafe(window.location.href);
  };

  return (
    <div className="h-[100dvh] w-screen bg-mesh text-slate-100 overflow-hidden font-sans">
      <Editor
        roomId={roomId}
        displayName={displayName}
        color={color}
        onExit={handleExit}
        onCopyInviteLink={copyInviteLink}
      />
    </div>
  );
}
