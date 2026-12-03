'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import MonacoEditor, { Monaco } from '@monaco-editor/react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import {
  Sun,
  Moon,
  Users,
  Link2,
  LogOut,
  Check,
  Type,
  Sparkles,
  Menu,
  X,
  Play,
  Terminal,
  Code2,
  Download,
  Copy,
  Undo2,
  Redo2,
  MessageSquare,
  ChevronDown,
} from 'lucide-react';
import type { editor } from 'monaco-editor';
import { MonacoYjsBinding } from '@/lib/monaco-yjs-binding';
import { getCollabConfigWarning, getCollabWebSocketUrl } from '@/lib/collab-config';
import { copyTextSafe } from '@/lib/clipboard';
import { executeJavaScriptInSandbox } from '@/lib/code-runner';
import {
  MAX_CHAT_MESSAGE_LENGTH,
  normalizeRoomId,
  sanitizeCssStringContent,
  sanitizeDisplayName,
  sanitizeHexColor,
} from '@/lib/validation';
import { VoiceVideoOverlay, type RemotePeerMedia } from '@/components/VoiceVideoOverlay';
import { CollabSidebar, type ActivePeerInfo, type ChatMessage } from '@/components/CollabSidebar';
import { ConsoleDrawer } from '@/components/ConsoleDrawer';

const LANGUAGES = [
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'cpp', label: 'C++' },
  { value: 'java', label: 'Java' },
  { value: 'rust', label: 'Rust' },
  { value: 'go', label: 'Go' },
  { value: 'json', label: 'JSON' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'sql', label: 'SQL' },
  { value: 'yaml', label: 'YAML' },
] as const;

const LANGUAGE_EXTENSIONS: Record<string, string> = {
  javascript: 'js',
  typescript: 'ts',
  python: 'py',
  html: 'html',
  css: 'css',
  cpp: 'cpp',
  java: 'java',
  rust: 'rs',
  go: 'go',
  json: 'json',
  markdown: 'md',
  sql: 'sql',
  yaml: 'yml',
};

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason as { name?: string; message?: string } | undefined;
    if (reason && (reason.name === 'Canceled' || reason.message === 'Canceled')) {
      event.preventDefault();
    }
  });
}

interface EditorProps {
  roomId: string;
  displayName: string;
  color: string;
  onExit?: () => void;
  onCopyInviteLink?: () => void | Promise<void>;
}

interface EditorInnerProps extends EditorProps {
  ydoc: Y.Doc;
  provider: WebsocketProvider;
}

type ConnectionStatus = 'connecting' | 'connected' | 'synced' | 'disconnected';

interface AwarenessPeerState {
  user?: {
    name?: string;
    color?: string;
  };
}

interface WebRTCSignalPayload {
  to: number;
  from: number;
  fromName?: string;
  offer?: RTCSessionDescriptionInit;
  answer?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
};

