import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Video, Bell, X, ArrowRight, Clock } from 'lucide-react';
import { appointmentsApi } from '../services/api';
import { isAppointmentLive } from '../utils/appointmentStatus';
import type { Appointment, User } from '../types';

interface AppointmentReminderBannerProps {
  currentUser: User | null;
}

/**
 * Web Audio API synthesized notification chime.
 * Produces an elegant, reliable two-tone hospital/telehealth alert without external mp3 dependencies.
 */
export function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx: AudioContext = new AudioCtx();
    let closed = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();

    const closeContext = () => {
      if (closed) return;
      closed = true;
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      try {
        osc1.disconnect();
        gain1.disconnect();
        osc2.disconnect();
        gain2.disconnect();
      } catch {
        // Ignore disconnect errors on already-disposed nodes
      }
      if (ctx.state !== 'closed') {
        ctx.close().catch(() => {});
      }
    };

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    // First tone (E5 ~ 659.25Hz)
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(659.25, now);
    gain1.gain.setValueAtTime(0.25, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.35);

    // Second tone (A5 ~ 880Hz)
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, now + 0.18);
    gain2.gain.setValueAtTime(0.3, now + 0.18);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.onended = closeContext;
    fallbackTimer = setTimeout(closeContext, 900);
    osc2.start(now + 0.18);
    osc2.stop(now + 0.65);
  } catch (err) {
    console.warn('Audio chime could not be played:', err);
  }
}

