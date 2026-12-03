'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Video, VideoOff, PhoneOff } from 'lucide-react';

export interface RemotePeerMedia {
  peerId: number;
  name: string;
  stream: MediaStream;
}

export function RemoteAudioPlayer({ stream, name }: { stream: MediaStream; name: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioTrackIds = stream
    .getAudioTracks()
    .map((t) => t.id)
    .join(',');

  useEffect(() => {
    const audioEl = audioRef.current;
    const audioTracks = stream.getAudioTracks();
    if (!audioEl || audioTracks.length === 0) return;

    audioEl.srcObject = new MediaStream(audioTracks);
    audioEl.muted = false;
    audioEl.volume = 1.0;

    const tryPlay = () => {
      audioEl.muted = false;
      audioEl.volume = 1.0;
      const playPromise = audioEl.play();
      if (playPromise !== undefined) {
        playPromise.catch((err) => {
          console.warn(`[Voice] Audio autoplay waiting for interaction for ${name}:`, err);
        });
      }
    };

    tryPlay();

    // Ensure playback starts if remote peer enables mic after initial connection
    audioTracks.forEach((track) => track.addEventListener('unmute', tryPlay));
    return () => {
      audioTracks.forEach((track) => track.removeEventListener('unmute', tryPlay));
    };
  }, [stream, audioTrackIds, name]);

  useEffect(() => {
    const unlockAudio = () => {
      const audioEl = audioRef.current;
      if (audioEl && audioEl.srcObject) {
        audioEl.muted = false;
        audioEl.volume = 1.0;
        audioEl.play().catch(() => {});
      }
    };
    window.addEventListener('click', unlockAudio);
    window.addEventListener('pointerdown', unlockAudio);
    return () => {
      window.removeEventListener('click', unlockAudio);
      window.removeEventListener('pointerdown', unlockAudio);
    };
  }, []);

  if (!audioTrackIds) return null;

  return <audio ref={audioRef} autoPlay playsInline className="sr-only" />;
}

export function RemotePeerVideoTile({ peer }: { peer: RemotePeerMedia }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [hasLiveVideo, setHasLiveVideo] = useState(false);

  useEffect(() => {
    const videoTracks = peer.stream.getVideoTracks();
    const track = videoTracks[0];

    const syncVideoState = () => {
      setHasLiveVideo(Boolean(track && track.enabled && !track.muted && track.readyState === 'live'));
    };

    syncVideoState();
    if (videoRef.current) {
      videoRef.current.srcObject = videoTracks.length > 0 ? new MediaStream(videoTracks) : null;
    }

    if (!track) return;
    track.addEventListener('mute', syncVideoState);
    track.addEventListener('unmute', syncVideoState);
    track.addEventListener('ended', syncVideoState);
    return () => {
      track.removeEventListener('mute', syncVideoState);
      track.removeEventListener('unmute', syncVideoState);
      track.removeEventListener('ended', syncVideoState);
    };
  }, [peer.stream, hasLiveVideo]);

  return (
    <div className="relative w-40 sm:w-44 h-28 sm:h-32 bg-slate-900 rounded-2xl overflow-hidden border-2 border-indigo-500 shadow-2xl pointer-events-auto">
      {hasLiveVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-cover block"
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-slate-300 gap-2 p-2 text-center">
          <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-sm border border-emerald-500/30 animate-pulse">
            <Mic size={18} />
          </div>
          <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400">Voice Active</span>
        </div>
      )}
      <div className="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-black/70 backdrop-blur-md text-[9px] font-bold text-white uppercase tracking-wider flex items-center gap-1.5 border border-white/10 max-w-[85%]">
        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping shrink-0"></span>
        <span className="truncate">{peer.name}</span>
      </div>
    </div>
  );
}

interface VoiceVideoOverlayProps {
  displayName: string;
  isMicActive: boolean;
  isVideoActive: boolean;
  isSpeaking: boolean;
  localStream: MediaStream | null;
  remotePeers: RemotePeerMedia[];
  onToggleMic: () => void;
  onToggleVideo: () => void;
  onEndCall: () => void;
}