function EditorInner({
  ydoc,
  provider,
  roomId,
  displayName,
  color,
  onExit,
  onCopyInviteLink,
}: EditorInnerProps) {
  const safeDisplayName = sanitizeDisplayName(displayName) || 'Anonymous';
  const safeColor = sanitizeHexColor(color);

  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [peerCount, setPeerCount] = useState(0);
  const [activePeers, setActivePeers] = useState<ActivePeerInfo[]>([]);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [showPeerList, setShowPeerList] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<null | { message: string; kind?: 'success' | 'info' }>(null);

  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const bindingRef = useRef<MonacoYjsBinding | null>(null);
  const styleCacheRef = useRef<Map<number, string>>(new Map());

  // Monaco IDE Settings & Real-Time Language Sync
  const [language, setLanguage] = useState('javascript');
  const [fontSize, setFontSize] = useState(14);
  const [suggestionsEnabled, setSuggestionsEnabled] = useState(false);

  // Code Runner Console States
  const [isRunning, setIsRunning] = useState(false);
  const [consoleOutput, setConsoleOutput] = useState('');
  const [showConsole, setShowConsole] = useState(false);
  const [consoleTab, setConsoleTab] = useState<'output' | 'preview'>('output');
  const [htmlPreviewContent, setHtmlPreviewContent] = useState('');

  // WebRTC Call & Speech Detection States
  const [isMicActive, setIsMicActive] = useState(false);
  const [isVideoActive, setIsVideoActive] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerMedia[]>([]);
  const peerConnectionsRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<number, MediaStream>>(new Map());
  const pendingIceRef = useRef<Map<number, RTCIceCandidateInit[]>>(new Map());
  const processedSignalsRef = useRef<Set<string>>(new Set());

  // Editor stats & position
  const [editorInstance, setEditorInstance] = useState<editor.IStandaloneCodeEditor | null>(null);
  const [cursorPos, setCursorPos] = useState({ line: 1, column: 1 });
  const [stats, setStats] = useState({ lines: 1, chars: 0 });

  // P2P Chat States
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [newMessageText, setNewMessageText] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [chatPreview, setChatPreview] = useState<ChatMessage | null>(null);
  const isChatOpenRef = useRef(false);
  const lastSeenChatCountRef = useRef(0);

  useEffect(() => {
    isChatOpenRef.current = showPeerList;
    if (showPeerList) {
      setUnreadCount(0);
      setChatPreview(null);
    }
  }, [showPeerList]);

  // Close Profile Menu on outside click
  useEffect(() => {
    if (!showProfileMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showProfileMenu]);

  // Keep localStreamRef synced & stop hardware tracks on unmount
  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  useEffect(() => {
    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
        localStreamRef.current = null;
      }
    };
  }, []);

  // Close mobile menu / peer drawer on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setShowPeerList(false);
        setShowProfileMenu(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Real-Time Speech Activity Detection
  useEffect(() => {
    if (!localStream || !isMicActive) {
      setIsSpeaking(false);
      return;
    }

    const audioTracks = localStream.getAudioTracks();
    if (audioTracks.length === 0) return;

    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let animId = 0;

    try {
      const AudioContextClass =
        window.AudioContext || (window as WindowWithWebkitAudio).webkitAudioContext;
      if (!AudioContextClass) return;

      audioCtx = new AudioContextClass();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;

      const source = audioCtx.createMediaStreamSource(localStream);
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const checkAudioLevel = () => {
        if (analyser) {
          analyser.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            sum += dataArray[i];
          }
          const average = sum / dataArray.length;
          setIsSpeaking(average > 10);
        }
        animId = requestAnimationFrame(checkAudioLevel);
      };

      checkAudioLevel();
    } catch {
      // Ignore if blocked by browser audio context policy
    }

    return () => {
      if (animId) cancelAnimationFrame(animId);
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
    };
  }, [localStream, isMicActive]);

  // Synchronize Room Language via Yjs Metadata
  useEffect(() => {
    const metadataMap = ydoc.getMap<string>('metadata');
    if (!metadataMap.has('language')) {
      metadataMap.set('language', 'javascript');
    }
    setLanguage(metadataMap.get('language') || 'javascript');

    const handleMetadataChange = () => {
      const syncedLang = metadataMap.get('language');
      if (syncedLang) setLanguage(syncedLang);
    };

    metadataMap.observe(handleMetadataChange);
    return () => {
      metadataMap.unobserve(handleMetadataChange);
    };
  }, [ydoc]);

  const handleLanguageChange = (newLang: string) => {
    setLanguage(newLang);
    ydoc.getMap<string>('metadata').set('language', newLang);
  };

  // Sandboxed Code Execution Handler
  const handleRunCode = useCallback(async () => {
    const code = editorInstance ? editorInstance.getValue() : ydoc.getText('monaco').toString();
    setIsRunning(true);
    setShowConsole(true);

    if (!code || !code.trim()) {
      setConsoleOutput(
        '[Notice] Editor is currently empty.\nType some code in the editor (e.g. console.log("Hello World!");) and click "Run".'
      );
      setIsRunning(false);
      return;
    }

    if (language === 'html' || language === 'css') {
      setConsoleTab('preview');
      setHtmlPreviewContent(
        language === 'css'
          ? `<!doctype html><html><head><style>${code}</style></head><body><h1>CSS Live Preview</h1><p>Edit styles to see live updates.</p></body></html>`
          : code
      );
      setConsoleOutput('HTML/CSS Live Preview rendered successfully.');
      setIsRunning(false);
      return;
    }

    setConsoleTab('output');
    if (language === 'javascript' || language === 'typescript') {
      const result = await executeJavaScriptInSandbox(code, language);
      setConsoleOutput(result.output);
      setIsRunning(false);
      return;
    }

    setConsoleOutput(
      `[${language.toUpperCase()}] Source code validated (${code.length} characters).\nIn-browser execution is supported for JavaScript, TypeScript, HTML, and CSS.`
    );
    setIsRunning(false);
  }, [editorInstance, language, ydoc]);

  // Voice Mic Toggle Handler
  const toggleVoiceMic = async () => {
    if (isMicActive) {
      if (localStream) {
        localStream.getAudioTracks().forEach((t) => t.stop());
        const remainingTracks = localStream.getTracks().filter((t) => t.kind !== 'audio');
        setLocalStream(remainingTracks.length > 0 ? new MediaStream(remainingTracks) : null);
      }
      setIsMicActive(false);
      setToast({ message: 'Voice Muted', kind: 'info' });
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setToast({ message: 'Microphone requires HTTPS or localhost', kind: 'info' });
      return;
    }

    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const audioTrack = audioStream.getAudioTracks()[0];
      const existingTracks = localStream ? localStream.getTracks().filter((t) => t.kind !== 'audio') : [];
      setLocalStream(new MediaStream([...existingTracks, audioTrack]));
      setIsMicActive(true);
      setToast({ message: 'Voice Enabled', kind: 'success' });
    } catch {
      setToast({ message: 'Microphone access denied or unavailable', kind: 'info' });
    }
  };

  // Video Camera Toggle Handler
  const toggleVideoCamera = async () => {
    if (isVideoActive) {
      if (localStream) {
        localStream.getVideoTracks().forEach((t) => t.stop());
        const remainingTracks = localStream.getTracks().filter((t) => t.kind !== 'video');
        setLocalStream(remainingTracks.length > 0 ? new MediaStream(remainingTracks) : null);
      }
      setIsVideoActive(false);
      setToast({ message: 'Camera Off', kind: 'info' });
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setToast({ message: 'Camera requires HTTPS or localhost', kind: 'info' });
      return;
    }

    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
      const videoTrack = videoStream.getVideoTracks()[0];
      const existingTracks = localStream ? localStream.getTracks().filter((t) => t.kind !== 'video') : [];
      setLocalStream(new MediaStream([...existingTracks, videoTrack]));
      setIsVideoActive(true);
      setToast({ message: 'Camera Enabled', kind: 'success' });
    } catch {
      setToast({ message: 'Camera access denied or unavailable', kind: 'info' });
    }
  };

  // Disconnect All Media
  const handleEndCall = () => {
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      setLocalStream(null);
    }
    setIsMicActive(false);
    setIsVideoActive(false);
    setToast({ message: 'Disconnected Voice & Camera', kind: 'info' });
  };

  // Multi-Peer WebRTC Voice & Video Mesh Signaling
  useEffect(() => {
    if (!provider || !ydoc) return;

    const signalsMap = ydoc.getMap<WebRTCSignalPayload>('webrtc-signals');
    const myId = provider.awareness.clientID;

    const updatePeerTracks = (pc: RTCPeerConnection, stream: MediaStream | null) => {
      const audioTrack = stream ? stream.getAudioTracks()[0] || null : null;
      const videoTrack = stream ? stream.getVideoTracks()[0] || null : null;
      if (audioTrack) audioTrack.enabled = true;
      if (videoTrack) videoTrack.enabled = true;

      const transceivers = pc.getTransceivers();
      const audioTrans = transceivers.find(
        (t) => t.receiver.track.kind === 'audio' || t.sender.track?.kind === 'audio'
      );
      const videoTrans = transceivers.find(
        (t) => t.receiver.track.kind === 'video' || t.sender.track?.kind === 'video'
      );

      if (audioTrans?.sender) {
        audioTrans.direction = 'sendrecv';
        audioTrans.sender.replaceTrack(audioTrack).catch(() => {});
      }
      if (videoTrans?.sender) {
        videoTrans.direction = 'sendrecv';
        videoTrans.sender.replaceTrack(videoTrack).catch(() => {});
      }
    };

    const flushPendingIce = async (peerId: number, pc: RTCPeerConnection) => {
      const queued = pendingIceRef.current.get(peerId);
      if (!queued || queued.length === 0 || !pc.remoteDescription) return;
      pendingIceRef.current.delete(peerId);
      for (const candidate of queued) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // Ignore stale ICE candidate
        }
      }
    };

    const getOrCreatePeerConnection = (targetPeerId: number, targetName: string) => {
      const existing = peerConnectionsRef.current.get(targetPeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      });

      pc.addTransceiver('audio', { direction: 'sendrecv' });
      pc.addTransceiver('video', { direction: 'sendrecv' });
      updatePeerTracks(pc, localStreamRef.current);

      pc.ontrack = (event) => {
        let combinedStream = remoteStreamsRef.current.get(targetPeerId);
        if (!combinedStream) {
          combinedStream = new MediaStream();
          remoteStreamsRef.current.set(targetPeerId, combinedStream);
        }

        // Preserve both audio and video tracks in one MediaStream per peer
        combinedStream
          .getTracks()
          .filter((t) => t.kind === event.track.kind && t.id !== event.track.id)
          .forEach((oldTrack) => combinedStream.removeTrack(oldTrack));

        if (!combinedStream.getTracks().some((t) => t.id === event.track.id)) {
          combinedStream.addTrack(event.track);
        }

        const updatedStream = new MediaStream(combinedStream.getTracks());
        setRemotePeers((prev) => {
          const exists = prev.some((p) => p.peerId === targetPeerId);
          if (exists) {
            return prev.map((p) =>
              p.peerId === targetPeerId ? { ...p, name: targetName, stream: updatedStream } : p
            );
          }
          return [...prev, { peerId: targetPeerId, name: targetName, stream: updatedStream }];
        });
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          const nonce = Math.random().toString(36).slice(2, 8);
          signalsMap.set(`ice_${targetPeerId}_${myId}_${Date.now()}_${nonce}`, {
            to: targetPeerId,
            from: myId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      peerConnectionsRef.current.set(targetPeerId, pc);
      return pc;
    };

    const sendOfferToPeer = (clientID: number, peerName: string) => {
      const pc = getOrCreatePeerConnection(clientID, peerName);
      updatePeerTracks(pc, localStreamRef.current);

      pc.createOffer()
        .then((offer) =>
          pc.setLocalDescription(offer).then(() => {
            signalsMap.set(`offer_${clientID}_${myId}_${Date.now()}`, {
              to: clientID,
              from: myId,
              fromName: safeDisplayName,
              offer,
            });
          })
        )
        .catch(() => {});
    };

    const states = provider.awareness.getStates() as Map<number, AwarenessPeerState>;
    states.forEach((state, clientID) => {
      if (clientID !== myId) {
        const pc = getOrCreatePeerConnection(clientID, state.user?.name || 'Peer');
        updatePeerTracks(pc, localStream);
      }
    });

    if (localStream) {
      states.forEach((state, clientID) => {
        if (clientID !== myId) {
          sendOfferToPeer(clientID, state.user?.name || 'Peer');
        }
      });
    }

    // If a new peer joins while we already have active mic/camera, initiate offer to them
    const handleAwarenessJoin = ({ added }: { added: number[] }) => {
      if (!localStreamRef.current || added.length === 0) return;
      const currentStates = provider.awareness.getStates() as Map<number, AwarenessPeerState>;
      for (const clientID of added) {
        if (clientID !== myId) {
          const peerName = currentStates.get(clientID)?.user?.name || 'Peer';
          sendOfferToPeer(clientID, peerName);
        }
      }
    };
    provider.awareness.on('change', handleAwarenessJoin);

    const processSignal = async (signalData: WebRTCSignalPayload, key: string) => {
      if (signalData.to !== myId || processedSignalsRef.current.has(key)) return;
      processedSignalsRef.current.add(key);

      const fromPeerId = signalData.from;
      const fromName = sanitizeDisplayName(signalData.fromName || 'Peer') || 'Peer';

      if (key.startsWith('offer_') && signalData.offer) {
        const pc = getOrCreatePeerConnection(fromPeerId, fromName);
        try {
          if (pc.signalingState === 'have-local-offer') {
            try {
              await pc.setLocalDescription({ type: 'rollback' });
            } catch {
              // Ignore rollback failure
            }
          }
          if (pc.signalingState === 'stable' || pc.signalingState === 'have-remote-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(signalData.offer));
            updatePeerTracks(pc, localStreamRef.current);
            await flushPendingIce(fromPeerId, pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            signalsMap.set(`answer_${fromPeerId}_${myId}_${Date.now()}`, {
              to: fromPeerId,
              from: myId,
              answer,
            });
          }
        } catch (err) {
          console.warn('[WebRTC] Offer handling error:', err);
        } finally {
          signalsMap.delete(key);
        }
      } else if (key.startsWith('answer_') && signalData.answer) {
        const pc = peerConnectionsRef.current.get(fromPeerId);
        if (pc && pc.signalingState === 'have-local-offer') {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(signalData.answer));
            await flushPendingIce(fromPeerId, pc);
          } catch (err) {
            console.warn('[WebRTC] Answer error:', err);
          }
        }
        signalsMap.delete(key);
      } else if (key.startsWith('ice_') && signalData.candidate) {
        const pc = peerConnectionsRef.current.get(fromPeerId);
        if (pc && pc.remoteDescription) {
          pc.addIceCandidate(new RTCIceCandidate(signalData.candidate)).catch(() => {});
        } else {
          const queue = pendingIceRef.current.get(fromPeerId) || [];
          queue.push(signalData.candidate);
          pendingIceRef.current.set(fromPeerId, queue);
        }
        signalsMap.delete(key);
      }
    };

    const handleSignalsChange = (event: Y.YMapEvent<WebRTCSignalPayload>) => {
      event.keysChanged.forEach((key) => {
        const signalData = signalsMap.get(key);
        if (signalData) {
          void processSignal(signalData, key);
        }
      });
    };

    signalsMap.observe(handleSignalsChange);
    return () => {
      signalsMap.unobserve(handleSignalsChange);
      provider.awareness.off('change', handleAwarenessJoin);
    };
  }, [localStream, ydoc, provider, safeDisplayName]);

  // Clean up all WebRTC connections on unmount
  useEffect(() => {
    const connections = peerConnectionsRef.current;
    const pendingIce = pendingIceRef.current;
    const remoteStreams = remoteStreamsRef.current;
    return () => {
      connections.forEach((pc) => {
        try {
          pc.close();
        } catch {
          // Ignore close error
        }
      });
      connections.clear();
      pendingIce.clear();
      remoteStreams.clear();
    };
  }, []);

  // Synchronize Chat Room using Yjs Array + Incoming Message Preview when Chat is Closed
  useEffect(() => {
    const chatArray = ydoc.getArray<ChatMessage>('chat-messages');
    lastSeenChatCountRef.current = chatArray.length;

    const handleChatChange = () => {
      const messages = chatArray.toArray();
      setChatMessages(messages);

      const prevCount = lastSeenChatCountRef.current;
      lastSeenChatCountRef.current = messages.length;

      if (messages.length > prevCount && !isChatOpenRef.current) {
        const latest = messages[messages.length - 1];
        const isFromMe =
          latest.senderId !== undefined
            ? latest.senderId === provider.awareness.clientID
            : latest.sender === safeDisplayName;
        const isRecent = Date.now() - latest.timestamp < 15000;

        if (!isFromMe && isRecent) {
          setUnreadCount((c) => c + (messages.length - prevCount));
          setChatPreview(latest);
        }
      }
    };

    chatArray.observe(handleChatChange);
    setChatMessages(chatArray.toArray());

    return () => {
      chatArray.unobserve(handleChatChange);
    };
  }, [ydoc, provider.awareness.clientID, safeDisplayName]);

  // Auto-hide incoming chat preview bubble after 5 seconds
  useEffect(() => {
    if (!chatPreview) return;
    const timer = setTimeout(() => setChatPreview(null), 5000);
    return () => clearTimeout(timer);
  }, [chatPreview]);

  // Automatically dismiss toast notifications after 3 seconds
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleSendChatMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMessageText.trim().slice(0, MAX_CHAT_MESSAGE_LENGTH);
    if (!trimmed) return;

    const chatArray = ydoc.getArray<ChatMessage>('chat-messages');
    chatArray.push([
      {
        senderId: provider.awareness.clientID,
        sender: safeDisplayName,
        color: safeColor,
        text: trimmed,
        timestamp: Date.now(),
      },
    ]);

    setNewMessageText('');
  };

  // Advanced Connection, Peer Roster, and Stale WebRTC Peer Cleanup
  useEffect(() => {
    if (!provider) return;

    const handleSync = (synced: boolean) => {
      if (synced) {
        setStatus('synced');
      } else {
        setStatus(provider.wsconnected ? 'connected' : 'connecting');
      }
    };

    const handleConnectionError = () => {
      const configWarning = getCollabConfigWarning();
      setToast({
        message: configWarning || 'Sync server connection retrying...',
        kind: 'info',
      });
    };

    const handleStatus = (event: { status: 'connected' | 'connecting' | 'disconnected' }) => {
      if (event.status === 'connected') {
        setStatus((prev) => (prev === 'synced' ? 'synced' : 'connected'));
      } else if (event.status === 'disconnected') {
        setStatus('disconnected');
      } else {
        setStatus('connecting');
      }
    };

    const handlePeers = () => {
      const states = provider.awareness.getStates() as Map<number, AwarenessPeerState>;
      const myClientId = provider.awareness.clientID;
      setPeerCount(states.size);

      const roster: ActivePeerInfo[] = [];
      states.forEach((state, clientId) => {
        roster.push({
          clientId,
          name: sanitizeDisplayName(state.user?.name || 'Anonymous') || 'Anonymous',
          color: sanitizeHexColor(state.user?.color),
          isLocal: clientId === myClientId,
        });
      });

      roster.sort((a, b) =>
        a.isLocal === b.isLocal ? a.name.localeCompare(b.name) : a.isLocal ? -1 : 1
      );
      setActivePeers(roster);

      // Clean up disconnected WebRTC peers
      peerConnectionsRef.current.forEach((pc, peerId) => {
        if (!states.has(peerId)) {
          try {
            pc.close();
          } catch {
            // Ignore close error
          }
          peerConnectionsRef.current.delete(peerId);
          pendingIceRef.current.delete(peerId);
          remoteStreamsRef.current.delete(peerId);
          setRemotePeers((prev) => prev.filter((p) => p.peerId !== peerId));
        }
      });
    };

    provider.on('sync', handleSync);
    provider.on('status', handleStatus);
    provider.on('connection-error', handleConnectionError);
    provider.awareness.on('change', handlePeers);

    if (provider.synced) setStatus('synced');
    handlePeers();

    return () => {
      provider.off('sync', handleSync);
      provider.off('status', handleStatus);
      provider.off('connection-error', handleConnectionError);
      provider.awareness.off('change', handlePeers);
    };
  }, [provider]);

  // Dynamic Collaborative Cursor styling injection (sanitized & non-flickering)
  useEffect(() => {
    if (!provider) return;
    const cache = styleCacheRef.current;

    const handleAwarenessStyles = () => {
      const states = provider.awareness.getStates() as Map<number, AwarenessPeerState>;
      const activeIds = new Set<number>();

      states.forEach((state, clientId) => {
        if (!state.user) return;
        activeIds.add(clientId);

        const colorVal = sanitizeHexColor(state.user.color);
        const nameVal = sanitizeCssStringContent(state.user.name || 'Anonymous') || 'Anonymous';
        const signature = `${nameVal}|${colorVal}`;

        if (cache.get(clientId) === signature) return;
        cache.set(clientId, signature);

        const styleId = `y-monaco-style-${clientId}`;
        let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
        if (!styleEl) {
          styleEl = document.createElement('style');
          styleEl.id = styleId;
          document.head.appendChild(styleEl);
        }
        styleEl.textContent = `
          .yRemoteSelection-${clientId} {
            background-color: ${colorVal}2e !important;
          }
          .yRemoteSelectionHead-${clientId} {
            border-left-color: ${colorVal} !important;
          }
          .yRemoteSelectionHead-${clientId}::after {
            content: "${nameVal}" !important;
            background-color: ${colorVal} !important;
          }
        `;
      });

      cache.forEach((_, clientId) => {
        if (!activeIds.has(clientId)) {
          cache.delete(clientId);
          document.getElementById(`y-monaco-style-${clientId}`)?.remove();
        }
      });
    };

    provider.awareness.on('change', handleAwarenessStyles);
    handleAwarenessStyles();

    return () => {
      provider.awareness.off('change', handleAwarenessStyles);
      cache.forEach((_, clientId) => {
        document.getElementById(`y-monaco-style-${clientId}`)?.remove();
      });
      cache.clear();
    };
  }, [provider]);

  // Monaco and Yjs integration binding setup (LF-enforced + self-healing)
  useEffect(() => {
    if (!editorInstance || !monacoRef.current) return;
    const model = editorInstance.getModel();
    if (!model) return;

    const binding = new MonacoYjsBinding(
      monacoRef.current,
      ydoc.getText('monaco'),
      model,
      new Set([editorInstance]),
      provider.awareness
    );
    bindingRef.current = binding;

    const updateStats = () => {
      const currentModel = editorInstance.getModel();
      if (currentModel) {
        const val = currentModel.getValue();
        setStats({
          lines: currentModel.getLineCount(),
          chars: val.length,
        });
      }
    };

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
      binding.destroy();
      bindingRef.current = null;
      contentDisposable.dispose();
      cursorDisposable.dispose();
    };
  }, [editorInstance, ydoc, provider.awareness]);

  const statusDisplay = (() => {
    switch (status) {
      case 'synced':
        return { label: 'Synced', color: 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]' };
      case 'connected':
        return { label: 'Connected', color: 'bg-cyan-400 animate-pulse' };
      case 'disconnected':
        return { label: 'Offline', color: 'bg-red-500' };
      default:
        return { label: 'Connecting...', color: 'bg-amber-500 animate-pulse' };
    }
  })();

  const handleCopyInvite = async () => {
    try {
      if (onCopyInviteLink) {
        await onCopyInviteLink();
      } else if (typeof window !== 'undefined') {
        await copyTextSafe(window.location.href);
      }
      setToast({ message: 'Invite link copied', kind: 'success' });
    } catch {
      setToast({ message: 'Could not copy invite link', kind: 'info' });
    }
  };

  const handleCopyCode = async () => {
    try {
      const code = editorInstance ? editorInstance.getValue() : ydoc.getText('monaco').toString();
      await copyTextSafe(code);
      setToast({ message: 'Code copied to clipboard', kind: 'success' });
    } catch {
      setToast({ message: 'Could not copy code', kind: 'info' });
    }
  };

  const handleDownloadCode = () => {
    const code = editorInstance ? editorInstance.getValue() : ydoc.getText('monaco').toString();
    const ext = LANGUAGE_EXTENSIONS[language] || 'txt';
    const filename = `docsync-${normalizeRoomId(roomId).toLowerCase() || 'workspace'}.${ext}`;
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setToast({ message: `Downloaded ${filename}`, kind: 'success' });
  };

  const formatDocument = () => {
    if (editorInstance) {
      const action = editorInstance.getAction('editor.action.formatDocument');
      if (action) {
        action.run();
        setToast({ message: 'Code Formatted', kind: 'success' });
      }
    }
  };

  const handleEditorDidMount = (editor: editor.IStandaloneCodeEditor, monaco: Monaco) => {
    monacoRef.current = monaco;
    setEditorInstance(editor);

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const action = editor.getAction('editor.action.formatDocument');
      if (action) {
        action.run();
        setToast({ message: 'Code Formatted', kind: 'success' });
      }
    });

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ, () => {
      bindingRef.current?.undo();
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyY, () => {
      bindingRef.current?.redo();
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyZ, () => {
      bindingRef.current?.redo();
    });
  };

  const normalizedRoomBadge = normalizeRoomId(roomId) || roomId.toUpperCase();

  return (
    <div
      className={`h-full w-full flex flex-col ${
        theme === 'light' ? 'bg-slate-50' : 'bg-[#0b0c10]'
      } overflow-hidden transition-colors duration-500`}
    >
      {/* HEADER SECTION */}
      <header
        className={`px-3 sm:px-6 py-3 sm:py-3.5 flex items-center justify-between border-b shrink-0 ${
          theme === 'light' ? 'bg-white border-slate-200 shadow-sm' : 'bg-slate-900/40 border-white/5'
        }`}
      >
        {/* Left: Clean Brand Logo (No Room ID badge) */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-indigo-500 to-cyan-400 flex items-center justify-center text-white font-black text-lg sm:text-xl shadow-lg shadow-indigo-500/20 select-none shrink-0">
            D
          </div>
          <div className="flex flex-col min-w-0">
            <span
              className={`font-bold tracking-tight text-xs sm:text-sm truncate ${
                theme === 'light' ? 'text-slate-800' : 'text-white'
              }`}
            >
              DocSync <span className="text-indigo-400">PRO</span>
            </span>
            <span className="hidden sm:block text-[10px] text-slate-500 font-mono">
              CRDT workspace
            </span>
          </div>
        </div>

        {/* Center Section: Language, Run, Font size, Undo/Redo, Formatting */}
        <div className="hidden lg:flex items-center gap-2">
          <div className="flex items-center gap-1">
            <Code2 size={15} className="text-indigo-400" />
            <select
              aria-label="Programming language"
              value={language}
              onChange={(e) => handleLanguageChange(e.target.value)}
              className={`text-xs font-bold py-1.5 px-2.5 rounded-lg border focus:outline-none cursor-pointer transition-colors ${
                theme === 'light'
                  ? 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                  : 'bg-indigo-500/10 border-indigo-500/20 text-indigo-300 hover:bg-indigo-500/20'
              }`}
            >
              {LANGUAGES.map((lang) => (
                <option
                  key={lang.value}
                  value={lang.value}
                  className={theme === 'light' ? 'bg-white text-slate-800' : 'bg-slate-900 text-white'}
                >
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleRunCode}
            disabled={isRunning}
            aria-label="Run code"
            className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all active:scale-[0.98] flex items-center gap-1.5 border shadow-sm ${
              isRunning
                ? 'bg-amber-500 text-white border-amber-400/20 animate-pulse'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500/30 shadow-emerald-600/20'
            }`}
            title="Execute Code"
          >
            <Play size={13} className="fill-current" />
            <span>{isRunning ? 'Running...' : 'Run'}</span>
          </button>

          <div className={`h-4 w-px ${theme === 'light' ? 'bg-slate-200' : 'bg-white/10'}`}></div>

          <div className="flex items-center gap-1.5">
            <Type size={16} className="text-slate-400" />
            <select
              aria-label="Editor font size"
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className={`text-xs font-semibold py-1 px-2.5 rounded-md border focus:outline-none cursor-pointer ${
                theme === 'light'
                  ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                  : 'bg-slate-800/80 border-white/5 text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {[12, 13, 14, 15, 16, 18, 20].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </select>
          </div>

          <div className={`h-4 w-px ${theme === 'light' ? 'bg-slate-200' : 'bg-white/10'}`}></div>

          <button
            type="button"
            onClick={() => setSuggestionsEnabled(!suggestionsEnabled)}
            aria-pressed={suggestionsEnabled}
            className={`text-xs font-semibold px-3 py-1.5 rounded-md transition-all active:scale-[0.98] flex items-center gap-1.5 border ${
              suggestionsEnabled
                ? 'bg-indigo-500 text-white border-indigo-400/20 shadow-sm shadow-indigo-500/20'
                : theme === 'light'
                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                  : 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/5'
            }`}
            title="Toggle Auto Suggestions"
          >
            <Sparkles
              size={13}
              className={suggestionsEnabled ? 'animate-pulse text-yellow-300' : 'text-slate-400'}
            />
            <span>Suggestions</span>
          </button>

          <div className={`h-4 w-px ${theme === 'light' ? 'bg-slate-200' : 'bg-white/10'}`}></div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => bindingRef.current?.undo()}
              aria-label="Undo your last edit"
              className={`p-1.5 rounded-md transition-all border ${
                theme === 'light'
                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                  : 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/5'
              }`}
              title="Undo your last edit (Ctrl+Z)"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              onClick={() => bindingRef.current?.redo()}
              aria-label="Redo edit"
              className={`p-1.5 rounded-md transition-all border ${
                theme === 'light'
                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                  : 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/5'
              }`}
              title="Redo your edit (Ctrl+Y)"
            >
              <Redo2 size={14} />
            </button>
          </div>

          <div className={`h-4 w-px ${theme === 'light' ? 'bg-slate-200' : 'bg-white/10'}`}></div>

          <button
            type="button"
            onClick={formatDocument}
            className={`text-xs font-semibold px-3 py-1.5 rounded-md transition-all active:scale-[0.98] ${
              theme === 'light'
                ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                : 'bg-white/5 hover:bg-white/10 text-slate-300 border border-white/5'
            }`}
            title="Format Code (Ctrl+S)"
          >
            Format
          </button>

          <button
            type="button"
            onClick={handleCopyCode}
            aria-label="Copy code to clipboard"
            className={`p-1.5 rounded-md transition-all border ${
              theme === 'light'
                ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                : 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/5'
            }`}
            title="Copy Code"
          >
            <Copy size={14} />
          </button>
          <button
            type="button"
            onClick={handleDownloadCode}
            aria-label="Download source file"
            className={`p-1.5 rounded-md transition-all border ${
              theme === 'light'
                ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                : 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/5'
            }`}
            title="Download File"
          >
            <Download size={14} />
          </button>
        </div>

        {/* Right Side: Responsive Tools Toggle, Theme, and Unified Profile Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle editor controls menu"
            aria-expanded={mobileMenuOpen}
            className={`lg:hidden p-2 rounded-lg transition-all border ${
              theme === 'light'
                ? 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'
                : 'bg-white/5 hover:bg-white/10 text-slate-400 border-white/5'
            }`}
            title="Editor Controls"
          >
            {mobileMenuOpen ? <X size={16} /> : <Menu size={16} />}
          </button>

          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className={`p-2 rounded-lg transition-all border ${
              theme === 'light'
                ? 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'
                : 'bg-white/5 hover:bg-white/10 text-slate-400 border-white/5'
            }`}
            title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          {/* Unified Profile Dropdown (Invite Link, People, Chat, Exit Room) */}
          <div className="relative" ref={profileMenuRef}>
            <button
              type="button"
              onClick={() => setShowProfileMenu((prev) => !prev)}
              aria-label="Open profile and room menu"
              aria-expanded={showProfileMenu}
              aria-haspopup="menu"
              className={`flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full border transition-all ${
                showProfileMenu
                  ? 'border-indigo-500/50 bg-indigo-500/10'
                  : theme === 'light'
                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-800'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-white'
              }`}
            >
              <div className="relative">
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-black text-white shadow-inner select-none"
                  style={{ backgroundColor: safeColor }}
                >
                  {safeDisplayName.charAt(0).toUpperCase()}
                </div>
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 ${
                    theme === 'light' ? 'border-white' : 'border-[#0b0c10]'
                  } ${statusDisplay.color}`}
                />
              </div>
              <span className="hidden sm:inline text-xs font-semibold max-w-[100px] truncate">
                {safeDisplayName}
              </span>
              <ChevronDown
                size={13}
                className={`text-slate-400 transition-transform duration-200 ${
                  showProfileMenu ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showProfileMenu && (
              <div
                role="menu"
                className={`absolute right-0 mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl border shadow-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${
                  theme === 'light'
                    ? 'bg-white border-slate-200 text-slate-800'
                    : 'bg-[#121521] border-white/10 text-slate-100'
                }`}
              >
                {/* Profile & Room Summary */}
                <div
                  className={`px-4 py-3 border-b flex items-center gap-3 ${
                    theme === 'light' ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.03] border-white/5'
                  }`}
                >
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-black text-white shrink-0"
                    style={{ backgroundColor: safeColor }}
                  >
                    {safeDisplayName.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold truncate">{safeDisplayName}</p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[10px] font-mono text-indigo-400 font-semibold">
                        Room #{normalizedRoomBadge}
                      </span>
                      <span className="text-slate-500">•</span>
                      <span className="text-[10px] text-slate-400">{statusDisplay.label}</span>
                    </div>
                  </div>
                </div>

                {/* Copy Invite Link */}
                <div className="p-2">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void handleCopyInvite();
                      setShowProfileMenu(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                      theme === 'light' ? 'hover:bg-slate-100 text-slate-700' : 'hover:bg-white/5 text-slate-200'
                    }`}
                  >
                    <Link2 size={15} className="text-indigo-400" />
                    <span className="flex-1 text-left">Copy Invite Link</span>
                  </button>
                </div>

                {/* People Joined Container */}
                <div
                  className={`px-3 pb-2.5 pt-2 border-t ${
                    theme === 'light' ? 'border-slate-200' : 'border-white/5'
                  }`}
                >
                  <div className="flex items-center justify-between px-1 mb-2">
                    <div className="flex items-center gap-1.5">
                      <Users size={13} className="text-cyan-400" />
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        People Joined
                      </span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-500/15 text-indigo-400">
                      {peerCount}
                    </span>
                  </div>

                  <div
                    className={`max-h-44 overflow-y-auto custom-scrollbar rounded-xl border p-1.5 flex flex-col gap-1 ${
                      theme === 'light'
                        ? 'bg-slate-50/80 border-slate-200/80'
                        : 'bg-black/25 border-white/5'
                    }`}
                  >
                    {activePeers.length === 0 ? (
                      <div className="py-3 text-center text-[11px] text-slate-500">
                        Waiting for peers...
                      </div>
                    ) : (
                      activePeers.map((peer) => (
                        <div
                          key={peer.clientId}
                          className={`flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg ${
                            theme === 'light' ? 'hover:bg-white' : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black text-white shrink-0"
                              style={{ backgroundColor: peer.color }}
                            >
                              {peer.name.charAt(0).toUpperCase()}
                            </span>
                            <span className="text-xs font-semibold truncate">
                              {peer.name}
                              {peer.isLocal && (
                                <span className="ml-1.5 text-[8px] font-bold bg-indigo-500/15 text-indigo-400 px-1.5 py-0.5 rounded uppercase">
                                  You
                                </span>
                              )}
                            </span>
                          </div>
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: peer.color }}
                            title="Online"
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {onExit && (
                  <div
                    className={`p-1.5 border-t ${
                      theme === 'light' ? 'border-slate-200' : 'border-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onExit();
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                        theme === 'light'
                          ? 'text-red-600 hover:bg-red-50'
                          : 'text-red-400 hover:bg-red-500/10'
                      }`}
                    >
                      <LogOut size={15} />
                      <span>Exit Room</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* MOBILE / TABLET DROPDOWN MENU */}
      {mobileMenuOpen && (
        <div
          className={`lg:hidden flex items-center flex-wrap gap-2 px-3 py-2.5 border-b shrink-0 ${
            theme === 'light' ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/60 border-white/5'
          }`}
        >
          <div className="flex items-center gap-1">
            <Code2 size={14} className="text-indigo-400" />
            <select
              aria-label="Mobile programming language"
              value={language}
              onChange={(e) => handleLanguageChange(e.target.value)}
              className={`text-xs font-bold py-1.5 px-2 rounded-md border focus:outline-none cursor-pointer ${
                theme === 'light'
                  ? 'bg-white border-slate-200 text-slate-800'
                  : 'bg-indigo-500/10 border-indigo-500/20 text-indigo-300'
              }`}
            >
              {LANGUAGES.map((lang) => (
                <option
                  key={lang.value}
                  value={lang.value}
                  className={theme === 'light' ? 'bg-white text-slate-800' : 'bg-slate-900 text-white'}
                >
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleRunCode}
            disabled={isRunning}
            className={`text-xs font-bold px-2.5 py-1.5 rounded-md transition-all flex items-center gap-1 border ${
              isRunning
                ? 'bg-amber-500 text-white border-amber-400/20 animate-pulse'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500/30'
            }`}
          >
            <Play size={12} className="fill-current" />
            <span>{isRunning ? 'Running...' : 'Run'}</span>
          </button>

          <div className="flex items-center gap-1.5">
            <Type size={14} className="text-slate-400" />
            <select
              aria-label="Mobile font size"
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className={`text-xs font-semibold py-1.5 px-2 rounded-md border focus:outline-none cursor-pointer ${
                theme === 'light'
                  ? 'bg-white border-slate-200 text-slate-700'
                  : 'bg-slate-800/80 border-white/5 text-slate-300'
              }`}
            >
              {[12, 13, 14, 15, 16, 18, 20].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setSuggestionsEnabled(!suggestionsEnabled)}
            className={`text-xs font-semibold px-2.5 py-1.5 rounded-md transition-all flex items-center gap-1.5 border ${
              suggestionsEnabled
                ? 'bg-indigo-500 text-white border-indigo-400/20'
                : theme === 'light'
                  ? 'bg-white text-slate-700 border-slate-200'
                  : 'bg-white/5 text-slate-300 border-white/5'
            }`}
          >
            <Sparkles
              size={13}
              className={suggestionsEnabled ? 'animate-pulse text-yellow-300' : 'text-slate-400'}
            />
            Suggestions
          </button>

          <button
            type="button"
            onClick={() => bindingRef.current?.undo()}
            aria-label="Undo"
            className={`text-xs font-semibold px-2.5 py-1.5 rounded-md transition-all flex items-center gap-1 border ${
              theme === 'light'
                ? 'bg-white text-slate-700 border-slate-200'
                : 'bg-white/5 text-slate-300 border-white/5'
            }`}
          >
            <Undo2 size={12} />
            Undo
          </button>

          <button
            type="button"
            onClick={formatDocument}
            className={`text-xs font-semibold px-2.5 py-1.5 rounded-md transition-all border ${
              theme === 'light'
                ? 'bg-white text-slate-700 border-slate-200'
                : 'bg-white/5 text-slate-300 border-white/5'
            }`}
          >
            Format
          </button>

          <button
            type="button"
            onClick={handleCopyCode}
            className={`text-xs font-semibold px-2.5 py-1.5 rounded-md transition-all flex items-center gap-1 border ${
              theme === 'light'
                ? 'bg-white text-slate-700 border-slate-200'
                : 'bg-white/5 text-slate-300 border-white/5'
            }`}
          >
            <Copy size={12} />
            Copy
          </button>

          <button
            type="button"
            onClick={handleDownloadCode}
            className={`text-xs font-semibold px-2.5 py-1.5 rounded-md transition-all flex items-center gap-1 border ${
              theme === 'light'
                ? 'bg-white text-slate-700 border-slate-200'
                : 'bg-white/5 text-slate-300 border-white/5'
            }`}
          >
            <Download size={12} />
            Save
          </button>
        </div>
      )}

      {/* MAIN CONTENT AREA */}
      <main className="flex-1 w-full flex flex-col md:flex-row relative overflow-hidden">
        <div className="flex-1 h-full min-w-0 flex flex-col relative overflow-hidden">
          <div className="flex-1 min-h-0 relative">
            <MonacoEditor
              height="100%"
              language={language}
              theme={theme === 'dark' ? 'vs-dark' : 'light'}
              onMount={handleEditorDidMount}
              options={{
                fontSize: fontSize,
                tabSize: 2,
                insertSpaces: true,
                detectIndentation: false,
                minimap: { enabled: false },
                automaticLayout: true,
                fixedOverflowWidgets: true,
                scrollBeyondLastLine: false,
                smoothScrolling: true,
                wordWrap: 'on',
                renderWhitespace: 'selection',
                lineNumbersMinChars: 3,
                cursorBlinking: 'smooth',
                cursorSmoothCaretAnimation: 'on',
                padding: { top: 24, bottom: 76 },
                fontFamily:
                  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
                quickSuggestions: suggestionsEnabled,
                suggestOnTriggerCharacters: suggestionsEnabled,
                parameterHints: { enabled: suggestionsEnabled },
                tabCompletion: suggestionsEnabled ? 'on' : 'off',
                snippetSuggestions: suggestionsEnabled ? 'inline' : 'none',
              }}
              loading={
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-inherit">
                  <div className="w-10 h-10 border-2 border-indigo-500/20 border-t-indigo-500 rounded-full animate-spin"></div>
                  <p className="text-xs uppercase tracking-widest text-slate-400 font-bold animate-pulse">
                    Assembling Monaco IDE...
                  </p>
                </div>
              }
            />

            <VoiceVideoOverlay
              displayName={safeDisplayName}
              isMicActive={isMicActive}
              isVideoActive={isVideoActive}
              isSpeaking={isSpeaking}
              localStream={localStream}
              remotePeers={remotePeers}
              onToggleMic={toggleVoiceMic}
              onToggleVideo={toggleVideoCamera}
              onEndCall={handleEndCall}
            />

            {/* Bottom-Right Floating Dock: Incoming Message Preview + Chat & Compiler */}
            <div className="absolute bottom-3 right-3 sm:bottom-5 sm:right-5 z-30 flex flex-col items-end sm:flex-row sm:items-end gap-2.5 pointer-events-none">
              {/* Incoming Message Preview Bubble beside Compiler/Dock when Chat is inactive */}
              {chatPreview && !showPeerList && (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setShowPeerList(true);
                    setChatPreview(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      setShowPeerList(true);
                      setChatPreview(null);
                    }
                  }}
                  className={`pointer-events-auto cursor-pointer max-w-[240px] sm:max-w-[270px] rounded-2xl px-3.5 py-2.5 border shadow-2xl backdrop-blur-2xl animate-in slide-in-from-right-4 fade-in duration-200 transition-transform hover:scale-[1.02] ${
                    theme === 'light'
                      ? 'bg-white/95 border-slate-200 text-slate-800'
                      : 'bg-slate-900/95 border-white/15 text-slate-100'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black text-white shrink-0 mt-0.5"
                      style={{ backgroundColor: sanitizeHexColor(chatPreview.color) }}
                    >
                      {(chatPreview.sender || '?').charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold truncate">{chatPreview.sender}</span>
                        <button
                          type="button"
                          aria-label="Dismiss message preview"
                          onClick={(e) => {
                            e.stopPropagation();
                            setChatPreview(null);
                          }}
                          className="text-slate-400 hover:text-slate-200 p-0.5 -mr-1"
                        >
                          <X size={12} />
                        </button>
                      </div>
                      <p
                        className={`text-xs line-clamp-2 break-words mt-0.5 ${
                          theme === 'light' ? 'text-slate-600' : 'text-slate-300'
                        }`}
                      >
                        {chatPreview.text}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Bottom-Right Pill Bar: Chat & Compiler */}
              <div
                className={`pointer-events-auto flex items-center gap-1.5 px-2 py-1.5 sm:px-2.5 sm:py-2 rounded-full backdrop-blur-2xl border shadow-[0_10px_35px_rgba(0,0,0,0.45)] ${
                  theme === 'light'
                    ? 'bg-white/95 border-slate-200'
                    : 'bg-slate-900/90 border-white/15'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setShowPeerList((prev) => !prev)}
                  aria-label="Toggle chat room"
                  aria-pressed={showPeerList}
                  className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                    showPeerList
                      ? 'bg-indigo-500 text-white shadow-md shadow-indigo-500/30'
                      : theme === 'light'
                        ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-white/10'
                  }`}
                  title="Room Chat"
                >
                  <MessageSquare size={18} />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center shadow">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!showConsole) {
                      void handleRunCode();
                    } else {
                      setShowConsole(false);
                    }
                  }}
                  aria-label="Toggle output compiler console"
                  aria-pressed={showConsole}
                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                    showConsole
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                      : theme === 'light'
                        ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-white/10'
                  }`}
                  title={showConsole ? 'Close Compiler Console' : 'Run & Open Compiler Console'}
                >
                  <Terminal size={18} />
                </button>
              </div>
            </div>
          </div>

          {showConsole && (
            <ConsoleDrawer
              theme={theme}
              language={language}
              isRunning={isRunning}
              consoleTab={consoleTab}
              consoleOutput={consoleOutput}
              htmlPreviewContent={htmlPreviewContent}
              onTabChange={setConsoleTab}
              onRunCode={handleRunCode}
              onClearOutput={() => setConsoleOutput('')}
              onClose={() => setShowConsole(false)}
            />
          )}
        </div>

        {showPeerList && (
          <CollabSidebar
            theme={theme}
            onClose={() => setShowPeerList(false)}
            peerCount={peerCount}
            chatMessages={chatMessages}
            newMessageText={newMessageText}
            onNewMessageChange={setNewMessageText}
            onSendMessage={handleSendChatMessage}
            localClientId={provider.awareness.clientID}
            displayName={safeDisplayName}
          />
        )}
      </main>

      {/* FOOTER / STATUS BAR */}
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
            <div className={`w-1.5 h-1.5 rounded-full ${statusDisplay.color}`}></div>
            <span className="uppercase text-[9px] font-bold tracking-widest">{statusDisplay.label}</span>
          </div>
        </div>
      </footer>

      {/* Toast Overlay */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="absolute left-1/2 -translate-x-1/2 bottom-20 z-[70] animate-in fade-in duration-300 pointer-events-none"
        >
          <div
            className={`rounded-full px-4 py-2 shadow-2xl border ${
              theme === 'light'
                ? 'bg-white border-slate-200 text-slate-800'
                : 'bg-slate-900 border-white/10 text-white'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-bold tracking-wide">
              {toast.kind === 'success' ? (
                <Check size={14} className="text-green-500" />
              ) : (
                <span className="w-2 h-2 rounded-full bg-slate-400" />
              )}
              <span>{toast.message}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Editor(props: EditorProps) {
  const { roomId, displayName, color } = props;
  const [collabData, setCollabData] = useState<{ ydoc: Y.Doc; provider: WebsocketProvider } | null>(null);

  useEffect(() => {
    const doc = new Y.Doc();
    const safeRoom = normalizeRoomId(roomId) || 'DEFAULT';
    const roomIdentifier = `docsync-v2-room-${safeRoom}`;
    const wsUrl = getCollabWebSocketUrl();

    const websocketProvider = new WebsocketProvider(wsUrl, roomIdentifier, doc, {
      resyncInterval: 5000,
      maxBackoffTime: 3000,
    });

    websocketProvider.awareness.setLocalStateField('user', {
      name: sanitizeDisplayName(displayName) || 'Anonymous',
      color: sanitizeHexColor(color),
    });

    setCollabData({ ydoc: doc, provider: websocketProvider });

    return () => {
      websocketProvider.destroy();
      doc.destroy();
    };
  }, [roomId, displayName, color]);

  if (!collabData) {
    return (
      <div className="flex flex-col items-center justify-center h-full w-full gap-4 bg-[#0b0c10] text-slate-400">
        <div className="w-10 h-10 border-2 border-indigo-500/20 border-t-indigo-500 rounded-full animate-spin"></div>
        <p className="text-xs font-bold animate-pulse uppercase tracking-widest text-slate-400">
          Syncing with Workspace Signal...
        </p>
      </div>
    );
  }

  return <EditorInner {...props} {...collabData} />;
}