export const AppointmentReminderBanner: React.FC<AppointmentReminderBannerProps> = ({ currentUser }) => {
  const navigate = useNavigate();
  const location = useLocation();

  const [activeAppointment, setActiveAppointment] = useState<Appointment | null>(null);
  const [timeStatus, setTimeStatus] = useState<string>('');
  const [isImminent, setIsImminent] = useState<boolean>(false);
  const [dismissedApptId, setDismissedApptId] = useState<string | null>(null);

  const chimePlayedRef = useRef<Set<string>>(new Set());

  // Request browser notification permission once user interacts
  const requestNotificationPermission = useCallback(async () => {
    if ('Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch (e) {
        // Ignore permission failure
      }
    }
  }, []);

  const triggerDesktopNotification = useCallback((appt: Appointment, msg: string) => {
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        const partnerName = currentUser?.role === 'DOCTOR'
          ? (appt.patientName || 'Patient')
          : (appt.doctorName ? `Dr. ${appt.doctorName}` : 'Doctor');
        new Notification('PulseCare consultation', {
          body: `${msg} With ${partnerName}. Click to join.`,
          icon: '/favicon.ico',
        });
      } catch (e) {
        console.warn('Notification error:', e);
      }
    }
  }, [currentUser]);

  const checkUpcomingAppointments = useCallback(async () => {
    if (!currentUser) {
      setActiveAppointment(null);
      return;
    }

    try {
      let appointments: Appointment[] = [];
      if (currentUser.role === 'DOCTOR') {
        appointments = await appointmentsApi.doctorQueue('active');
      } else if (currentUser.role === 'PATIENT') {
        appointments = await appointmentsApi.mine();
      }

      if (!appointments || appointments.length === 0) {
        setActiveAppointment(null);
        return;
      }

      const now = new Date().getTime();

      // Find all active/imminent appointments across multiple slots, prioritizing:
      // 1) DOCTOR_READY / CLAIMED, 2) PENDING early invitation, 3) CHECK_IN_OPEN,
      // 4) WAITING, 5) live or starting within 60m (earliest first).
      const eligible = appointments.filter(appt => {
        if (appt.status === 'CANCELLED' || appt.status === 'COMPLETED' || appt.status === 'EXPIRED' || appt.status === 'NO_SHOW') {
          return false;
        }
        const anchor = appt.windowStart || appt.slotAt;
        if (!anchor) return false;
        if (
          appt.queueStatus === 'DOCTOR_READY' ||
          appt.queueStatus === 'CLAIMED' ||
          appt.earlyInvitationStatus === 'PENDING' ||
          appt.queueStatus === 'WAITING' ||
          appt.queueStatus === 'CHECK_IN_OPEN'
        ) {
          return true;
        }
        if (isAppointmentLive(anchor, appt.status)) return true;
        const diffMins = (new Date(anchor).getTime() - now) / (1000 * 60);
        return diffMins > 0 && diffMins <= 60;
      });

      const priorityRank = (a: Appointment): number => {
        if (a.queueStatus === 'DOCTOR_READY' || a.queueStatus === 'CLAIMED') return 0;
        if (a.earlyInvitationStatus === 'PENDING') return 1;
        if ((a.queueStatus === 'CHECK_IN_OPEN' || a.eligibleForWaitingRoom) && !a.checkedInAt) return 2;
        if (a.queueStatus === 'WAITING') return 3;
        return 4;
      };

      eligible.sort((a, b) => {
        const rankDiff = priorityRank(a) - priorityRank(b);
        if (rankDiff !== 0) return rankDiff;
        const tA = new Date((a.windowStart || a.slotAt)!).getTime();
        const tB = new Date((b.windowStart || b.slotAt)!).getTime();
        return tA - tB;
      });

      const candidate = eligible[0];

      if (!candidate) {
        setActiveAppointment(null);
        return;
      }

      const anchorTime = new Date((candidate.windowStart || candidate.slotAt)!).getTime();
      const diffMinutes = Math.round((anchorTime - now) / (1000 * 60));

      let statusMsg = '';
      let imminent = false;

      if (candidate.queueStatus === 'DOCTOR_READY' || candidate.queueStatus === 'CLAIMED') {
        statusMsg = 'Your doctor is ready. Join now.';
        imminent = true;
      } else if (candidate.earlyInvitationStatus === 'PENDING') {
        statusMsg = 'Your doctor offered an earlier slot. Open My consultations to accept.';
        imminent = true;
      } else if (candidate.queueStatus === 'WAITING') {
        statusMsg = 'You are checked in. Waiting for your doctor.';
        imminent = false;
      } else if ((candidate.queueStatus === 'CHECK_IN_OPEN' || candidate.eligibleForWaitingRoom) && !candidate.checkedInAt) {
        statusMsg = diffMinutes > 0
          ? `Starts in ${diffMinutes} minute${diffMinutes === 1 ? '' : 's'}. Check in to join the queue.`
          : 'Your window is open. Check in to join the queue.';
        imminent = true;
      } else if (diffMinutes > 15) {
        statusMsg = `Starts in ${diffMinutes} minutes. Check-in opens 15 minutes before.`;
        imminent = false;
      } else if (diffMinutes > 1) {
        statusMsg = `Starts in ${diffMinutes} minutes.`;
      } else if (diffMinutes > 0) {
        statusMsg = 'Starts in 1 minute.';
        imminent = true;
      } else {
        statusMsg = 'Your consultation window is open. Join now.';
        imminent = true;
      }

      setTimeStatus(statusMsg);
      setIsImminent(imminent);
      setActiveAppointment(candidate);

      // Play audio chime and push notification once when imminent
      if (imminent && !chimePlayedRef.current.has(candidate.id)) {
        chimePlayedRef.current.add(candidate.id);
        playNotificationChime();
        triggerDesktopNotification(candidate, statusMsg);
      }
    } catch (err) {
      // Silently fail polling
    }
  }, [currentUser, triggerDesktopNotification]);

  useEffect(() => {
    checkUpcomingAppointments();
    const interval = setInterval(checkUpcomingAppointments, 10000); // Check every 10s
    const onFocus = () => checkUpcomingAppointments();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [checkUpcomingAppointments]);

  // Don't show banner if already inside the consultation room or if dismissed
  const isConsultationRoom = location.pathname.startsWith('/consultation');
  if (isConsultationRoom || !activeAppointment || dismissedApptId === activeAppointment.id) {
    return null;
  }

  const partnerLabel = currentUser?.role === 'DOCTOR' ? 'Patient' : 'Doctor';
  const partnerName = currentUser?.role === 'DOCTOR'
    ? (activeAppointment.patientName || 'Patient')
    : (activeAppointment.doctorName ? `Dr. ${activeAppointment.doctorName}` : 'Doctor');

  // Surface: calm mint for upcoming state, firm teal for imminent / join-now.
  const surfaceBg = isImminent ? '#0f766e' : '#eaf6f2';
  const ink = isImminent ? '#ffffff' : '#0b3f3a';
  const muted = isImminent ? 'rgba(255, 255, 255, 0.78)' : '#52736d';
  const chipBg = isImminent ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 118, 110, 0.1)';
  const chipInk = isImminent ? '#ffffff' : '#0f766e';
  const iconBg = isImminent ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 118, 110, 0.12)';
  const iconInk = isImminent ? '#ffffff' : '#0f766e';
  const primaryBg = isImminent ? '#ffffff' : '#0f766e';
  const primaryInk = isImminent ? '#0f766e' : '#ffffff';
  const secondaryBorder = isImminent ? 'rgba(255, 255, 255, 0.28)' : 'rgba(15, 23, 42, 0.14)';
  const secondaryInk = isImminent ? '#ffffff' : '#0b3f3a';
  const dividerInk = isImminent ? 'rgba(255, 255, 255, 0.16)' : 'rgba(15, 23, 42, 0.08)';

  const showCheckIn = currentUser?.role === 'PATIENT'
    && (activeAppointment.queueStatus === 'CHECK_IN_OPEN' || activeAppointment.eligibleForWaitingRoom)
    && !activeAppointment.checkedInAt;

  const joinLabel = activeAppointment.consultationType === 'VIDEO'
    ? (isImminent ? 'Join now' : 'Open room')
    : 'View appointment';

  const modeLabel = activeAppointment.consultationType === 'VIDEO' ? 'Video' : 'In-person';

  return (
    <div
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 9999,
        background: surfaceBg,
        color: ink,
        padding: '12px 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '16px',
        animation: 'reminderSlideDown 0.32s cubic-bezier(0.22, 1, 0.36, 1)',
        borderBottom: `1px solid ${dividerInk}`,
      }}
    >
      <style>{`
        @keyframes reminderSlideDown {
          from { transform: translateY(-100%); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
      `}</style>

      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
        <div
          style={{
            width: '36px',
            height: '36px',
            borderRadius: '50%',
            backgroundColor: iconBg,
            color: iconInk,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {isImminent ? <Bell size={17} /> : <Clock size={17} />}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: chipInk,
                backgroundColor: chipBg,
                padding: '3px 10px',
                borderRadius: '9999px',
              }}
            >
              {modeLabel}
            </span>
            <span style={{ fontSize: '14px', fontWeight: 600, color: ink }}>
              {partnerLabel === 'Doctor' ? 'With' : 'For'} {partnerName}
            </span>
          </div>
          <p style={{ margin: '3px 0 0', fontSize: '13px', color: muted, fontWeight: 500 }}>
            {timeStatus}
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {showCheckIn && (
          <button
            onClick={async () => {
              requestNotificationPermission();
              try {
                await appointmentsApi.checkIn(activeAppointment.id);
                await checkUpcomingAppointments();
              } catch {
                navigate('/appointments');
              }
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: 'transparent',
              color: secondaryInk,
              border: `1px solid ${secondaryBorder}`,
              borderRadius: '9999px',
              padding: '7px 14px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'background-color 160ms ease, border-color 160ms ease',
            }}
            onMouseEnter={e => {
              e.currentTarget.style.backgroundColor = isImminent
                ? 'rgba(255, 255, 255, 0.08)'
                : 'rgba(15, 118, 110, 0.06)';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.backgroundColor = 'transparent';
            }}
          >
            <Clock size={14} />
            <span>Check in</span>
          </button>
        )}
        <button
          onClick={() => {
            requestNotificationPermission();
            if (activeAppointment.consultationType === 'VIDEO') {
              navigate(`/consultation/${activeAppointment.id}`);
            } else {
              navigate('/appointments');
            }
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            backgroundColor: primaryBg,
            color: primaryInk,
            border: 'none',
            borderRadius: '9999px',
            padding: '8px 18px',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'box-shadow 160ms ease, transform 160ms ease',
          }}
          onMouseEnter={e => {
            e.currentTarget.style.boxShadow = isImminent
              ? '0 6px 18px rgba(15, 118, 110, 0.35)'
              : '0 6px 18px rgba(15, 118, 110, 0.28)';
          }}
          onMouseLeave={e => {
            e.currentTarget.style.boxShadow = 'none';
          }}
        >
          {activeAppointment.consultationType === 'VIDEO' ? <Video size={15} /> : <Clock size={15} />}
          <span>{joinLabel}</span>
          <ArrowRight size={14} />
        </button>

        <button
          onClick={() => setDismissedApptId(activeAppointment.id)}
          title="Dismiss reminder"
          style={{
            background: 'transparent',
            border: 'none',
            color: muted,
            cursor: 'pointer',
            padding: '6px',
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'background-color 160ms ease',
          }}
          onMouseEnter={e => {
            e.currentTarget.style.backgroundColor = isImminent
              ? 'rgba(255, 255, 255, 0.1)'
              : 'rgba(15, 23, 42, 0.05)';
          }}
          onMouseLeave={e => {
            e.currentTarget.style.backgroundColor = 'transparent';
          }}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
};