export const VoiceVideoOverlay = memo(function VoiceVideoOverlay({
  displayName,
  isMicActive,
  isVideoActive,
  isSpeaking,
  localStream,
  remotePeers,
  onToggleMic,
  onToggleVideo,
  onEndCall,
}: VoiceVideoOverlayProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (localStream && localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, isVideoActive]);

  return (
    <>
      {remotePeers.map((peer) => (
        <RemoteAudioPlayer key={`global-audio-${peer.peerId}`} stream={peer.stream} name={peer.name} />
      ))}

      {(isVideoActive || remotePeers.length > 0) && (
        <div className="absolute top-4 right-4 z-30 flex flex-col gap-3 items-end pointer-events-none max-h-[80vh] overflow-y-auto custom-scrollbar p-1">
          {isVideoActive && (
            <div
              className={`relative w-40 sm:w-44 h-28 sm:h-32 bg-slate-900 rounded-2xl overflow-hidden border-2 shadow-2xl pointer-events-auto transition-all ${
                isSpeaking && isMicActive
                  ? 'border-emerald-400 shadow-[0_0_20px_rgba(52,211,153,0.5)] scale-105'
                  : 'border-indigo-500'
              }`}
            >
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover block"
              />
              <div className="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-black/70 backdrop-blur-md text-[9px] font-bold text-white uppercase tracking-wider flex items-center gap-1.5 border border-white/10 max-w-[85%]">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    !isMicActive
                      ? 'bg-red-500'
                      : isSpeaking
                        ? 'bg-emerald-400 animate-ping'
                        : 'bg-emerald-500'
                  }`}
                ></span>
                <span className="truncate">You ({displayName})</span>
              </div>
            </div>
          )}

          {remotePeers.map((peer) => (
            <RemotePeerVideoTile key={peer.peerId} peer={peer} />
          ))}
        </div>
      )}

      <div className="absolute bottom-3 left-3 sm:bottom-5 sm:left-1/2 sm:-translate-x-1/2 z-30 animate-in slide-in-from-bottom-5 fade-in duration-300 pointer-events-auto">
        <div className="flex items-center gap-2 sm:gap-2.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-full bg-slate-900/90 backdrop-blur-2xl border border-white/15 shadow-[0_10px_35px_rgba(0,0,0,0.6)]">
          <div className="relative flex items-center justify-center">
            {isSpeaking && isMicActive && (
              <span className="absolute w-14 h-14 rounded-full bg-emerald-500/40 animate-ping pointer-events-none" />
            )}
            <button
              type="button"
              onClick={onToggleMic}
              aria-label={isMicActive ? 'Mute microphone' : 'Enable microphone'}
              aria-pressed={isMicActive}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all transform active:scale-95 shadow-md relative z-10 ${
                isMicActive
                  ? isSpeaking
                    ? 'bg-emerald-500 text-white shadow-[0_0_20px_rgba(16,185,129,0.6)] scale-105'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white border border-white/10'
              }`}
              title={isMicActive ? 'Voice Active — Click to Mute' : 'Voice Off — Click to Enable'}
            >
              {isMicActive ? <Mic size={20} /> : <MicOff size={20} />}
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleVideo}
            aria-label={isVideoActive ? 'Disable camera' : 'Enable camera'}
            aria-pressed={isVideoActive}
            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all transform active:scale-95 shadow-md ${
              isVideoActive
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white border border-white/10'
            }`}
            title={isVideoActive ? 'Camera On — Click to Disable' : 'Camera Off — Click to Enable'}
          >
            {isVideoActive ? <Video size={20} /> : <VideoOff size={20} />}
          </button>

          {(isMicActive || isVideoActive) && (
            <button
              type="button"
              onClick={onEndCall}
              aria-label="Disconnect voice and camera"
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all transform active:scale-95 shadow-md bg-red-600 hover:bg-red-500 text-white shadow-red-600/30"
              title="Disconnect Voice & Camera"
            >
              <PhoneOff size={19} />
            </button>
          )}
        </div>
      </div>
    </>
  );
});
