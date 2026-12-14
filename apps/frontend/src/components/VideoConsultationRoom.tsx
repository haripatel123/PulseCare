import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  PhoneOff,
  ScreenShare,
  MessageSquare,
  FileText,
  ShieldCheck,
  Clock,
  Sparkles,
  Send,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  Volume2,
  VolumeX,
  Radio,
  Wifi,
  Bell,
} from 'lucide-react';
import { consultationsApi, appointmentsApi } from '../services/api';
import { playNotificationChime } from './AppointmentReminderBanner';
import type {
  Appointment,
  ConsultationSession,
  ConsultationSignalMessage,
  User,
  TranscriptEntry,
} from '../types';

interface VideoConsultationRoomProps {
  currentUser: User | null;
}

interface ChatMessage {
  id: string;
  sender: string;
  senderId?: string;
  senderRole: string;
  text: string;
  time: string;
  timestampMs: number;
  isSelf?: boolean;
}

type PeerConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'failed' | 'waiting';

const MAX_ICE_RESTART_ATTEMPTS = 3;

function buildRtcConfiguration(): RTCConfiguration {
  const defaultStun: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
  ];

  const rawServers = import.meta.env.VITE_ICE_SERVERS as string | undefined;
  if (rawServers) {
    try {
      const parsed = JSON.parse(rawServers);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return { iceServers: parsed, iceCandidatePoolSize: 10 };
      }
    } catch (err) {
      console.warn('Invalid VITE_ICE_SERVERS JSON; falling back to default ICE config:', err);
    }
  }

  const iceServers: RTCIceServer[] = [...defaultStun];
  const turnUrls = (import.meta.env.VITE_TURN_URL || import.meta.env.VITE_TURN_URLS) as string | undefined;
  const turnUsername = import.meta.env.VITE_TURN_USERNAME as string | undefined;
  const turnCredential = import.meta.env.VITE_TURN_CREDENTIAL as string | undefined;

  if (turnUrls) {
    const urls = turnUrls
      .split(',')
      .map(u => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      const turnServer: RTCIceServer = { urls };
      if (turnUsername) turnServer.username = turnUsername;
      if (turnCredential) turnServer.credential = turnCredential;
      iceServers.unshift(turnServer);
    }
  }

  return {
    iceServers,
    iceCandidatePoolSize: 10,
  };
}

function generateConnectionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `conn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Creates an animated canvas fallback stream with a synthetic audio track.
 * This guarantees that even in environments without physical cameras or microphones,
 * WebRTC peer connection and SDP negotiation proceed smoothly without errors.
 */
function createFallbackStream(label: string, role: string): MediaStream {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  let frame = 0;
  let animId: number | null = null;
  let stopped = false;

  const draw = () => {
    if (stopped || !ctx) return;
    frame++;

    // Gradient background
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, '#0b1f1c');
    gradient.addColorStop(1, '#162e2a');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Dynamic medical pulse / telemetry wave
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x < canvas.width; x += 4) {
      const y = canvas.height / 2 + Math.sin((x + frame * 3) * 0.03) * 16 * Math.sin(frame * 0.02);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Central avatar circle
    ctx.fillStyle = '#0f766e';
    ctx.beginPath();
    ctx.arc(canvas.width / 2, canvas.height / 2 - 24, 44, 0, Math.PI * 2);
    ctx.fill();

    // Avatar initials
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const initials = (label || 'U').slice(0, 2).toUpperCase();
    ctx.fillText(initials, canvas.width / 2, canvas.height / 2 - 24);

    // Participant name
    ctx.font = '600 15px Inter, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label || 'Consultation Participant', canvas.width / 2, canvas.height / 2 + 40);

    // Participant role / status line (drawn onto the camera-off placeholder)
    ctx.font = '12px Inter, sans-serif';
    ctx.fillStyle = '#74a79c';
    const roleLabel = role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
    ctx.fillText(`${roleLabel} in live consultation`, canvas.width / 2, canvas.height / 2 + 64);

    animId = requestAnimationFrame(draw);
  };

  animId = requestAnimationFrame(draw);
  const stream = canvas.captureStream(15);

  let audioCtx: AudioContext | null = null;
  let osc: OscillatorNode | null = null;
  let gain: GainNode | null = null;

  // Attach silent audio track using AudioContext to enable clean audio SDP negotiation
  try {
    const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtxClass) {
      audioCtx = new AudioCtxClass();
      osc = audioCtx.createOscillator();
      gain = audioCtx.createGain();
      gain.gain.value = 0.00001; // Silent
      osc.connect(gain);
      const dest = audioCtx.createMediaStreamDestination();
      gain.connect(dest);
      osc.start();
      const audioTrack = dest.stream.getAudioTracks()[0];
      if (audioTrack) {
        stream.addTrack(audioTrack);
      }
    }
  } catch (e) {
    console.warn('AudioContext fallback creation skipped:', e);
  }

  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    stopped = true;
    if (animId !== null) {
      cancelAnimationFrame(animId);
      animId = null;
    }
    try {
      osc?.stop();
    } catch {
      // Ignore if oscillator is already stopped
    }
    try {
      osc?.disconnect();
      gain?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    if (audioCtx && audioCtx.state !== 'closed') {
      audioCtx.close().catch(() => {});
    }
  };

  const attachStopCleanup = (track: MediaStreamTrack | undefined) => {
    if (!track) return;
    track.addEventListener('ended', cleanup);
    const originalStop = track.stop.bind(track);
    track.stop = () => {
      cleanup();
      originalStop();
    };
  };

  attachStopCleanup(stream.getVideoTracks()[0]);
  attachStopCleanup(stream.getAudioTracks()[0]);

  return stream;
}

export const VideoConsultationRoom: React.FC<VideoConsultationRoomProps> = ({ currentUser }) => {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();

  const [session, setSession] = useState<ConsultationSession | null>(null);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Local media state
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isRemoteAudioMuted, setIsRemoteAudioMuted] = useState(false);

  // Remote peer state
  const [hasRemoteStream, setHasRemoteStream] = useState(false);
  const [peerConnectionStatus, setPeerConnectionStatus] = useState<PeerConnectionStatus>('waiting');
  const [peerIsMuted, setPeerIsMuted] = useState(false);
  const [peerIsVideoOff, setPeerIsVideoOff] = useState(false);
  const [peerIsScreenSharing, setPeerIsScreenSharing] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [signalsBootstrapped, setSignalsBootstrapped] = useState(false);
  const [rtcRestartSeq, setRtcRestartSeq] = useState(0);

  // Call duration timer
  const [callActive, setCallActive] = useState(false);
  const [secondsElapsed, setSecondsElapsed] = useState(0);

  // Auto-activation & arrival countdown
  const [countdownRemaining, setCountdownRemaining] = useState<number | null>(null);
  const [hasConsented, setHasConsented] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const hasNotifiedArrivalRef = useRef<boolean>(false);
  const hasAutoStartedRef = useRef<boolean>(false);
  const prevPeerStatusRef = useRef<PeerConnectionStatus>('waiting');

  // Right sidebar tab: 'chat' | 'transcript' | 'notes'
  const [activeTab, setActiveTab] = useState<'chat' | 'transcript' | 'notes'>('chat');

  // Messages & transcript
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messageInput, setMessageInput] = useState('');
  const lastSignalTime = useRef<number>(0);
  const processedSignalKeys = useRef<Set<string>>(new Set());

  // Real-time Speech-to-Text Transcription & LangChain Dialogue Pipeline
  const [transcriptEntries, setTranscriptEntries] = useState<TranscriptEntry[]>([]);
  const [isTranscribing, setIsTranscribing] = useState<boolean>(true);
  const [interimSpeech, setInterimSpeech] = useState<string>('');
  const [speechSupported, setSpeechSupported] = useState<boolean>(true);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const [latestPeerCaption, setLatestPeerCaption] = useState<{ speaker: string; text: string } | null>(null);
  const [manualTranscriptInput, setManualTranscriptInput] = useState<string>('');
  const recognitionRef = useRef<any>(null);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
  const peerCaptionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Doctor clinical notes for the post-visit summary (start empty so unrecorded vitals/actions are never fabricated)
  const [doctorNotes, setDoctorNotes] = useState('');
  const [vitalBP, setVitalBP] = useState('');
  const [vitalPulse, setVitalPulse] = useState('');
  const [vitalTemp, setVitalTemp] = useState('');
  const [prescribedActions, setPrescribedActions] = useState('');
  const [followUpAdvice, setFollowUpAdvice] = useState('');

  // End consultation modal
  const [showEndModal, setShowEndModal] = useState(false);
  const [isEnding, setIsEnding] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);

  // WebRTC refs
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const cameraVideoTrackRef = useRef<MediaStreamTrack | null>(null);
  const makingOffer = useRef<boolean>(false);
  const iceCandidatesQueue = useRef<RTCIceCandidateInit[]>([]);
  const pendingOfferRef = useRef<{ sdp: RTCSessionDescriptionInit; connectionId?: string } | null>(null);
  const localConnectionIdRef = useRef<string>(generateConnectionId());
  const remoteConnectionIdRef = useRef<string | null>(null);
  const offeredToConnIdRef = useRef<string | null>(null);
  const respondedToDoctorConnIdRef = useRef<string | null>(null);
  const pendingOfferTargetRef = useRef<string | null>(null);
  const peerConnectionStatusRef = useRef<PeerConnectionStatus>('waiting');
  const iceRestartAttemptsRef = useRef<number>(0);
  const disconnectGraceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMutedRef = useRef<boolean>(false);
  const isVideoOffRef = useRef<boolean>(false);
  const isScreenSharingRef = useRef<boolean>(false);

  // HTML Video element refs
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const isDoctor = currentUser?.role === 'DOCTOR';

  const peerDisplayName = isDoctor
    ? session?.patientName || 'Patient'
    : session?.doctorName || 'Doctor';

  // Load session & appointment details
  const fetchSession = useCallback(async () => {
    if (!appointmentId) {
      setError('Invalid consultation link: missing appointment ID.');
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const [sess, appt] = await Promise.all([
        consultationsApi.getSession(appointmentId),
        appointmentsApi.get(appointmentId),
      ]);
      setSession(sess);
      setAppointment(appt);
    } catch (err: any) {
      if (err?.status === 401) {
        navigate(`/login?next=${encodeURIComponent(`/consultation/${appointmentId}`)}`, { replace: true });
        return;
      }
      setSession(null);
      setCallActive(false);
      setError(err?.message || 'Unable to open video consultation session.');
    } finally {
      setLoading(false);
    }
  }, [appointmentId, navigate]);

  useEffect(() => {
    hasAutoStartedRef.current = false;
    hasNotifiedArrivalRef.current = false;
    setHasConsented(false);
    setConsentChecked(false);
    setCallActive(false);
    fetchSession();
  }, [fetchSession]);

  // Activate live call, WebRTC, and auto-start only after explicit DR-09 consent
  useEffect(() => {
    if (!hasConsented || !session?.canJoin || session.status === 'COMPLETED') {
      return;
    }
    setCallActive(true);
    if (
      session.status === 'SCHEDULED' &&
      !hasAutoStartedRef.current &&
      appointmentId &&
      (isDoctor || appointment?.status === 'CONFIRMED')
    ) {
      hasAutoStartedRef.current = true;
      consultationsApi.start(appointmentId).then(setSession).catch(() => {
        hasAutoStartedRef.current = false;
      });
    }
  }, [hasConsented, session?.canJoin, session?.status, appointment?.status, appointmentId, isDoctor]);

  // Call duration counter
  useEffect(() => {
    if (!callActive) return;
    const interval = setInterval(() => {
      setSecondsElapsed(prev => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [callActive]);

  // Real-time countdown to the -15 min room unlock window & low-frequency approval poller
  useEffect(() => {
    if (!session || session.status === 'COMPLETED' || session.canJoin) {
      setCountdownRemaining(null);
      return;
    }

    const activateFromFreshSession = (fresh: ConsultationSession) => {
      setSession(fresh);
      if (!fresh.canJoin) return;
      if (!hasNotifiedArrivalRef.current) {
        hasNotifiedArrivalRef.current = true;
        playNotificationChime();
        if ('Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification('PulseCare Consultation Active', {
              body: `Your video consultation with ${fresh.doctorName || 'Doctor'} is now open.`,
              icon: '/favicon.ico',
            });
          } catch {
            // ignore
          }
        }
      }
      if (appointmentId) {
        appointmentsApi.get(appointmentId).then(setAppointment).catch(() => {});
      }
    };

    const calculateRemaining = () => {
      const slotMs = session.slotAt ? new Date(session.slotAt).getTime() : null;
      if (!slotMs) return null;
      // Room unlocks 15 minutes before scheduled slot time
      const unlockMs = slotMs - 15 * 60 * 1000;
      return Math.max(0, Math.floor((unlockMs - Date.now()) / 1000));
    };

    let unlockCheckSent = false;
    setCountdownRemaining(calculateRemaining());

    const timer = setInterval(() => {
      const remaining = calculateRemaining();
      setCountdownRemaining(remaining);

      if (remaining !== null && remaining <= 0 && !unlockCheckSent && appointmentId) {
        unlockCheckSent = true;
        consultationsApi
          .getSession(appointmentId)
          .then(activateFromFreshSession)
          .catch(console.warn);
      }
    }, 1000);

    // Poll backend every 4 seconds for clinician confirmation / early start or window unlock
    const poller = setInterval(() => {
      if (appointmentId) {
        consultationsApi
          .getSession(appointmentId)
          .then(activateFromFreshSession)
          .catch(console.warn);
      }
    }, 4000);

    return () => {
      clearInterval(timer);
      clearInterval(poller);
    };
  }, [session?.canJoin, session?.status, session?.slotAt, appointmentId]);

  const updatePeerStatus = useCallback(
    (next: PeerConnectionStatus | ((prev: PeerConnectionStatus) => PeerConnectionStatus)) => {
      setPeerConnectionStatus(prev => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        peerConnectionStatusRef.current = resolved;
        return resolved;
      });
    },
    []
  );

  const clearRemoteMedia = useCallback(() => {
    setHasRemoteStream(false);
    remoteStreamRef.current = null;
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  }, []);

  const broadcastMediaState = useCallback(
    (muted: boolean, videoOff: boolean, screenSharing: boolean) => {
      if (!appointmentId) return;
      consultationsApi
        .sendSignal(appointmentId, {
          type: 'MEDIA_STATE',
          payload: JSON.stringify({
            isMuted: muted,
            isVideoOff: videoOff,
            isScreenSharing: screenSharing,
          }),
        })
        .catch(console.warn);
    },
    [appointmentId]
  );

  const stopScreenShare = useCallback(
    (restoreCamera: boolean = true) => {
      const activeScreen = screenStreamRef.current;
      if (activeScreen) {
        activeScreen.getTracks().forEach(track => {
          track.onended = null;
          track.stop();
        });
        screenStreamRef.current = null;
      }

      isScreenSharingRef.current = false;
      setIsScreenSharing(false);

      if (restoreCamera) {
        const pc = pcRef.current;
        const camTrack = cameraVideoTrackRef.current;
        if (pc && camTrack && pc.signalingState !== 'closed') {
          const sender =
            pc.getSenders().find(s => s.track?.kind === 'video') ||
            pc.getSenders().find(s => s.track === null);
          if (sender) {
            sender.replaceTrack(camTrack).catch(console.warn);
          }
        }
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
        broadcastMediaState(isMutedRef.current, isVideoOffRef.current, false);
      }
    },
    [broadcastMediaState]
  );

  // Peer joined alert chime (only when ICE/DTLS truly reaches connected state)
  useEffect(() => {
    if (peerConnectionStatus === 'connected' && prevPeerStatusRef.current !== 'connected') {
      playNotificationChime();
    }
    prevPeerStatusRef.current = peerConnectionStatus;
  }, [peerConnectionStatus]);

  const canAcquireMedia = Boolean(hasConsented && session?.canJoin && session?.status !== 'COMPLETED');
  const localUserName = currentUser?.fullName || (isDoctor ? 'Doctor' : 'Patient');
  const localUserRoleLabel = isDoctor ? 'Doctor' : 'Patient';

  // Request browser camera & microphone once the room is joinable (stable across SCHEDULED -> WAITING -> IN_PROGRESS)
  useEffect(() => {
    if (!canAcquireMedia) return;

    let isMounted = true;

    const acquireMedia = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('navigator.mediaDevices.getUserMedia is unavailable');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
        if (!isMounted) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        setLocalStream(stream);
        localStreamRef.current = stream;
        cameraVideoTrackRef.current = stream.getVideoTracks()[0] || null;
      } catch (err) {
        console.warn(
          'Hardware camera/mic not available or permission denied; initializing synthetic fallback stream:',
          err
        );
        if (!isMounted) return;
        const fallback = createFallbackStream(localUserName, localUserRoleLabel);
        setLocalStream(fallback);
        localStreamRef.current = fallback;
        cameraVideoTrackRef.current = fallback.getVideoTracks()[0] || null;
      }
    };

    void acquireMedia();

    return () => {
      isMounted = false;
      stopScreenShare(false);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => track.stop());
        localStreamRef.current = null;
      }
      cameraVideoTrackRef.current = null;
      setLocalStream(null);
    };
  }, [canAcquireMedia, localUserName, localUserRoleLabel, stopScreenShare]);

  // Keep the local <video> element bound even if media finishes before/after tile mount
  useEffect(() => {
    const videoEl = localVideoRef.current;
    const activeStream =
      isScreenSharing && screenStreamRef.current ? screenStreamRef.current : localStream;
    if (videoEl && activeStream && videoEl.srcObject !== activeStream) {
      videoEl.srcObject = activeStream;
    }
  }, [localStream, isScreenSharing, callActive, canAcquireMedia]);

  // Helper to create and dispatch an SDP offer (Doctor initiates)
  const createAndSendOffer = useCallback(
    async (iceRestart: boolean = false, targetConnectionId?: string) => {
      const pc = pcRef.current;
      if (!pc || !appointmentId || pc.signalingState === 'closed' || makingOffer.current) return;
      const targetConn = targetConnectionId || remoteConnectionIdRef.current || undefined;

      try {
        makingOffer.current = true;
        if (iceRestart && pc.signalingState === 'have-local-offer') {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        if (iceRestart && typeof pc.restartIce === 'function') {
          pc.restartIce();
        }
        if (pc.signalingState !== 'stable') {
          return;
        }

        const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
        await pc.setLocalDescription(offer);
        if (pc.localDescription) {
          await consultationsApi.sendSignal(appointmentId, {
            type: 'SDP_OFFER',
            payload: JSON.stringify({
              sdp: pc.localDescription,
              connectionId: localConnectionIdRef.current,
              targetConnectionId: targetConn,
            }),
          });
          updatePeerStatus(prev => (prev === 'connected' ? 'connected' : 'connecting'));
        }
      } catch (err) {
        console.warn('Error creating/sending SDP offer:', err);
      } finally {
        makingOffer.current = false;
      }
    },
    [appointmentId, updatePeerStatus]
  );

  // Helper to process an incoming SDP offer and return an SDP answer
  const handleReceiveOffer = useCallback(
    async (sdp: RTCSessionDescriptionInit, senderConnId?: string) => {
      const pc = pcRef.current;
      if (!pc || !appointmentId || pc.signalingState === 'closed') {
        pendingOfferRef.current = { sdp, connectionId: senderConnId };
        return;
      }
      if (senderConnId) {
        remoteConnectionIdRef.current = senderConnId;
      }

      try {
        if (pc.signalingState !== 'stable') {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));

        // Flush queued candidates
        while (iceCandidatesQueue.current.length > 0) {
          const c = iceCandidatesQueue.current.shift();
          if (c) {
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(console.warn);
          }
        }

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (pc.localDescription) {
          await consultationsApi.sendSignal(appointmentId, {
            type: 'SDP_ANSWER',
            payload: JSON.stringify({
              sdp: pc.localDescription,
              connectionId: localConnectionIdRef.current,
              targetConnectionId: senderConnId || remoteConnectionIdRef.current || undefined,
            }),
          });
        }
        updatePeerStatus(prev => (prev === 'connected' ? 'connected' : 'connecting'));
      } catch (err) {
        console.error('Error handling remote offer:', err);
      }
    },
    [appointmentId, updatePeerStatus]
  );

  // Trigger bounded ICE restart recovery on transient disconnect or failure
  const triggerIceRecovery = useCallback(() => {
    const pc = pcRef.current;
    if (!pc || !appointmentId || pc.signalingState === 'closed') return;
    if (iceRestartAttemptsRef.current >= MAX_ICE_RESTART_ATTEMPTS) {
      setMediaNotice('Connection dropped. Click "Reconnect" to re-establish the call.');
      return;
    }
    iceRestartAttemptsRef.current += 1;
    updatePeerStatus('connecting');
    if (isDoctor) {
      void createAndSendOffer(true, remoteConnectionIdRef.current || undefined);
    } else {
      consultationsApi
        .sendSignal(appointmentId, {
          type: 'PEER_READY',
          payload: JSON.stringify({
            role: 'PATIENT',
            connectionId: localConnectionIdRef.current,
            targetConnectionId: remoteConnectionIdRef.current || undefined,
            restartIce: true,
          }),
        })
        .catch(console.warn);
    }
  }, [appointmentId, isDoctor, createAndSendOffer, updatePeerStatus]);

  const handleManualReconnect = useCallback(() => {
    iceRestartAttemptsRef.current = 0;
    iceCandidatesQueue.current = [];
    pendingOfferRef.current = null;
    offeredToConnIdRef.current = null;
    setMediaNotice(null);
    clearRemoteMedia();
    updatePeerStatus('connecting');
    if (isDoctor) {
      pendingOfferTargetRef.current = remoteConnectionIdRef.current;
    } else {
      respondedToDoctorConnIdRef.current = null;
    }
    setRtcRestartSeq(n => n + 1);
  }, [clearRemoteMedia, isDoctor, updatePeerStatus]);

  // WebRTC PeerConnection initialization (waits for initial signal drain to prevent stale replay)
  useEffect(() => {
    if (!appointmentId || !callActive || !localStream || !signalsBootstrapped) return;

    const connId = generateConnectionId();
    localConnectionIdRef.current = connId;
    offeredToConnIdRef.current = null;

    const pc = new RTCPeerConnection(buildRtcConfiguration());
    pcRef.current = pc;

    // Add local audio tracks and current video track (screen share if active, else camera)
    localStream.getAudioTracks().forEach(track => {
      pc.addTrack(track, localStream);
    });
    const activeScreenTrack = screenStreamRef.current?.getVideoTracks()[0];
    const activeVideoTrack =
      isScreenSharingRef.current && activeScreenTrack
        ? activeScreenTrack
        : localStream.getVideoTracks()[0];
    if (activeVideoTrack) {
      const videoStreamOwner =
        isScreenSharingRef.current && screenStreamRef.current ? screenStreamRef.current : localStream;
      pc.addTrack(activeVideoTrack, videoStreamOwner);
    }

    // Handle track arrival from remote peer
    pc.ontrack = (event: RTCTrackEvent) => {
      let stream = event.streams && event.streams[0];
      if (!stream) {
        if (!remoteStreamRef.current) {
          remoteStreamRef.current = new MediaStream();
        }
        remoteStreamRef.current.addTrack(event.track);
        stream = remoteStreamRef.current;
      } else {
        remoteStreamRef.current = stream;
      }

      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = stream;
        remoteVideoRef.current.play().catch(e => console.warn('remoteVideo play error:', e));
      }
      setHasRemoteStream(true);
    };

    // Handle ICE candidates generated locally
    pc.onicecandidate = (event: RTCPeerConnectionIceEvent) => {
      if (event.candidate && appointmentId) {
        consultationsApi
          .sendSignal(appointmentId, {
            type: 'ICE_CANDIDATE',
            payload: JSON.stringify({
              candidate: event.candidate.toJSON(),
              connectionId: connId,
              targetConnectionId: remoteConnectionIdRef.current || undefined,
            }),
          })
          .catch(console.warn);
      }
    };

    const scheduleDisconnectRecovery = () => {
      if (disconnectGraceTimerRef.current !== null) return;
      disconnectGraceTimerRef.current = setTimeout(() => {
        disconnectGraceTimerRef.current = null;
        if (pcRef.current !== pc) return;
        if (
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed' ||
          pc.iceConnectionState === 'disconnected' ||
          pc.iceConnectionState === 'failed'
        ) {
          clearRemoteMedia();
          triggerIceRecovery();
        }
      }, 3000);
    };

    const markIceConnected = () => {
      if (disconnectGraceTimerRef.current !== null) {
        clearTimeout(disconnectGraceTimerRef.current);
        disconnectGraceTimerRef.current = null;
      }
      iceRestartAttemptsRef.current = 0;
      setMediaNotice(null);
      updatePeerStatus('connected');
    };

    // Monitor actual DTLS / ICE connection states
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'connected') {
        markIceConnected();
      } else if (state === 'connecting') {
        updatePeerStatus(prev => (prev === 'connected' ? 'connected' : 'connecting'));
      } else if (state === 'disconnected') {
        updatePeerStatus('disconnected');
        scheduleDisconnectRecovery();
      } else if (state === 'failed') {
        if (disconnectGraceTimerRef.current !== null) {
          clearTimeout(disconnectGraceTimerRef.current);
          disconnectGraceTimerRef.current = null;
        }
        updatePeerStatus('failed');
        clearRemoteMedia();
        triggerIceRecovery();
      }
    };

    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      if (state === 'connected' || state === 'completed') {
        markIceConnected();
      } else if (state === 'disconnected') {
        updatePeerStatus('disconnected');
        scheduleDisconnectRecovery();
      } else if (state === 'failed') {
        if (disconnectGraceTimerRef.current !== null) {
          clearTimeout(disconnectGraceTimerRef.current);
          disconnectGraceTimerRef.current = null;
        }
        updatePeerStatus('failed');
        clearRemoteMedia();
        triggerIceRecovery();
      }
    };

    // Process pending offer if one arrived while acquiring media/rebuilding;
    // otherwise if doctor already knows a target peer from reconnect, offer immediately.
    if (pendingOfferRef.current) {
      const pending = pendingOfferRef.current;
      pendingOfferRef.current = null;
      void handleReceiveOffer(pending.sdp, pending.connectionId);
    } else if (isDoctor && pendingOfferTargetRef.current) {
      const target = pendingOfferTargetRef.current;
      pendingOfferTargetRef.current = null;
      offeredToConnIdRef.current = target;
      void createAndSendOffer(false, target);
    }

    // Broadcast PEER_READY and current media state for the new connection instance
    consultationsApi
      .sendSignal(appointmentId, {
        type: 'PEER_READY',
        payload: JSON.stringify({
          role: isDoctor ? 'DOCTOR' : 'PATIENT',
          connectionId: connId,
        }),
      })
      .catch(console.warn);
    broadcastMediaState(isMutedRef.current, isVideoOffRef.current, isScreenSharingRef.current);

    return () => {
      if (disconnectGraceTimerRef.current !== null) {
        clearTimeout(disconnectGraceTimerRef.current);
        disconnectGraceTimerRef.current = null;
      }
      pc.close();
      if (pcRef.current === pc) {
        pcRef.current = null;
      }
    };
  }, [
    appointmentId,
    callActive,
    localStream,
    signalsBootstrapped,
    rtcRestartSeq,
    isDoctor,
    createAndSendOffer,
    handleReceiveOffer,
    clearRemoteMedia,
    triggerIceRecovery,
    updatePeerStatus,
    broadcastMediaState,
  ]);

  // Periodic PEER_READY heartbeat only while waiting for peer discovery
  useEffect(() => {
    if (
      !appointmentId ||
      !callActive ||
      !localStream ||
      !signalsBootstrapped ||
      peerConnectionStatus !== 'waiting'
    ) {
      return;
    }
    const interval = setInterval(() => {
      consultationsApi
        .sendSignal(appointmentId, {
          type: 'PEER_READY',
          payload: JSON.stringify({
            role: isDoctor ? 'DOCTOR' : 'PATIENT',
            connectionId: localConnectionIdRef.current,
          }),
        })
        .catch(console.warn);
    }, 2500);
    return () => clearInterval(interval);
  }, [appointmentId, callActive, localStream, signalsBootstrapped, peerConnectionStatus, isDoctor]);

  // Ensure remote video element has the active remote stream attached
  useEffect(() => {
    if (hasRemoteStream && remoteStreamRef.current && remoteVideoRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
      remoteVideoRef.current.play().catch(e => console.warn('remoteVideo play error:', e));
    }
  }, [hasRemoteStream]);

  // Signaling bus polling loop (stable interval; does not tear down on peerConnectionStatus transitions)
  useEffect(() => {
    if (!appointmentId || !callActive) {
      setSignalsBootstrapped(false);
      return;
    }

    let isMounted = true;
    let isPolling = false;
    let bootstrapped = false;
    setSignalsBootstrapped(false);

    const ingestDialogueSignal = (sig: ConsultationSignalMessage, showCaption: boolean) => {
      const sigTs = typeof sig.timestamp === 'number' && sig.timestamp > 0 ? sig.timestamp : Date.now();
      const ownUserId = currentUser?.id;

      if (sig.type === 'CHAT') {
        try {
          const parsed = JSON.parse(sig.payload) as {
            id?: string;
            sender?: string;
            text?: string;
            timestampMs?: number;
          };
          const tsMs = typeof parsed.timestampMs === 'number' ? parsed.timestampMs : sigTs;
          const msgId = parsed.id || `chat_${sig.senderId}_${sig.timestamp}`;
          const isSelf = Boolean(
            (sig.senderId && ownUserId && sig.senderId === ownUserId) ||
              (!sig.senderId && sig.senderRole === (isDoctor ? 'DOCTOR' : 'PATIENT'))
          );
          const nextMsg: ChatMessage = {
            id: msgId,
            sender: parsed.sender || 'Peer',
            senderId: sig.senderId,
            senderRole: sig.senderRole || 'USER',
            text: parsed.text || '',
            time: new Date(tsMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            timestampMs: tsMs,
            isSelf,
          };
          setMessages(prev =>
            prev.some(m => m.id === msgId)
              ? prev
              : [...prev, nextMsg].sort((a, b) => a.timestampMs - b.timestampMs)
          );
        } catch {
          const fallbackId = `chat_${sig.senderId}_${sig.timestamp}`;
          const isSelf = Boolean(sig.senderId && ownUserId && sig.senderId === ownUserId);
          setMessages(prev =>
            prev.some(m => m.id === fallbackId)
              ? prev
              : [
                  ...prev,
                  {
                    id: fallbackId,
                    sender: sig.senderRole || 'Peer',
                    senderId: sig.senderId,
                    senderRole: sig.senderRole || 'USER',
                    text: sig.payload,
                    time: new Date(sigTs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                    timestampMs: sigTs,
                    isSelf,
                  },
                ].sort((a, b) => a.timestampMs - b.timestampMs)
          );
        }
        return;
      }

      if (sig.type === 'TRANSCRIPT_CHUNK') {
        try {
          const chunk = JSON.parse(sig.payload) as TranscriptEntry;
          if (chunk && chunk.text) {
            const tsMs = typeof chunk.timestampMs === 'number' ? chunk.timestampMs : sigTs;
            const entryId = chunk.id || `tr_${sig.senderId}_${sig.timestamp}`;
            const normalized: TranscriptEntry = {
              ...chunk,
              id: entryId,
              timestampMs: tsMs,
            };
            // Deduplicate strictly by unique entry ID so repeated short replies ("Yes", "Okay") stay intact
            setTranscriptEntries(prev =>
              prev.some(p => p.id === entryId)
                ? prev
                : [...prev, normalized].sort((a, b) => (a.timestampMs ?? 0) - (b.timestampMs ?? 0))
            );
            const isFromSelf = Boolean(sig.senderId && ownUserId && sig.senderId === ownUserId);
            if (showCaption && !isFromSelf) {
              if (peerCaptionTimerRef.current !== null) {
                clearTimeout(peerCaptionTimerRef.current);
              }
              setLatestPeerCaption({ speaker: chunk.speaker, text: chunk.text });
              peerCaptionTimerRef.current = setTimeout(() => {
                setLatestPeerCaption(null);
                peerCaptionTimerRef.current = null;
              }, 4500);
            }
          }
        } catch (err) {
          console.warn('Error parsing incoming TRANSCRIPT_CHUNK:', err);
        }
      }
    };

    const poll = async () => {
      if (isPolling || !isMounted) return;
      isPolling = true;
      const isInitialDrain = !bootstrapped;

      try {
        if (isInitialDrain) {
          const durableHistory = await consultationsApi
            .getDialogue(appointmentId)
            .catch(() => [] as ConsultationSignalMessage[]);
          if (!isMounted) return;
          for (const histSig of durableHistory) {
            const histKey = `${histSig.type}_${histSig.senderId}_${histSig.timestamp}_${histSig.payload}`;
            processedSignalKeys.current.add(histKey);
            if (histSig.timestamp > lastSignalTime.current) {
              lastSignalTime.current = histSig.timestamp;
            }
            ingestDialogueSignal(histSig, false);
          }
        }

        const signals = await consultationsApi.pollSignals(
          appointmentId,
          lastSignalTime.current
        );
        if (!isMounted) return;

        if (signals && signals.length > 0) {
          for (const sig of signals) {
            const sigKey = `${sig.type}_${sig.senderId}_${sig.timestamp}_${sig.payload}`;
            if (processedSignalKeys.current.has(sigKey)) {
              continue;
            }
            processedSignalKeys.current.add(sigKey);

            if (sig.timestamp > lastSignalTime.current) {
              lastSignalTime.current = sig.timestamp;
            }

            // On initial mount/reload, skip stale WebRTC negotiation messages so dead SDP/ICE
            // signals from an earlier tab are never applied to a fresh RTCPeerConnection.
            if (
              isInitialDrain &&
              (sig.type === 'PEER_READY' ||
                sig.type === 'SDP_OFFER' ||
                sig.type === 'SDP_ANSWER' ||
                sig.type === 'ICE_CANDIDATE')
            ) {
              continue;
            }

            const pc = pcRef.current;

            switch (sig.type) {
              case 'PEER_READY': {
                let parsed: {
                  role?: string;
                  connectionId?: string;
                  targetConnectionId?: string;
                  restartIce?: boolean;
                } = {};
                try {
                  parsed = JSON.parse(sig.payload);
                } catch {
                  parsed = {};
                }

                if (parsed.targetConnectionId && parsed.targetConnectionId !== localConnectionIdRef.current) {
                  break;
                }

                const incomingConnId = parsed.connectionId;
                const prevRemoteConnId = remoteConnectionIdRef.current;
                const peerReloaded = Boolean(
                  incomingConnId && prevRemoteConnId && incomingConnId !== prevRemoteConnId
                );

                if (incomingConnId) {
                  remoteConnectionIdRef.current = incomingConnId;
                }

                updatePeerStatus(prev => (prev === 'connected' ? 'connected' : 'connecting'));

                if (peerReloaded) {
                  iceCandidatesQueue.current = [];
                  pendingOfferRef.current = null;
                  offeredToConnIdRef.current = null;
                  iceRestartAttemptsRef.current = 0;
                  clearRemoteMedia();
                  if (isDoctor) {
                    pendingOfferTargetRef.current = incomingConnId || null;
                  } else {
                    respondedToDoctorConnIdRef.current = incomingConnId || null;
                  }
                  setRtcRestartSeq(n => n + 1);
                  break;
                }

                if (isDoctor) {
                  if (parsed.restartIce) {
                    void createAndSendOffer(true, incomingConnId || remoteConnectionIdRef.current || undefined);
                  } else if (!incomingConnId || offeredToConnIdRef.current !== incomingConnId) {
                    if (incomingConnId) {
                      offeredToConnIdRef.current = incomingConnId;
                    }
                    void createAndSendOffer(false, incomingConnId || undefined);
                  }
                } else if (
                  incomingConnId &&
                  (respondedToDoctorConnIdRef.current !== incomingConnId || parsed.restartIce)
                ) {
                  respondedToDoctorConnIdRef.current = incomingConnId;
                  consultationsApi
                    .sendSignal(appointmentId, {
                      type: 'PEER_READY',
                      payload: JSON.stringify({
                        role: 'PATIENT',
                        connectionId: localConnectionIdRef.current,
                        targetConnectionId: incomingConnId,
                      }),
                    })
                    .catch(console.warn);
                }
                break;
              }

              case 'SDP_OFFER': {
                try {
                  const parsed = JSON.parse(sig.payload) as {
                    sdp: RTCSessionDescriptionInit;
                    connectionId?: string;
                    targetConnectionId?: string;
                  };
                  if (parsed.targetConnectionId && parsed.targetConnectionId !== localConnectionIdRef.current) {
                    break;
                  }
                  const senderConnId = parsed.connectionId;
                  const prevRemoteConnId = remoteConnectionIdRef.current;
                  if (senderConnId && prevRemoteConnId && senderConnId !== prevRemoteConnId) {
                    remoteConnectionIdRef.current = senderConnId;
                    iceCandidatesQueue.current = [];
                    pendingOfferRef.current = { sdp: parsed.sdp, connectionId: senderConnId };
                    clearRemoteMedia();
                    setRtcRestartSeq(n => n + 1);
                    break;
                  }
                  await handleReceiveOffer(parsed.sdp, senderConnId);
                } catch (err) {
                  console.error('Error handling SDP_OFFER:', err);
                }
                break;
              }

              case 'SDP_ANSWER': {
                if (!pc) break;
                try {
                  const parsed = JSON.parse(sig.payload) as {
                    sdp: RTCSessionDescriptionInit;
                    connectionId?: string;
                    targetConnectionId?: string;
                  };
                  if (parsed.targetConnectionId && parsed.targetConnectionId !== localConnectionIdRef.current) {
                    break;
                  }
                  if (
                    parsed.connectionId &&
                    remoteConnectionIdRef.current &&
                    parsed.connectionId !== remoteConnectionIdRef.current
                  ) {
                    break;
                  }
                  if (pc.signalingState === 'have-local-offer') {
                    await pc.setRemoteDescription(new RTCSessionDescription(parsed.sdp));

                    // Process buffered ICE candidates
                    while (iceCandidatesQueue.current.length > 0) {
                      const candidate = iceCandidatesQueue.current.shift();
                      if (candidate) {
                        await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(console.warn);
                      }
                    }
                    updatePeerStatus(prev => (prev === 'connected' ? 'connected' : 'connecting'));
                  }
                } catch (err) {
                  console.error('Error handling SDP_ANSWER:', err);
                }
                break;
              }

              case 'ICE_CANDIDATE': {
                try {
                  const parsed = JSON.parse(sig.payload) as {
                    candidate?: RTCIceCandidateInit;
                    connectionId?: string;
                    targetConnectionId?: string;
                  };
                  if (parsed.targetConnectionId && parsed.targetConnectionId !== localConnectionIdRef.current) {
                    break;
                  }
                  if (
                    parsed.connectionId &&
                    remoteConnectionIdRef.current &&
                    parsed.connectionId !== remoteConnectionIdRef.current
                  ) {
                    break;
                  }
                  if (parsed.candidate) {
                    if (pc && pc.remoteDescription && pc.remoteDescription.type) {
                      await pc.addIceCandidate(new RTCIceCandidate(parsed.candidate)).catch(console.warn);
                    } else {
                      iceCandidatesQueue.current.push(parsed.candidate);
                    }
                  }
                } catch (err) {
                  console.warn('Error adding ICE candidate:', err);
                }
                break;
              }

              case 'MEDIA_STATE': {
                try {
                  const state = JSON.parse(sig.payload);
                  setPeerIsMuted(!!state.isMuted);
                  setPeerIsVideoOff(!!state.isVideoOff);
                  setPeerIsScreenSharing(!!state.isScreenSharing);
                } catch {
                  // Fallback
                }
                break;
              }

              case 'CHAT': {
                ingestDialogueSignal(sig, false);
                break;
              }

              case 'TRANSCRIPT_CHUNK': {
                ingestDialogueSignal(sig, !isInitialDrain);
                break;
              }

              case 'END_CALL': {
                // Peer ended consultation; clean up media tracks/connections and show post-visit summary
                consultationsApi
                  .getSession(appointmentId)
                  .then(sess => {
                    stopScreenShare(false);
                    if (localStreamRef.current) {
                      localStreamRef.current.getTracks().forEach(t => t.stop());
                    }
                    if (pcRef.current) {
                      pcRef.current.close();
                      pcRef.current = null;
                    }
                    setSession(sess);
                    setCallActive(false);
                  })
                  .catch(console.warn);
                break;
              }

              default:
                break;
            }
          }
        }

        if (isInitialDrain && isMounted) {
          bootstrapped = true;
          setSignalsBootstrapped(true);
        }
      } catch {
        // Tolerated transient polling network drop; initial drain retries on next interval
      } finally {
        isPolling = false;
      }
    };

    void poll();
    const interval = setInterval(() => {
      void poll();
    }, 800);
    return () => {
      isMounted = false;
      clearInterval(interval);
      if (peerCaptionTimerRef.current !== null) {
        clearTimeout(peerCaptionTimerRef.current);
        peerCaptionTimerRef.current = null;
      }
    };
  }, [
    appointmentId,
    callActive,
    isDoctor,
    currentUser?.id,
    createAndSendOffer,
    handleReceiveOffer,
    stopScreenShare,
    updatePeerStatus,
    clearRemoteMedia,
  ]);

  // Scroll chat to bottom
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Auto-scroll transcript container on new entries or interim text
  useEffect(() => {
    if (transcriptScrollRef.current) {
      transcriptScrollRef.current.scrollTop = transcriptScrollRef.current.scrollHeight;
    }
  }, [transcriptEntries, interimSpeech]);

  // Real-time Speech-to-Text Transcription via Web Speech API (with fatal-error loop guard)
  useEffect(() => {
    const SpeechRecognitionClass =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRecognitionClass) {
      setSpeechSupported(false);
      return;
    }

    if (!callActive || isMuted || !isTranscribing) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      return;
    }

    let recognition: any = null;
    let isStopped = false;
    let fatalSpeechError = false;
    let consecutiveErrorCount = 0;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    setSpeechNotice(null);

    try {
      recognition = new SpeechRecognitionClass();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = navigator.language || 'en-US';

      recognition.onresult = (event: any) => {
        consecutiveErrorCount = 0;
        setSpeechNotice(null);
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const res = event.results[i];
          const text = res[0].transcript;
          if (res.isFinal) {
            const cleanText = text.trim();
            if (cleanText) {
              const speakerName = currentUser?.fullName || (isDoctor ? 'Doctor' : 'Patient');
              const role = isDoctor ? 'DOCTOR' : 'PATIENT';
              const nowMs = Date.now();
              const timeStr = new Date(nowMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              const newEntry: TranscriptEntry = {
                id: `tr_${generateConnectionId()}`,
                speaker: speakerName,
                senderRole: role,
                text: cleanText,
                time: timeStr,
                timestampMs: nowMs,
                isSpeech: true,
              };

              setTranscriptEntries(prev => [...prev, newEntry]);
              setInterimSpeech('');

              // Send to peer and durable dialogue log
              if (appointmentId) {
                consultationsApi
                  .sendSignal(appointmentId, {
                    type: 'TRANSCRIPT_CHUNK',
                    payload: JSON.stringify(newEntry),
                  })
                  .catch(console.warn);
              }
            }
          } else {
            interim += text;
          }
        }
        setInterimSpeech(interim);
      };

      recognition.onerror = (e: any) => {
        const errCode = e?.error;
        if (errCode === 'no-speech') {
          return;
        }
        console.warn('SpeechRecognition notice:', errCode);

        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          fatalSpeechError = true;
          setSpeechNotice('Microphone permission for speech-to-text was denied.');
          setIsTranscribing(false);
          return;
        }
        if (errCode === 'audio-capture') {
          fatalSpeechError = true;
          setSpeechNotice('No active microphone detected for live speech-to-text.');
          setIsTranscribing(false);
          return;
        }
        if (errCode === 'network' || errCode === 'language-not-supported') {
          fatalSpeechError = true;
          setSpeechNotice(`Speech recognition unavailable (${errCode}). Use manual transcript or chat.`);
          return;
        }

        consecutiveErrorCount += 1;
        if (consecutiveErrorCount >= 3) {
          fatalSpeechError = true;
          setSpeechNotice('Speech recognition stopped after repeated errors. You can resume or type lines below.');
        }
      };

      recognition.onend = () => {
        if (!isStopped && !fatalSpeechError && callActive && !isMuted && isTranscribing) {
          restartTimer = setTimeout(() => {
            restartTimer = null;
            if (!isStopped && !fatalSpeechError) {
              try {
                recognition.start();
              } catch {
                fatalSpeechError = true;
              }
            }
          }, 300);
        }
      };

      recognition.start();
      recognitionRef.current = recognition;
    } catch (err) {
      console.warn('Speech recognition start skipped or blocked:', err);
    }

    return () => {
      isStopped = true;
      if (restartTimer !== null) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      if (recognition) {
        try {
          recognition.stop();
        } catch {}
      }
    };
  }, [callActive, isMuted, isTranscribing, currentUser, isDoctor, appointmentId]);

  // Quick or manual transcript entry submission (for test environments or mic-free devices)
  const handleAddTranscriptEntry = (spokenText?: string) => {
    const text = (spokenText || manualTranscriptInput).trim();
    if (!text || !appointmentId) return;

    const speakerName = currentUser?.fullName || (isDoctor ? 'Doctor' : 'Patient');
    const role = isDoctor ? 'DOCTOR' : 'PATIENT';
    const nowMs = Date.now();
    const timeStr = new Date(nowMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const newEntry: TranscriptEntry = {
      id: `tr_${generateConnectionId()}`,
      speaker: speakerName,
      senderRole: role,
      text,
      time: timeStr,
      timestampMs: nowMs,
      isSpeech: true,
    };

    setTranscriptEntries(prev => [...prev, newEntry]);
    if (!spokenText) setManualTranscriptInput('');

    consultationsApi
      .sendSignal(appointmentId, {
        type: 'TRANSCRIPT_CHUNK',
        payload: JSON.stringify(newEntry),
      })
      .catch(console.warn);
  };

  // Media toggle handlers
  const toggleMute = () => {
    if (localStreamRef.current) {
      const nextState = !isMuted;
      localStreamRef.current.getAudioTracks().forEach(track => {
        track.enabled = !nextState;
      });
      isMutedRef.current = nextState;
      setIsMuted(nextState);
      broadcastMediaState(nextState, isVideoOffRef.current, isScreenSharingRef.current);
    }
  };

  const toggleVideo = () => {
    if (localStreamRef.current) {
      const nextState = !isVideoOff;
      localStreamRef.current.getVideoTracks().forEach(track => {
        track.enabled = !nextState;
      });
      isVideoOffRef.current = nextState;
      setIsVideoOff(nextState);
      broadcastMediaState(isMutedRef.current, nextState, isScreenSharingRef.current);
    }
  };

  const toggleRemoteAudio = () => {
    if (remoteVideoRef.current) {
      const nextMuted = !isRemoteAudioMuted;
      remoteVideoRef.current.muted = nextMuted;
      setIsRemoteAudioMuted(nextMuted);
    }
  };

  const toggleScreenShare = async () => {
    if (isScreenSharingRef.current) {
      stopScreenShare(true);
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      setMediaNotice('Screen sharing is not supported in this browser.');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) {
        displayStream.getTracks().forEach(t => t.stop());
        return;
      }

      screenStreamRef.current = displayStream;

      const pc = pcRef.current;
      if (pc && pc.signalingState !== 'closed') {
        const sender =
          pc.getSenders().find(s => s.track?.kind === 'video') ||
          pc.getTransceivers().find(t => t.receiver.track?.kind === 'video')?.sender;
        if (sender) {
          sender.replaceTrack(screenTrack).catch(console.warn);
        }
      }

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = displayStream;
      }

      isScreenSharingRef.current = true;
      setIsScreenSharing(true);
      setMediaNotice(null);
      broadcastMediaState(isMutedRef.current, isVideoOffRef.current, true);

      screenTrack.onended = () => {
        stopScreenShare(true);
      };
    } catch (err: any) {
      if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') {
        setMediaNotice('Unable to start screen sharing on this device.');
      }
      console.warn('Screen share cancelled or not allowed:', err);
    }
  };

  // Start consultation explicitly (used by doctor to open/confirm early)
  const handleStartConsultation = async () => {
    if (!appointmentId) return;
    try {
      hasAutoStartedRef.current = true;
      const [updated, freshAppt] = await Promise.all([
        consultationsApi.start(appointmentId),
        appointmentsApi.get(appointmentId).catch(() => null),
      ]);
      if (freshAppt) setAppointment(freshAppt);
      setSession(updated);
      if (updated.canJoin && hasConsented) {
        setCallActive(true);
      }
    } catch (err: any) {
      hasAutoStartedRef.current = false;
      setMediaNotice(err?.message || 'Failed to start consultation');
    }
  };

  // Send in-call chat message
  const handleSendMessage = async (textToSend?: string) => {
    const text = textToSend || messageInput;
    if (!text.trim() || !appointmentId) return;

    const nowMs = Date.now();
    const newMsg: ChatMessage = {
      id: `msg_${generateConnectionId()}`,
      sender: currentUser?.fullName || (isDoctor ? 'Doctor' : 'Patient'),
      senderId: currentUser?.id,
      senderRole: currentUser?.role || (isDoctor ? 'DOCTOR' : 'PATIENT'),
      text: text.trim(),
      time: new Date(nowMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      timestampMs: nowMs,
      isSelf: true,
    };

    setMessages(prev => [...prev, newMsg]);
    if (!textToSend) setMessageInput('');

    try {
      await consultationsApi.sendSignal(appointmentId, {
        type: 'CHAT',
        payload: JSON.stringify({
          id: newMsg.id,
          sender: newMsg.sender,
          text: newMsg.text,
          timestampMs: newMsg.timestampMs,
        }),
      });
    } catch (e) {
      console.warn('Signal send drop:', e);
    }
  };

  // Quick clinical prompts
  const quickPrompts = isDoctor
    ? [
        'How long have you experienced these symptoms?',
        'Any shortness of breath or chest discomfort?',
        'Have you taken over-the-counter fever medicine?',
        'I am signing and issuing your digital prescription now.',
      ]
    : [
        'Symptoms started 2 days ago and worsen at night.',
        'Pain is around 6 out of 10.',
        'No chest tightness, just mild fever and cough.',
        'Thank you Doctor, I will pick up the prescription.',
      ];

  // Patient leaves the call without concluding the clinical session or submitting doctor notes
  const handleLeaveCall = () => {
    stopScreenShare(false);
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(t => t.stop());
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setCallActive(false);
    navigate(appointmentId ? `/appointments/${appointmentId}` : '/appointments');
  };

  // End consultation and generate structured post-visit summary (Doctor only)
  const handleEndConsultation = async () => {
    if (!appointmentId || !isDoctor) return;
    setIsEnding(true);
    setEndError(null);

    // Merge speech transcript entries and typed chat messages chronologically by timestampMs
    const allDialogue: Array<{ timestampMs: number; time: string; speaker: string; role: string; text: string }> = [];

    transcriptEntries.forEach(item => {
      allDialogue.push({
        timestampMs: item.timestampMs ?? 0,
        time: item.time,
        speaker: item.speaker,
        role: item.senderRole,
        text: item.text,
      });
    });

    messages.forEach(msg => {
      const msgTs = msg.timestampMs ?? 0;
      const duplicateNearSpeech = allDialogue.some(
        d =>
          d.role === msg.senderRole &&
          d.text.trim().toLowerCase() === msg.text.trim().toLowerCase() &&
          Math.abs(d.timestampMs - msgTs) <= 2000
      );
      if (!duplicateNearSpeech) {
        allDialogue.push({
          timestampMs: msgTs,
          time: msg.time,
          speaker: msg.sender,
          role: msg.senderRole,
          text: msg.text,
        });
      }
    });

    allDialogue.sort((a, b) => a.timestampMs - b.timestampMs);
    const transcriptText = allDialogue.map(d => `[${d.time}] ${d.speaker} (${d.role}): ${d.text}`).join('\n');

    // Only submit vitals actually entered by the clinician; never fabricate default vitals or synthetic dialogue
    const recordedVitals = [
      vitalBP.trim() ? `Blood Pressure: ${vitalBP.trim()}` : '',
      vitalPulse.trim() ? `Pulse: ${vitalPulse.trim()}` : '',
      vitalTemp.trim() ? `Temp: ${vitalTemp.trim()}` : '',
    ].filter(Boolean);
    const observationsText =
      recordedVitals.length > 0 ? `Vitals recorded: ${recordedVitals.join(', ')}.` : '';

    try {
      const updatedSession = await consultationsApi.end(appointmentId, {
        transcript: transcriptText,
        doctorNotes: doctorNotes.trim(),
        observations: observationsText,
        prescribedActions: prescribedActions.trim(),
        followUp: followUpAdvice.trim(),
      });

      // Stop all local camera/mic and screen share tracks cleanly
      stopScreenShare(false);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(t => t.stop());
      }
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }

      setSession(updatedSession);
      setCallActive(false);
      setShowEndModal(false);
      setIsEnding(false);

      if (isDoctor) {
        navigate('/doctor');
      } else {
        navigate(`/appointments/${appointmentId}`);
      }
    } catch (err: any) {
      setEndError(err?.message || 'Failed to conclude consultation and save summary. Please try again.');
      setIsEnding(false);
    }
  };

  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <div
        style={{
          minHeight: '80vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '12px',
          color: '#0f766e',
        }}
      >
        <Loader2 size={32} className="animate-spin" />
        <div style={{ fontSize: '15px', fontWeight: 600 }}>Connecting to PulseCare Telehealth room…</div>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div style={{ maxWidth: '560px', margin: '60px auto', padding: '0 20px', textAlign: 'center' }}>
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '24px',
            padding: '36px',
            border: '1px solid rgba(15, 23, 42, 0.09)',
            boxShadow: '0 8px 30px rgba(15,118,110,0.06)',
          }}
        >
          <AlertCircle size={44} color="#dc2626" style={{ margin: '0 auto 16px' }} />
          <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#0b3f3a', marginBottom: '8px' }}>
            Cannot Join Room
          </h2>
          <p style={{ fontSize: '14px', color: '#52736d', lineHeight: 1.6, marginBottom: '24px' }}>
            {error || 'Unable to open video session.'}
          </p>
          <button
            onClick={() => {
              if (window.history.length > 1) navigate(-1);
              else navigate(isDoctor ? '/doctor' : '/appointments');
            }}
            className="btn btn-secondary hover-lift"
          >
            Go Back
          </button>
        </div>
      </div>
    );
  }

  // Pre-activation waiting room (if patient arrives before scheduled window and doctor hasn't started yet)
  if (!session.canJoin && session.status !== 'COMPLETED') {
    return (
      <div style={{ maxWidth: '600px', margin: '60px auto', padding: '0 20px', textAlign: 'center' }}>
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '24px',
            padding: '40px',
            border: '1px solid rgba(15, 23, 42, 0.09)',
            boxShadow: '0 8px 30px rgba(15,118,110,0.06)',
          }}
        >
          <div
            style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              backgroundColor: '#eaf6f2',
              color: '#0f766e',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 20px',
            }}
          >
            <Clock size={32} />
          </div>

          <span
            className="badge-morph"
            style={{
              padding: '4px 12px',
              borderRadius: '9999px',
              fontSize: '12px',
              fontWeight: 700,
              color: '#0f766e',
              backgroundColor: '#eaf6f2',
              marginBottom: '16px',
              display: 'inline-block',
            }}
          >
            {appointment?.status === 'BOOKED' ? 'AWAITING CLINICIAN CONFIRMATION' : 'SCHEDULED CONSULTATION'}
          </span>

          <h1 style={{ fontSize: '24px', fontWeight: 700, color: '#0b3f3a', marginBottom: '10px' }}>
            {appointment?.status === 'BOOKED' ? 'Waiting for Doctor Approval' : 'Consultation Room Opens Soon'}
          </h1>
          <p style={{ fontSize: '14px', color: '#52736d', lineHeight: 1.6, marginBottom: '20px' }}>
            {session.joinMessage}
          </p>

          {countdownRemaining !== null && countdownRemaining > 0 && (
            <div
              style={{
                background: '#0f766e',
                color: '#ffffff',
                borderRadius: '18px',
                padding: '24px 20px',
                marginBottom: '24px',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  fontSize: '13px',
                  fontWeight: 500,
                  opacity: 0.88,
                  marginBottom: '10px',
                  letterSpacing: 0,
                }}
              >
                <Clock size={14} strokeWidth={1.75} />
                <span>Room unlocks in</span>
              </div>
              <div
                style={{
                  fontSize: '40px',
                  fontWeight: 600,
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1,
                  letterSpacing: '-0.015em',
                }}
              >
                {(() => {
                  const hrs = Math.floor(countdownRemaining / 3600);
                  const mins = Math.floor((countdownRemaining % 3600) / 60);
                  const secs = countdownRemaining % 60;
                  if (hrs > 0) {
                    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
                  }
                  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
                })()}
              </div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12px',
                  marginTop: '16px',
                  opacity: 0.85,
                }}
              >
                <Radio size={13} color="#a7f3d0" strokeWidth={1.75} />
                <span>
                  {appointment?.status === 'BOOKED'
                    ? 'Waiting for the doctor to confirm. We’ll chime when the room opens.'
                    : 'Opens 15 minutes before your slot. We’ll chime when it’s ready.'}
                </span>
              </div>
            </div>
          )}

          <div
            style={{
              padding: '16px 20px',
              borderRadius: '16px',
              backgroundColor: '#f5faf8',
              border: '1px solid rgba(15, 23, 42, 0.09)',
              textAlign: 'left',
              marginBottom: '28px',
              fontSize: '13px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span style={{ color: '#52736d' }}>Doctor:</span>
              <strong style={{ color: '#0b3f3a' }}>{session.doctorName}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span style={{ color: '#52736d' }}>Patient:</span>
              <strong style={{ color: '#0b3f3a' }}>{session.patientName}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span style={{ color: '#52736d' }}>Scheduled Slot:</span>
              <strong style={{ color: '#0b3f3a' }}>
                {session.slotAt ? new Date(session.slotAt).toLocaleString() : 'TBA'}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#52736d' }}>Encrypted Room ID:</span>
              <strong style={{ color: '#0f766e' }}>{session.roomId}</strong>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button onClick={() => navigate(-1)} className="btn btn-secondary hover-lift">
              Back to Appointments
            </button>
            {isDoctor && (
              <button onClick={handleStartConsultation} className="btn btn-primary hover-lift">
                <Video size={16} />{' '}
                {appointment?.status === 'BOOKED' ? 'Confirm & Start Consultation' : 'Start Consultation Early'}
              </button>
            )}
            <button
              onClick={() => playNotificationChime()}
              className="btn btn-secondary hover-lift"
              title="Test audio chime"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}
            >
              <Bell size={14} /> Test Chime
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Already completed room (Display post-visit clinical summary)
  if (session.status === 'COMPLETED') {
    const legacySep = '\n\nClinical Observations & Telemetry: ';
    const rawObs = session.summaryObservations || '';
    const hasLegacy = rawObs.includes(legacySep);
    const commSummary =
      session.summaryCommunication || (hasLegacy ? rawObs.split(legacySep)[0] : '');
    const obsText = hasLegacy ? rawObs.split(legacySep)[1] : rawObs;

    return (
      <div style={{ maxWidth: '820px', margin: '48px auto', padding: '0 24px' }}>
        <button
          onClick={() => navigate(-1)}
          className="hover-lift"
          style={{
            background: 'transparent',
            border: 'none',
            color: '#0f766e',
            fontSize: '14px',
            fontWeight: 600,
            cursor: 'pointer',
            padding: '6px 0',
            marginBottom: '16px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <ArrowLeft size={16} /> Back
        </button>

        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '20px',
            padding: '32px',
            border: '1px solid rgba(15, 23, 42, 0.09)',
            boxShadow: '0 2px 10px rgba(15, 23, 42, 0.05)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '50%',
                backgroundColor: '#f1f5f9',
                color: '#0f766e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <CheckCircle2 size={24} />
            </div>
            <div>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#0f766e',
                }}
              >
                Consultation concluded
              </div>
              <h1 style={{ fontSize: '22px', fontWeight: 600, color: '#0b3f3a', margin: 0 }}>
                Clinical visit summary & instructions
              </h1>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '12px',
              padding: '16px',
              backgroundColor: '#f8fafc',
              border: '1px solid rgba(15, 23, 42, 0.08)',
              borderRadius: '12px',
              marginBottom: '24px',
              fontSize: '13px',
            }}
          >
            <div>
              <strong>Doctor:</strong> {session.doctorName}
            </div>
            <div>
              <strong>Patient:</strong> {session.patientName}
            </div>
            <div>
              <strong>Room Ref:</strong> {session.roomId}
            </div>
          </div>

          {/* Structured Clinical Sections */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {commSummary && (
              <div
                style={{
                  backgroundColor: '#f8fafc',
                  border: '1px solid rgba(15, 23, 42, 0.09)',
                  borderRadius: '12px',
                  padding: '14px 16px',
                }}
              >
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    color: '#0f766e',
                    marginBottom: '6px',
                  }}
                >
                  Consultation summary
                </div>
                <div style={{ fontSize: '14px', color: '#134e48', lineHeight: 1.6, whiteSpace: 'pre-line' }}>
                  {commSummary}
                </div>
              </div>
            )}

            <div style={{ borderLeft: '2px solid rgba(15, 23, 42, 0.16)', paddingLeft: '14px' }}>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#475569',
                  marginBottom: '4px',
                }}
              >
                1. Chief complaint & reported concerns
              </div>
              <div style={{ fontSize: '14px', color: '#0b3f3a', lineHeight: 1.6 }}>
                {session.summaryChiefComplaint || appointment?.chiefComplaint || 'Reported medical concern.'}
              </div>
            </div>

            <div style={{ borderLeft: '2px solid rgba(15, 23, 42, 0.16)', paddingLeft: '14px' }}>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#475569',
                  marginBottom: '4px',
                }}
              >
                2. Clinical observations & recorded vitals
              </div>
              <div style={{ fontSize: '14px', color: '#0b3f3a', lineHeight: 1.6 }}>
                {obsText || 'No additional clinical observations recorded.'}
              </div>
            </div>

            <div style={{ borderLeft: '2px solid rgba(15, 23, 42, 0.16)', paddingLeft: '14px' }}>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#475569',
                  marginBottom: '4px',
                }}
              >
                3. Doctor's medical advice & treatment plan
              </div>
              <div style={{ fontSize: '14px', color: '#0b3f3a', lineHeight: 1.6 }}>
                {session.summaryDoctorAdvice || 'Follow medical guidance provided.'}
              </div>
            </div>

            <div style={{ borderLeft: '2px solid rgba(15, 23, 42, 0.16)', paddingLeft: '14px' }}>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#475569',
                  marginBottom: '4px',
                }}
              >
                4. Prescribed medications & actions
              </div>
              <div style={{ fontSize: '14px', color: '#0b3f3a', lineHeight: 1.6 }}>
                {session.summaryPrescribedActions || 'Digital prescription provided in patient portal.'}
              </div>
            </div>

            <div style={{ borderLeft: '2px solid #d97706', paddingLeft: '14px' }}>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#d97706',
                  marginBottom: '4px',
                }}
              >
                5. Follow-up instructions & warning signs
              </div>
              <div style={{ fontSize: '14px', color: '#0b3f3a', lineHeight: 1.6 }}>
                {session.summaryFollowUp || 'Follow up with clinician if symptoms do not improve.'}
              </div>
            </div>
          </div>

          <div style={{ marginTop: '32px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <button onClick={() => navigate('/prescriptions')} className="btn btn-primary hover-lift">
              View Prescriptions
            </button>
            <button onClick={() => navigate('/appointments')} className="btn btn-secondary hover-lift">
              My Appointments
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Blocking Pre-Join Recording, Transcription & Telehealth Consent Gate (DR-09)
  if (!hasConsented) {
    const handleDeclineConsent = () => {
      if (window.history.length > 1) navigate(-1);
      else navigate(isDoctor ? '/doctor' : '/appointments');
    };

    return (
      <div style={{ maxWidth: '640px', margin: '48px auto', padding: '0 20px' }}>
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="telehealth-consent-title"
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '24px',
            padding: '36px',
            border: '1px solid rgba(15, 23, 42, 0.09)',
            boxShadow: '0 10px 32px rgba(15, 118, 110, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '14px',
                backgroundColor: '#eaf6f2',
                color: '#0f766e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <ShieldCheck size={26} />
            </div>
            <div>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 500,
                  color: '#0f766e',
                  letterSpacing: 0,
                  marginBottom: '4px',
                }}
              >
                Privacy and consent
              </div>
              <h1
                id="telehealth-consent-title"
                style={{ fontSize: '22px', fontWeight: 600, color: '#0b3f3a', margin: 0, letterSpacing: '-0.015em' }}
              >
                Before you join
              </h1>
            </div>
          </div>

          <p style={{ fontSize: '14px', color: '#52736d', lineHeight: 1.6, marginBottom: '20px' }}>
            You&rsquo;re about to join a live video consultation with{' '}
            <strong style={{ color: '#0b3f3a' }}>{peerDisplayName}</strong> in room{' '}
            <strong style={{ color: '#0f766e' }}>{session.roomId}</strong>. A quick check before the camera
            and microphone turn on:
          </p>

          <div
            style={{
              display: 'grid',
              gap: '12px',
              padding: '18px 20px',
              borderRadius: '16px',
              backgroundColor: '#f5faf8',
              border: '1px solid rgba(15, 118, 110, 0.14)',
              marginBottom: '20px',
              fontSize: '13.5px',
              color: '#0b3f3a',
              lineHeight: 1.55,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              <Video size={17} color="#0f766e" style={{ marginTop: '2px', flexShrink: 0 }} />
              <span>
                <strong>Camera and microphone.</strong> Your browser will ask for access so the doctor and
                you can see and hear each other over an encrypted connection.
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              <FileText size={17} color="#0f766e" style={{ marginTop: '2px', flexShrink: 0 }} />
              <span>
                <strong>Transcription and chat.</strong> What you say and type during the call may be
                transcribed and saved as part of your medical record.
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              <Sparkles size={17} color="#0f766e" style={{ marginTop: '2px', flexShrink: 0 }} />
              <span>
                <strong>AI-written summary.</strong> After the visit an AI drafts a summary. The doctor
                always reviews and signs it before anything is final.
              </span>
            </div>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '10px',
              padding: '14px 16px',
              borderRadius: '12px',
              border: consentChecked ? '1.5px solid #0f766e' : '1px solid rgba(15, 23, 42, 0.14)',
              backgroundColor: consentChecked ? '#f0fdf9' : '#ffffff',
              cursor: 'pointer',
              fontSize: '13.5px',
              color: '#0b3f3a',
              lineHeight: 1.5,
              marginBottom: '24px',
            }}
          >
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              style={{ marginTop: '3px', width: '16px', height: '16px', accentColor: '#0f766e' }}
            />
            <span>
              I agree to the camera, microphone, and transcription being used, and to this visit being
              recorded in my medical history.
            </span>
          </label>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleDeclineConsent}
              className="btn btn-secondary hover-lift"
            >
              Go back
            </button>
            <button
              type="button"
              disabled={!consentChecked}
              onClick={() => setHasConsented(true)}
              className="btn btn-primary hover-lift"
              style={{
                opacity: consentChecked ? 1 : 0.55,
                cursor: consentChecked ? 'pointer' : 'not-allowed',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <CheckCircle2 size={16} />
              Join consultation
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Active Live Video Consultation Suite
  return (
    <div
      className="vcr-active-shell"
      style={{
        maxWidth: '1500px',
        margin: '0 auto',
        padding: '12px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        boxSizing: 'border-box',
      }}
    >
      <style>{`
        .vcr-active-shell {
          height: 100dvh;
          max-height: 100dvh;
          overflow: hidden;
        }
        .vcr-main-grid {
          flex: 1;
          display: grid;
          grid-template-columns: minmax(0, 1fr) 380px;
          gap: 16px;
          min-height: 0;
        }
        @media (max-width: 960px), (max-height: 620px) {
          .vcr-active-shell {
            height: auto;
            max-height: none;
            min-height: 100dvh;
            overflow-y: auto;
          }
          .vcr-main-grid {
            grid-template-columns: minmax(0, 1fr);
          }
        }
      `}</style>
      {/* Top Header Bar */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '12px 24px',
          backgroundColor: '#ffffff',
          borderRadius: '18px',
          border: '1px solid rgba(15, 23, 42, 0.09)',
          boxShadow: '0 2px 10px rgba(15,118,110,0.04)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <button
            onClick={() => navigate(-1)}
            style={{
              background: '#eaf6f2',
              border: 'none',
              color: '#0f766e',
              width: '36px',
              height: '36px',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#0b3f3a', margin: 0 }}>
                {isDoctor ? `Consultation with ${session.patientName}` : `Consultation with ${session.doctorName}`}
              </h2>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#0f766e',
                  backgroundColor: '#eaf6f2',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <ShieldCheck size={12} /> Encrypted WebRTC
              </span>
            </div>
            <div style={{ fontSize: '12px', color: '#52736d' }}>
              Room {session.roomId}, {appointment?.doctorSpecialty || 'General medicine'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          {/* Peer connection badge */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 12px',
              borderRadius: '9999px',
              fontSize: '12px',
              fontWeight: 600,
              backgroundColor:
                peerConnectionStatus === 'connected'
                  ? 'rgba(34, 197, 94, 0.12)'
                  : peerConnectionStatus === 'connecting'
                  ? 'rgba(234, 179, 8, 0.15)'
                  : peerConnectionStatus === 'disconnected' || peerConnectionStatus === 'failed'
                  ? 'rgba(220, 38, 38, 0.12)'
                  : 'rgba(100, 116, 139, 0.12)',
              color:
                peerConnectionStatus === 'connected'
                  ? '#15803d'
                  : peerConnectionStatus === 'connecting'
                  ? '#b45309'
                  : peerConnectionStatus === 'disconnected' || peerConnectionStatus === 'failed'
                  ? '#b91c1c'
                  : '#475569',
              border: `1px solid ${
                peerConnectionStatus === 'connected'
                  ? 'rgba(34, 197, 94, 0.3)'
                  : peerConnectionStatus === 'connecting'
                  ? 'rgba(234, 179, 8, 0.3)'
                  : peerConnectionStatus === 'disconnected' || peerConnectionStatus === 'failed'
                  ? 'rgba(220, 38, 38, 0.3)'
                  : 'rgba(100, 116, 139, 0.2)'
              }`,
            }}
          >
            {peerConnectionStatus === 'connected' ? (
              <>
                <Radio size={13} className="animate-pulse" />
                <span>P2P Live HD</span>
              </>
            ) : peerConnectionStatus === 'connecting' ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>Connecting…</span>
              </>
            ) : peerConnectionStatus === 'disconnected' ? (
              <>
                <AlertCircle size={13} />
                <span>Reconnecting…</span>
              </>
            ) : peerConnectionStatus === 'failed' ? (
              <>
                <AlertCircle size={13} />
                <span>Connection Failed</span>
              </>
            ) : (
              <>
                <Wifi size={13} />
                <span>Waiting for {isDoctor ? 'Patient' : 'Doctor'}</span>
              </>
            )}
          </div>

          {(peerConnectionStatus === 'disconnected' || peerConnectionStatus === 'failed') && (
            <button
              type="button"
              onClick={handleManualReconnect}
              className="hover-lift"
              style={{
                backgroundColor: '#fef2f2',
                color: '#b91c1c',
                border: '1px solid #fecaca',
                borderRadius: '9999px',
                padding: '6px 12px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Reconnect
            </button>
          )}

          {/* Call duration timer */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              backgroundColor: '#0b3f3a',
              color: '#ffffff',
              padding: '6px 14px',
              borderRadius: '9999px',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: '#22c55e',
              }}
            />
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatTimer(secondsElapsed)}</span>
          </div>

          {isDoctor ? (
            <button
              onClick={() => {
                setEndError(null);
                setShowEndModal(true);
              }}
              className="hover-lift"
              style={{
                backgroundColor: '#dc2626',
                color: '#ffffff',
                border: 'none',
                borderRadius: '9999px',
                padding: '8px 20px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <PhoneOff size={16} /> End Consultation
            </button>
          ) : (
            <button
              onClick={handleLeaveCall}
              className="hover-lift"
              style={{
                backgroundColor: '#dc2626',
                color: '#ffffff',
                border: 'none',
                borderRadius: '9999px',
                padding: '8px 20px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <PhoneOff size={16} /> Leave Call
            </button>
          )}
        </div>
      </header>

      {/* Main Consultation Stage */}
      <div className="vcr-main-grid">
        {/* Left: Video Tiles Stage */}
        <div
          style={{
            backgroundColor: '#0b1f1c',
            borderRadius: '22px',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            position: 'relative',
            overflow: 'hidden',
            border: '1px solid rgba(255, 255, 255, 0.12)',
          }}
        >
          {mediaNotice && (
            <div
              style={{
                marginBottom: '10px',
                padding: '8px 14px',
                borderRadius: '10px',
                backgroundColor: 'rgba(220, 38, 38, 0.18)',
                border: '1px solid rgba(248, 113, 113, 0.4)',
                color: '#fecaca',
                fontSize: '12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <span>{mediaNotice}</span>
              <button
                type="button"
                onClick={() => setMediaNotice(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#fecaca',
                  cursor: 'pointer',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Video Grid */}
          <div
            style={{
              flex: 1,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: '14px',
              minHeight: 0,
            }}
          >
            {/* Local Video Tile (Self) */}
            <div
              style={{
                backgroundColor: '#162e2a',
                borderRadius: '16px',
                position: 'relative',
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid rgba(255, 255, 255, 0.12)',
              }}
            >
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: isScreenSharing ? 'contain' : 'cover',
                  display: !isVideoOff || isScreenSharing ? 'block' : 'none',
                  transform: isScreenSharing ? 'none' : 'scaleX(-1)',
                }}
              />
              {isVideoOff && !isScreenSharing && (
                <div style={{ textAlign: 'center', color: '#9fc2ba' }}>
                  <div
                    style={{
                      width: '64px',
                      height: '64px',
                      borderRadius: '50%',
                      backgroundColor: '#0f766e',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      margin: '0 auto 10px',
                      fontSize: '24px',
                      fontWeight: 700,
                    }}
                  >
                    {currentUser?.fullName?.charAt(0) || 'U'}
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: 600 }}>Camera Disabled</div>
                </div>
              )}
              <div
                style={{
                  position: 'absolute',
                  bottom: '12px',
                  left: '12px',
                  backgroundColor: 'rgba(11, 31, 28, 0.75)',
                  backdropFilter: 'blur(4px)',
                  color: '#ffffff',
                  padding: '4px 10px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>You ({isDoctor ? 'Doctor' : 'Patient'})</span>
                {isMuted && <MicOff size={13} color="#f87171" />}
                {isScreenSharing && (
                  <span
                    style={{
                      backgroundColor: '#0284c7',
                      padding: '1px 6px',
                      borderRadius: '4px',
                      fontSize: '10px',
                    }}
                  >
                    Screen
                  </span>
                )}
              </div>
            </div>

            {/* Remote Peer Video Tile */}
            <div
              style={{
                backgroundColor: '#162e2a',
                borderRadius: '16px',
                position: 'relative',
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid rgba(255, 255, 255, 0.12)',
              }}
            >
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: peerIsScreenSharing ? 'contain' : 'cover',
                  display: hasRemoteStream && (!peerIsVideoOff || peerIsScreenSharing) ? 'block' : 'none',
                }}
              />

              {/* Fallback avatar preview when remote stream is pending, disconnected, or camera off without screen share */}
              {(!hasRemoteStream || (peerIsVideoOff && !peerIsScreenSharing)) && (
                <div style={{ textAlign: 'center', color: '#9fc2ba', padding: '20px' }}>
                  <div
                    style={{
                      width: '72px',
                      height: '72px',
                      borderRadius: '50%',
                      backgroundColor: '#0f766e',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      margin: '0 auto 12px',
                      fontSize: '26px',
                      fontWeight: 700,
                      boxShadow: '0 0 20px rgba(15,118,110,0.4)',
                    }}
                  >
                    {peerDisplayName.charAt(0)}
                  </div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#ffffff', marginBottom: '4px' }}>
                    {peerDisplayName}
                  </div>
                  <div
                    style={{
                      fontSize: '12px',
                      color:
                        peerConnectionStatus === 'connected'
                          ? '#4ade80'
                          : peerConnectionStatus === 'disconnected' || peerConnectionStatus === 'failed'
                          ? '#fca5a5'
                          : '#94a3b8',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      backgroundColor: 'rgba(15,118,110,0.2)',
                      padding: '4px 12px',
                      borderRadius: '9999px',
                    }}
                  >
                    <span
                      style={{
                        width: '7px',
                        height: '7px',
                        borderRadius: '50%',
                        backgroundColor:
                          peerConnectionStatus === 'connected'
                            ? '#22c55e'
                            : peerConnectionStatus === 'connecting'
                            ? '#eab308'
                            : peerConnectionStatus === 'disconnected' || peerConnectionStatus === 'failed'
                            ? '#ef4444'
                            : '#94a3b8',
                      }}
                    />
                    {peerConnectionStatus === 'connected'
                      ? peerIsVideoOff
                        ? 'Camera off, audio connected'
                        : 'Live'
                      : peerConnectionStatus === 'connecting'
                      ? 'Establishing encrypted stream…'
                      : peerConnectionStatus === 'disconnected'
                      ? 'Connection interrupted — attempting recovery…'
                      : peerConnectionStatus === 'failed'
                      ? 'Connection lost — click Reconnect'
                      : `Waiting for ${isDoctor ? 'patient' : 'doctor'} to enter room`}
                  </div>
                  {(peerConnectionStatus === 'disconnected' || peerConnectionStatus === 'failed') && (
                    <div style={{ marginTop: '12px' }}>
                      <button
                        type="button"
                        onClick={handleManualReconnect}
                        className="hover-lift"
                        style={{
                          backgroundColor: '#0f766e',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '9999px',
                          padding: '6px 14px',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Reconnect Stream
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Remote Peer Label Bar */}
              <div
                style={{
                  position: 'absolute',
                  bottom: '12px',
                  left: '12px',
                  backgroundColor: 'rgba(11, 31, 28, 0.75)',
                  backdropFilter: 'blur(4px)',
                  color: '#ffffff',
                  padding: '4px 10px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>{peerDisplayName}</span>
                {peerIsMuted && <MicOff size={13} color="#f87171" />}
                {peerIsScreenSharing && (
                  <span
                    style={{
                      backgroundColor: '#0284c7',
                      padding: '1px 6px',
                      borderRadius: '4px',
                      fontSize: '10px',
                    }}
                  >
                    Screen
                  </span>
                )}
              </div>

              {/* Remote audio mute button (essential for dual-tab local testing to prevent feedback echo) */}
              <button
                onClick={toggleRemoteAudio}
                title={isRemoteAudioMuted ? 'Unmute remote audio' : 'Mute remote audio (prevents local echo)'}
                style={{
                  position: 'absolute',
                  top: '12px',
                  right: '12px',
                  backgroundColor: isRemoteAudioMuted ? 'rgba(220, 38, 38, 0.85)' : 'rgba(11, 31, 28, 0.75)',
                  backdropFilter: 'blur(4px)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '5px 8px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                {isRemoteAudioMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                <span>{isRemoteAudioMuted ? 'Audio Muted' : 'Mute Peer Audio'}</span>
              </button>
              {/* Floating Live Speech Captions Overlay */}
              {(interimSpeech || latestPeerCaption) && (
                <div
                  style={{
                    position: 'absolute',
                    bottom: '16px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    backgroundColor: 'rgba(11, 31, 28, 0.9)',
                    backdropFilter: 'blur(8px)',
                    color: '#ffffff',
                    padding: '6px 16px',
                    borderRadius: '9999px',
                    border: '1px solid rgba(52, 211, 153, 0.5)',
                    boxShadow: '0 8px 30px rgba(0,0,0,0.4)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    maxWidth: '85%',
                    zIndex: 25,
                    pointerEvents: 'none',
                  }}
                >
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#34d399',
                      backgroundColor: 'rgba(52, 211, 153, 0.2)',
                      padding: '2px 8px',
                      borderRadius: '9999px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Radio size={11} className="animate-pulse" />
                    {latestPeerCaption ? latestPeerCaption.speaker : (currentUser?.fullName || (isDoctor ? 'Doctor' : 'Patient'))}
                  </span>
                  <span style={{ fontSize: '13px', color: '#f1f5f9', fontStyle: 'italic', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    "{latestPeerCaption ? latestPeerCaption.text : interimSpeech}"
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Media Controls Bar */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: '12px',
              marginTop: '16px',
              paddingTop: '14px',
              borderTop: '1px solid rgba(255,255,255,0.1)',
            }}
          >
            <button
              onClick={toggleMute}
              className="hover-lift"
              title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              style={{
                width: '46px',
                height: '46px',
                borderRadius: '50%',
                backgroundColor: isMuted ? '#dc2626' : '#234842',
                color: '#ffffff',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {isMuted ? <MicOff size={18} /> : <Mic size={18} />}
            </button>

            <button
              onClick={toggleVideo}
              className="hover-lift"
              title={isVideoOff ? 'Enable camera' : 'Disable camera'}
              style={{
                width: '46px',
                height: '46px',
                borderRadius: '50%',
                backgroundColor: isVideoOff ? '#dc2626' : '#234842',
                color: '#ffffff',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {isVideoOff ? <VideoOff size={18} /> : <Video size={18} />}
            </button>

            <button
              onClick={toggleScreenShare}
              className="hover-lift"
              title={isScreenSharing ? 'Stop sharing screen' : 'Share your screen'}
              style={{
                width: '46px',
                height: '46px',
                borderRadius: '50%',
                backgroundColor: isScreenSharing ? '#0284c7' : '#234842',
                color: '#ffffff',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ScreenShare size={18} />
            </button>

            {/* Real-time Speech-to-Text Transcription Toggle */}
            <button
              onClick={() => setIsTranscribing(prev => !prev)}
              className="hover-lift"
              title={isTranscribing ? 'Speech transcription active (Click to pause)' : 'Speech transcription paused (Click to resume)'}
              style={{
                width: '46px',
                height: '46px',
                borderRadius: '50%',
                backgroundColor: isTranscribing ? '#0f766e' : '#334155',
                color: '#ffffff',
                border: isTranscribing ? '2px solid #34d399' : 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                position: 'relative',
              }}
            >
              <Radio size={18} className={isTranscribing ? 'animate-pulse' : ''} />
              <span
                style={{
                  position: 'absolute',
                  bottom: -5,
                  fontSize: '8px',
                  fontWeight: 800,
                  backgroundColor: isTranscribing ? '#10b981' : '#64748b',
                  padding: '0 4px',
                  borderRadius: '4px',
                  color: '#fff',
                }}
              >
                {isTranscribing ? 'AI ON' : 'OFF'}
              </span>
            </button>
          </div>
        </div>

        {/* Right: Tabbed Conversation & Clinical Notes Panel */}
        <aside
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '22px',
            border: '1px solid rgba(15, 23, 42, 0.09)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            minHeight: 0,
            boxShadow: '0 4px 20px rgba(15, 23, 42, 0.05)',
          }}
        >
          {/* Tabs — motion underline slides between active tab via layoutId */}
          <div
            style={{
              display: 'flex',
              borderBottom: '1px solid rgba(15, 23, 42, 0.09)',
              backgroundColor: '#f5faf8',
            }}
          >
            {(() => {
              type RoomTab = 'chat' | 'transcript' | 'notes';
              const tabs: Array<{
                value: RoomTab;
                flex: number;
                content: React.ReactNode;
                show: boolean;
              }> = [
                {
                  value: 'chat',
                  flex: 1,
                  show: true,
                  content: (
                    <>
                      <MessageSquare size={14} /> Chat ({messages.length})
                    </>
                  ),
                },
                {
                  value: 'transcript',
                  flex: 1.2,
                  show: true,
                  content: (
                    <>
                      <Radio size={14} color={isTranscribing ? '#0f766e' : '#94a3b8'} className={isTranscribing ? 'animate-pulse' : ''} />
                      <span>Transcript</span>
                      {transcriptEntries.length > 0 && (
                        <span
                          style={{
                            backgroundColor: '#0f766e',
                            color: '#ffffff',
                            fontSize: '10px',
                            borderRadius: '9999px',
                            padding: '1px 6px',
                            fontWeight: 600,
                          }}
                        >
                          {transcriptEntries.length}
                        </span>
                      )}
                    </>
                  ),
                },
                {
                  value: 'notes',
                  flex: 1,
                  show: isDoctor,
                  content: (
                    <>
                      <FileText size={14} /> Clinical notes
                    </>
                  ),
                },
              ];

              return tabs
                .filter(t => t.show)
                .map(t => {
                  const isActive = activeTab === t.value;
                  return (
                    <motion.button
                      key={t.value}
                      onClick={() => setActiveTab(t.value)}
                      initial={false}
                      animate={{
                        backgroundColor: isActive ? '#ffffff' : 'rgba(255,255,255,0)',
                        color: isActive ? '#0f766e' : '#52736d',
                      }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      style={{
                        position: 'relative',
                        flex: t.flex,
                        padding: '12px 10px',
                        border: 'none',
                        fontWeight: 500,
                        fontSize: '12px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      {t.content}
                      {isActive && (
                        <motion.span
                          layoutId="video-room-tab-underline"
                          transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.6 }}
                          style={{
                            position: 'absolute',
                            left: 0,
                            right: 0,
                            bottom: -1,
                            height: 2,
                            background: '#0f766e',
                          }}
                          aria-hidden="true"
                        />
                      )}
                    </motion.button>
                  );
                });
            })()}
          </div>

          {/* Tab 1: Live Conversation Feed */}
          {activeTab === 'chat' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              {/* Quick Prompts Bar */}
              <div
                style={{
                  padding: '10px 14px',
                  backgroundColor: '#fdfbf7',
                  borderBottom: '1px solid #eae3d8',
                  fontSize: '11px',
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    color: '#785b47',
                    marginBottom: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Sparkles size={12} /> Quick Clinical Prompts:
                </div>
                <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
                  {quickPrompts.map((q, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleSendMessage(q)}
                      style={{
                        whiteSpace: 'nowrap',
                        backgroundColor: '#ffffff',
                        border: '1px solid rgba(15, 23, 42, 0.09)',
                        borderRadius: '9999px',
                        padding: '3px 10px',
                        fontSize: '11px',
                        color: '#0b3f3a',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              {/* Message List */}
              <div
                ref={chatScrollRef}
                style={{
                  flex: 1,
                  padding: '14px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                {messages.length === 0 ? (
                  <div
                    style={{
                      margin: 'auto',
                      textAlign: 'center',
                      color: '#8aa39d',
                      fontSize: '13px',
                      padding: '20px',
                    }}
                  >
                    <MessageSquare size={32} style={{ margin: '0 auto 8px', opacity: 0.5 }} />
                    Live consultation messages will appear here. Messages are automatically archived into the
                    post-visit clinical summary.
                  </div>
                ) : (
                  messages.map(msg => {
                    const isSelf =
                      msg.isSelf ??
                      Boolean(
                        msg.senderId && currentUser?.id
                          ? msg.senderId === currentUser.id
                          : msg.senderRole === (isDoctor ? 'DOCTOR' : 'PATIENT')
                      );
                    return (
                      <div
                        key={msg.id}
                        style={{
                          alignSelf: isSelf ? 'flex-end' : 'flex-start',
                          maxWidth: '82%',
                          backgroundColor: isSelf ? '#0f766e' : '#f0fdf4',
                          color: isSelf ? '#ffffff' : '#0b3f3a',
                          padding: '8px 12px',
                          borderRadius: '12px',
                          border: isSelf ? 'none' : '1px solid rgba(15, 23, 42, 0.09)',
                          fontSize: '13px',
                          lineHeight: 1.4,
                        }}
                      >
                        <div
                          style={{
                            fontSize: '10px',
                            opacity: 0.8,
                            marginBottom: '2px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: '8px',
                          }}
                        >
                          <span>{msg.sender}</span>
                          <span>{msg.time}</span>
                        </div>
                        <div>{msg.text}</div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Input field */}
              <form
                onSubmit={e => {
                  e.preventDefault();
                  handleSendMessage();
                }}
                style={{
                  padding: '12px',
                  borderTop: '1px solid rgba(15, 23, 42, 0.09)',
                  display: 'flex',
                  gap: '8px',
                }}
              >
                <input
                  type="text"
                  placeholder="Type message or symptoms…"
                  value={messageInput}
                  onChange={e => setMessageInput(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    fontSize: '13px',
                    outline: 'none',
                  }}
                />
                <button
                  type="submit"
                  disabled={!messageInput.trim()}
                  style={{
                    backgroundColor: '#0f766e',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '0 14px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: messageInput.trim() ? 1 : 0.5,
                  }}
                >
                  <Send size={15} />
                </button>
              </form>
            </div>
          )}

          {/* Tab 2: Real-time AI Speech-to-Text Transcript Feed */}
          {activeTab === 'transcript' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              {/* Telehealth Speech Engine Status Bar */}
              <div
                style={{
                  padding: '10px 14px',
                  backgroundColor: isTranscribing ? '#e6f7f2' : '#f8fafc',
                  borderBottom: '1px solid rgba(15, 23, 42, 0.09)',
                  fontSize: '11px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span
                    style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      backgroundColor: isTranscribing ? '#10b981' : '#94a3b8',
                      display: 'inline-block',
                    }}
                  />
                  <span style={{ color: !speechSupported ? '#991b1b' : isTranscribing ? '#065f46' : '#64748b', fontWeight: 500 }}>
                    {!speechSupported
                      ? 'Transcription unavailable in this browser'
                      : isTranscribing
                        ? 'Transcribing the call'
                        : 'Transcription paused'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!speechSupported}
                  onClick={() => {
                    setSpeechNotice(null);
                    setIsTranscribing(prev => !prev);
                  }}
                  style={{
                    backgroundColor: isTranscribing ? '#0f766e' : '#e2e8f0',
                    color: isTranscribing ? '#ffffff' : '#334155',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '3px 8px',
                    fontSize: '10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {isTranscribing ? 'Pause' : 'Resume'}
                </button>
              </div>

              {speechNotice && (
                <div
                  style={{
                    padding: '6px 12px',
                    backgroundColor: '#fffbeb',
                    borderBottom: '1px solid #fde68a',
                    color: '#92400e',
                    fontSize: '11px',
                  }}
                >
                  {speechNotice}
                </div>
              )}

              {/* Quick Clinical Spoken Utterance Test Buttons */}
              <div
                style={{
                  padding: '8px 12px',
                  backgroundColor: '#fbfcfd',
                  borderBottom: '1px solid #eef2f1',
                  fontSize: '11px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#52736d', fontWeight: 600, marginBottom: '6px' }}>
                  <Sparkles size={12} color="#0f766e" /> Quick Spoken Dialogue Prompts:
                </div>
                <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '3px' }}>
                  {(isDoctor
                    ? [
                        'What symptoms have you noticed over the last few days?',
                        'Any shortness of breath or persistent chest discomfort?',
                        'I am issuing a digital prescription with medication guidelines.',
                      ]
                    : [
                        'I have had a high fever and sore throat for two days.',
                        'Symptoms feel worse in the evening with chills.',
                        'Thank you Doctor, I will take the prescribed medicine as directed.',
                      ]
                  ).map((promptText, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => handleAddTranscriptEntry(promptText)}
                      style={{
                        whiteSpace: 'nowrap',
                        backgroundColor: '#ffffff',
                        border: '1px solid rgba(15, 23, 42, 0.09)',
                        borderRadius: '9999px',
                        padding: '3px 9px',
                        fontSize: '10px',
                        color: '#0b3f3a',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      "{promptText.slice(0, 32)}…"
                    </button>
                  ))}
                </div>
              </div>

              {/* Transcript Entries List */}
              <div
                ref={transcriptScrollRef}
                style={{
                  flex: 1,
                  padding: '14px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                {transcriptEntries.length === 0 && !interimSpeech ? (
                  <div
                    style={{
                      margin: 'auto',
                      textAlign: 'center',
                      color: '#8aa39d',
                      fontSize: '13px',
                      padding: '24px 16px',
                    }}
                  >
                    <Radio size={36} color="#0f766e" style={{ margin: '0 auto 10px', opacity: 0.6 }} />
                    <div style={{ fontWeight: 600, color: '#0b3f3a', marginBottom: '4px' }}>
                      Live Consultation Transcript Active
                    </div>
                    <p style={{ fontSize: '12px', color: '#52736d', lineHeight: 1.5, margin: 0 }}>
                      Spoken dialogue during this video consultation is captured internally and condensed by the
                      LangChain + LangGraph pipeline into an optimal clinical summary when the call ends.
                    </p>
                  </div>
                ) : (
                  <>
                    {transcriptEntries.map(entry => {
                      const isDoc = entry.senderRole === 'DOCTOR';
                      return (
                        <div
                          key={entry.id}
                          style={{
                            backgroundColor: isDoc ? '#f0fdf4' : '#f8fafc',
                            border: `1px solid ${isDoc ? 'rgba(15, 23, 42, 0.09)' : '#e2e8f0'}`,
                            borderRadius: '12px',
                            padding: '10px 12px',
                            fontSize: '13px',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              marginBottom: '4px',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <strong style={{ fontSize: '12px', color: '#0b3f3a' }}>{entry.speaker}</strong>
                              <span
                                style={{
                                  fontSize: '9px',
                                  fontWeight: 800,
                                  backgroundColor: isDoc ? '#059669' : '#0284c7',
                                  color: '#ffffff',
                                  padding: '1px 6px',
                                  borderRadius: '9999px',
                                }}
                              >
                                {entry.senderRole}
                              </span>
                            </div>
                            <span style={{ fontSize: '10px', color: '#94a3b8' }}>{entry.time}</span>
                          </div>
                          <p style={{ margin: 0, color: '#1e293b', lineHeight: 1.45 }}>{entry.text}</p>
                        </div>
                      );
                    })}

                    {/* Live streaming interim preview */}
                    {interimSpeech && (
                      <div
                        style={{
                          backgroundColor: '#fefce8',
                          border: '1px dashed #eab308',
                          borderRadius: '12px',
                          padding: '10px 12px',
                          fontSize: '13px',
                          fontStyle: 'italic',
                          color: '#854d0e',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <Radio size={14} className="animate-pulse" color="#ca8a04" />
                        <span>Speaking: "{interimSpeech}…"</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Spoken Utterance Manual Input */}
              <form
                onSubmit={e => {
                  e.preventDefault();
                  handleAddTranscriptEntry();
                }}
                style={{
                  padding: '12px',
                  borderTop: '1px solid rgba(15, 23, 42, 0.09)',
                  display: 'flex',
                  gap: '8px',
                }}
              >
                <input
                  type="text"
                  placeholder="Record spoken line into transcript…"
                  value={manualTranscriptInput}
                  onChange={e => setManualTranscriptInput(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    fontSize: '13px',
                    outline: 'none',
                  }}
                />
                <button
                  type="submit"
                  disabled={!manualTranscriptInput.trim()}
                  style={{
                    backgroundColor: '#0f766e',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '0 14px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: manualTranscriptInput.trim() ? 1 : 0.5,
                  }}
                  title="Add utterance to transcript"
                >
                  <Send size={15} />
                </button>
              </form>
            </div>
          )}

          {/* Tab 3: Doctor Clinical Notes */}
          {isDoctor && activeTab === 'notes' && (
            <div
              style={{
                flex: 1,
                minHeight: 0,
                padding: '16px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
              <div style={{ fontSize: '13px', fontWeight: 500, color: '#52736d', letterSpacing: 0 }}>
                Vitals
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '11px', color: '#52736d' }}>Blood Pressure</label>
                  <input
                    type="text"
                    value={vitalBP}
                    onChange={e => setVitalBP(e.target.value)}
                    placeholder="e.g. 120/80 mmHg"
                    style={{
                      width: '100%',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      fontSize: '12px',
                      marginTop: '2px',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '11px', color: '#52736d' }}>Heart Rate</label>
                  <input
                    type="text"
                    value={vitalPulse}
                    onChange={e => setVitalPulse(e.target.value)}
                    placeholder="e.g. 74 bpm"
                    style={{
                      width: '100%',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      fontSize: '12px',
                      marginTop: '2px',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: '11px', color: '#52736d' }}>Body Temperature</label>
                <input
                  type="text"
                  value={vitalTemp}
                  onChange={e => setVitalTemp(e.target.value)}
                  placeholder="e.g. 98.6 °F"
                  style={{
                    width: '100%',
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    fontSize: '12px',
                    marginTop: '2px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '11px', fontWeight: 600, color: '#0b3f3a' }}>
                  Doctor Advice & Guidance
                </label>
                <textarea
                  rows={3}
                  value={doctorNotes}
                  onChange={e => setDoctorNotes(e.target.value)}
                  placeholder="Record treatment plan, dietary guidance, rest instructions…"
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    fontSize: '12px',
                    marginTop: '4px',
                    fontFamily: 'inherit',
                    resize: 'vertical',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '11px', fontWeight: 600, color: '#0b3f3a' }}>
                  Prescribed Actions / Meds
                </label>
                <input
                  type="text"
                  value={prescribedActions}
                  onChange={e => setPrescribedActions(e.target.value)}
                  placeholder="e.g. Medications, lab tests, or clinical actions"
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    fontSize: '12px',
                    marginTop: '4px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '11px', fontWeight: 600, color: '#0b3f3a' }}>
                  Follow-up Schedule
                </label>
                <input
                  type="text"
                  value={followUpAdvice}
                  onChange={e => setFollowUpAdvice(e.target.value)}
                  placeholder="e.g. Review in 1 week or seek urgent care if symptoms worsen"
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    fontSize: '12px',
                    marginTop: '4px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* End Consultation & Post-Visit Summary Modal (Doctor only) */}
      <AnimatePresence>
        {isDoctor && showEndModal && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 100,
              backgroundColor: 'rgba(15, 23, 42, 0.65)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
              overflowY: 'auto',
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              style={{
                backgroundColor: '#ffffff',
                borderRadius: '24px',
                padding: '32px',
                maxWidth: '640px',
                width: '100%',
                maxHeight: '90dvh',
                overflowY: 'auto',
                margin: 'auto',
                boxShadow: '0 20px 50px rgba(0,0,0,0.2)',
                border: '1px solid rgba(15, 23, 42, 0.09)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                <CheckCircle2 size={24} color="#0f766e" />
                <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#0b3f3a', margin: 0 }}>
                  Conclude Consultation & Generate Summary
                </h2>
              </div>

              <p style={{ fontSize: '13px', color: '#52736d', lineHeight: 1.5, marginBottom: '20px' }}>
                Ending this consultation will finalize the appointment and run the LangChain + LangGraph
                pipeline to generate the optimal clinical summary for the patient.
              </p>

              {/* Summary Preview Box */}
              <div
                style={{
                  backgroundColor: '#f5faf8',
                  borderRadius: '16px',
                  padding: '16px',
                  border: '1px solid rgba(15, 23, 42, 0.09)',
                  marginBottom: '24px',
                  fontSize: '13px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div>
                  <strong style={{ color: '#0b3f3a' }}>Chief Complaint:</strong>{' '}
                  <span style={{ color: '#52736d' }}>
                    {appointment?.chiefComplaint || 'Consultation follow-up'}
                  </span>
                </div>
                <div>
                  <strong style={{ color: '#0b3f3a' }}>Observations:</strong>{' '}
                  <span style={{ color: '#52736d' }}>
                    {[
                      vitalBP.trim() ? `BP ${vitalBP.trim()}` : null,
                      vitalPulse.trim() ? `Pulse ${vitalPulse.trim()}` : null,
                      vitalTemp.trim() ? `Temp ${vitalTemp.trim()}` : null,
                    ]
                      .filter(Boolean)
                      .join(', ') || 'Not recorded'}
                  </span>
                </div>
                <div>
                  <strong style={{ color: '#0b3f3a' }}>Doctor Advice:</strong>{' '}
                  <span style={{ color: '#52736d' }}>
                    {doctorNotes.trim() || 'None specified'}
                  </span>
                </div>
                <div>
                  <strong style={{ color: '#0b3f3a' }}>Prescription / Actions:</strong>{' '}
                  <span style={{ color: '#52736d' }}>
                    {prescribedActions.trim() || 'None specified'}
                  </span>
                </div>
                <div>
                  <strong style={{ color: '#0b3f3a' }}>Follow-up:</strong>{' '}
                  <span style={{ color: '#52736d' }}>
                    {followUpAdvice.trim() || 'None specified'}
                  </span>
                </div>
              </div>

              {endError && (
                <div
                  style={{
                    marginBottom: '16px',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    backgroundColor: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#dc2626',
                    fontSize: '13px',
                  }}
                >
                  {endError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setEndError(null);
                    setShowEndModal(false);
                  }}
                  disabled={isEnding}
                  className="btn btn-secondary hover-lift"
                >
                  Return to Call
                </button>
                <button
                  type="button"
                  onClick={handleEndConsultation}
                  disabled={isEnding}
                  className="btn btn-primary hover-lift"
                  style={{ backgroundColor: '#059669', borderColor: 'transparent' }}
                >
                  {isEnding ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> Saving Summary…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={16} /> Finalize & Save Summary
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
