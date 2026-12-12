import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageTransition } from '../motion/PageTransition';
import {
  Video, PlusCircle, Upload, FileText, Pill, ArrowRight, Check, ChevronRight,
  Loader2, Calendar, AlertCircle, Sparkles,
} from 'lucide-react';
import type { Appointment, PatientProfile, Prescription, User, ConsultationSession } from '../types';
import { appointmentsApi, prescriptionsApi, profileApi, consultationsApi } from '../services/api';
import { MeetingSummaryModal } from './MeetingSummaryModal';
import {
  isAppointmentExpired,
  isAppointmentLive,
  isAppointmentUpcoming,
  formatAppointmentSlot,
  formatTimeRelative,
} from '../utils/appointmentStatus';

interface PatientDashboardProps {
  currentUser: User;
}

/** Context title derived from the patient's state. Replaces the generic greeting
 *  so the h1 says something useful (period or state) instead of "Hello, {firstName}". */
function dashboardContext(next: Appointment | null, latestMissed: Appointment | null): string {
  if (next) {
    if (isAppointmentLive(next.slotAt, next.status)) return 'You have a visit right now';
    const when = formatAppointmentSlot(next.slotAt);
    if (when.startsWith('Today')) return 'You have a visit today';
    if (when.startsWith('Tomorrow')) return 'You have a visit tomorrow';
    return 'Your next visit';
  }
  if (latestMissed) return 'Review your missed visit';
  return 'Nothing scheduled right now';
}

const FONT = "'Space Grotesk', ui-sans-serif, system-ui, sans-serif";

/** Sentence-case quiet eyebrow replacing the old uppercase-tracked `cap` style.
 *  The skill flags `NAVIGATION` / `WHAT YOU TOLD US` wide-tracking labels as slop. */
const eyebrow: React.CSSProperties = {
  font: `500 12px ${FONT}`, color: '#8aa39d', letterSpacing: 0,
};

const formatSlot = (slotAt?: string | null) => (slotAt ? formatAppointmentSlot(slotAt) : '—');

export const PatientDashboard: React.FC<PatientDashboardProps> = ({ currentUser }) => {
  const navigate = useNavigate();

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSummaryAppt, setSelectedSummaryAppt] = useState<Appointment | null>(null);
  const [completedSessions, setCompletedSessions] = useState<Record<string, ConsultationSession>>({});

  useEffect(() => {
    setLoading(true);
    /* Profile fetch is fire-and-forget so the dashboard renders even if it 404s
     * (e.g. a brand-new account that hasn't saved a profile yet). */
    Promise.all([appointmentsApi.mine(), prescriptionsApi.mine()])
      .then(([appts, rx]) => { setAppointments(appts); setPrescriptions(rx); })
      .catch(() => {})
      .finally(() => setLoading(false));
    profileApi.get().then(setProfile).catch(() => setProfile(null));
  }, [currentUser]);

  const signedPrescriptions = useMemo(() => prescriptions.filter(r => r.status === 'SIGNED'), [prescriptions]);

  // Upcoming includes only strictly active or future appointments (live now or upcoming in future)
  const upcoming = useMemo(
    () => appointments
      .filter(a => isAppointmentLive(a.slotAt, a.status) || isAppointmentUpcoming(a.slotAt, a.status))
      .sort((a, b) => (a.slotAt && b.slotAt ? a.slotAt.localeCompare(b.slotAt) : 0)),
    [appointments]);

  // Missed/expired visits
  const missedVisits = useMemo(
    () => appointments
      .filter(a => isAppointmentExpired(a.slotAt, a.status))
      .sort((a, b) => (a.slotAt && b.slotAt ? b.slotAt.localeCompare(a.slotAt) : 0)),
    [appointments]);

  // Completed video visits (for consultation notes and AI session summaries)
  const completedVisits = useMemo(
    () => appointments
      .filter(a => a.status === 'COMPLETED' && a.consultationType === 'VIDEO')
      .sort((a, b) => (a.slotAt && b.slotAt ? b.slotAt.localeCompare(a.slotAt) : 0)),
    [appointments]);

  // All past visits (completed, missed, cancelled)
  const pastVisits = useMemo(
    () => appointments
      .filter(a => !isAppointmentLive(a.slotAt, a.status) && !isAppointmentUpcoming(a.slotAt, a.status))
      .sort((a, b) => (a.slotAt && b.slotAt ? b.slotAt.localeCompare(a.slotAt) : 0)),
    [appointments]);

  const next = upcoming[0] ?? null;
  const latestMissed = missedVisits[0] ?? null;
  const recentVisit = pastVisits[0] ?? null;

  useEffect(() => {
    if (completedVisits.length === 0) return;
    completedVisits.forEach(v => {
      if (!completedSessions[v.id]) {
        consultationsApi
          .getSession(v.id)
          .then(sess => {
            setCompletedSessions(prev => ({ ...prev, [v.id]: sess }));
          })
          .catch(() => {
            /* Tolerated if session record is pending */
          });
      }
    });
  }, [completedVisits]);

  const todayLabel = useMemo(() =>
    new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
    []);

  const todos = useMemo(() => ([
    { id: 101, text: 'Complete your medical history', done: !!(profile?.bloodGroup || profile?.allergies || profile?.conditions) },
    { id: 102, text: 'Verify emergency contact', done: !!(profile?.emergencyContactPhone || currentUser?.phone) },
    { id: 103, text: 'Book your first consultation', done: appointments.length > 0 },
  ]), [profile, currentUser?.phone, appointments.length]);

  /* Health summary — reads from the patient profile fetched above. Each field falls back
   * to an em-dash when the patient hasn't saved it yet; clicking "Edit" jumps to /profile
   * where the full form lives. */
  const health = {
    bloodGroup: profile?.bloodGroup || '—',
    allergies: profile?.allergies || '—',
    conditions: profile?.conditions || '—',
    emergencyName: profile?.emergencyContactName || '—',
    emergencyPhone: profile?.emergencyContactPhone || currentUser?.phone || '',
  };

  /* Quick-action tiles point at routes that actually exist today. "Upload records" and
   * "View medical records" from the design brief would hit /records, which isn't built
   * yet — re-mapped to the booking flow (which accepts attachments) and the appointments
   * history (which is the closest thing to a records view). Swap these back in a future
   * PR when a dedicated /records page ships. */
  const quickActions = [
    { label: 'Book appointment', icon: <PlusCircle size={16} strokeWidth={1.75} />, action: () => navigate('/book') },
    { label: 'My appointments', icon: <FileText size={16} strokeWidth={1.75} />, action: () => navigate('/appointments') },
    { label: 'Prescriptions', icon: <Pill size={16} strokeWidth={1.75} />, action: () => navigate('/prescriptions') },
    { label: 'Upload records', icon: <Upload size={16} strokeWidth={1.75} />, action: () => navigate('/patient/records') },
  ];

  /* Small action pill — stays pill-shaped at this size (24px tall-ish controls), per the
   * skill's "radius by size" rule. The larger focal buttons and cards switch to nested
   * radius math (card 16, buttons 10). */
  const quickActionPill: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 8,
    background: '#fff', color: '#0b3f3a',
    border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: 9999,
    padding: '12px 20px',
    font: `500 13px ${FONT}`, cursor: 'pointer', fontFamily: FONT,
    transition: 'border-color 160ms ease, background-color 160ms ease',
  };

  return (
    <PageTransition>
      <style>{`
        .pd-wrap{width:94%;max-width:1680px;margin:0 auto;padding:40px clamp(20px,4vw,56px) 72px}
        .pd-zone{display:grid;grid-template-columns:70fr 30fr;gap:56px;align-items:start}
        .pd-margin{border-left:1px solid rgba(15, 23, 42, 0.09);padding-left:40px;position:sticky;top:24px}
        .pd-lists{display:grid;grid-template-columns:1fr 1fr;gap:48px}
        .pd-hgrid{display:grid;grid-template-columns:1fr 1fr;gap:20px}
        .pd-card-interactive{transition:border-color 160ms ease}
        .pd-card-interactive:hover{border-color:rgba(15, 23, 42, 0.24)}
        .pd-pill:hover{border-color:rgba(15, 23, 42, 0.24);background-color:#fafdfc}
        @media(max-width:1024px){.pd-zone{gap:40px}}
        @media(max-width:900px){.pd-zone{grid-template-columns:1fr;gap:36px}.pd-margin{border-left:0;padding-left:0;position:static}}
        @media(max-width:560px){.pd-lists{grid-template-columns:1fr;gap:28px}}
        /* "Live now" breath — justified motion: this is the single state
           where we genuinely want the user's eye, so one slow pulse (4s,
           opacity only) is honest, not decorative. Everything else still. */
        @keyframes pd-live-breath{0%,100%{opacity:1}50%{opacity:.55}}
        @media (prefers-reduced-motion: reduce){@keyframes pd-live-breath{0%,100%{opacity:1}}}
      `}</style>

      <div className="pd-wrap" style={{ color: '#0b3f3a', fontFamily: FONT }}>

        {/* Context header: period on top (quiet) + state-aware title (replaces
            the "Hello, Shivang." greeting, per the unslop rule that the h1
            should name the context, not greet the user). */}
        <header style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end',
          gap: 24, flexWrap: 'wrap', marginBottom: 40,
        }}>
          <div>
            <div style={{ ...eyebrow, marginBottom: 8 }}>{todayLabel}</div>
            <h1 style={{
              font: `600 32px/1.1 ${FONT}`, letterSpacing: '-0.02em', margin: 0,
            }}>
              {loading ? 'Your dashboard' : dashboardContext(next, latestMissed)}
            </h1>
          </div>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8,
            font: `400 14px ${FONT}`, color: '#52736d',
          }}>
            Feeling unwell?
            <button
              onClick={() => navigate('/book')}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', gap: 4,
                font: `500 14px ${FONT}`, color: '#0f766e', padding: 0,
              }}
            >
              Book a visit <ArrowRight size={14} strokeWidth={1.75} />
            </button>
          </div>
        </header>

        <div className="pd-zone">

          {/* ===== LEFT ===== */}
          <div>
            {/* Focal next-visit card — the dashboard's single moment. */}
            {loading ? (
              <div style={{
                background: '#fff', border: '1px solid rgba(15, 23, 42, 0.09)',
                borderRadius: 16, padding: 32, minHeight: 192,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#52736d',
              }}>
                <Loader2 size={18} className="animate-spin" style={{ marginRight: 8 }} strokeWidth={1.75} />
                Loading your next appointment
              </div>
            ) : next ? (
              <div className="pd-card-interactive" style={{
                padding: 32,
                background: '#fff', border: '1px solid rgba(15, 23, 42, 0.09)',
                borderRadius: 16,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ font: `500 12px ${FONT}`, color: '#0f766e' }}>
                    {formatAppointmentSlot(next.slotAt)}
                  </span>
                  <span style={{ width: 3, height: 3, borderRadius: '50%', background: '#cdddd7' }} />
                  <span style={{ font: `500 12px ${FONT}`, color: isAppointmentLive(next.slotAt, next.status) ? '#059669' : '#8aa39d' }}>
                    {isAppointmentLive(next.slotAt, next.status) ? 'Live now, in session' : (formatTimeRelative(next.slotAt) || '')}
                  </span>
                </div>
                <div style={{
                  font: `600 24px ${FONT}`, letterSpacing: '-0.01em',
                  margin: '12px 0 4px',
                }}>
                  {next.doctorName}
                </div>
                <div style={{ font: `400 14px ${FONT}`, color: '#52736d' }}>
                  {next.doctorSpecialty}{next.doctorHospital ? `, ${next.doctorHospital}` : ''}
                </div>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  marginTop: 24, flexWrap: 'wrap',
                }}>
                  {next.consultationType === 'VIDEO' && isAppointmentLive(next.slotAt, next.status) && (
                    <button
                      onClick={() => navigate(`/consultation/${next.id}`)}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 8,
                        background: '#0f766e', color: '#fff', border: 'none',
                        borderRadius: 10, padding: '12px 20px',
                        font: `500 14px ${FONT}`, cursor: 'pointer',
                        transition: 'background-color 160ms ease',
                      }}
                      onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#0d655e')}
                      onMouseLeave={e => (e.currentTarget.style.backgroundColor = '#0f766e')}
                    >
                      <span style={{
                        width: 8, height: 8, borderRadius: '50%',
                        background: '#7ff0d4', animation: 'pd-live-breath 4s ease-in-out infinite',
                      }} />
                      <Video size={16} strokeWidth={1.75} /> Join video call
                    </button>
                  )}
                  <button
                    onClick={() => navigate(`/appointments/${next.id}`)}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6,
                      background: 'transparent', color: '#0b3f3a',
                      border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: 10,
                      padding: '12px 20px',
                      font: `500 14px ${FONT}`, cursor: 'pointer',
                      transition: 'border-color 160ms ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.24)')}
                    onMouseLeave={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.09)')}
                  >
                    View details
                  </button>
                </div>
              </div>
            ) : latestMissed ? (
              <div style={{
                padding: 32,
                background: '#fff', border: '1px solid #fecaca',
                borderRadius: 16,
                boxShadow: '0 2px 10px rgba(220, 38, 38, 0.04)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{
                    font: `500 12px ${FONT}`, color: '#b91c1c',
                    backgroundColor: '#fef2f2', border: '1px solid #fecaca',
                    padding: '3px 10px', borderRadius: 9999,
                    display: 'inline-flex', alignItems: 'center', gap: 5,
                  }}>
                    <AlertCircle size={13} /> Missed
                  </span>
                  <span style={{ font: `500 12px ${FONT}`, color: '#991b1b' }}>
                    {formatAppointmentSlot(latestMissed.slotAt)}, {formatTimeRelative(latestMissed.slotAt)}
                  </span>
                </div>
                <div style={{
                  font: `600 24px ${FONT}`, letterSpacing: '-0.01em',
                  margin: '14px 0 4px', color: '#0b3f3a',
                }}>
                  {latestMissed.doctorName}
                </div>
                <div style={{ font: `400 14px ${FONT}`, color: '#52736d' }}>
                  {latestMissed.doctorSpecialty}{latestMissed.doctorHospital ? `, ${latestMissed.doctorHospital}` : ''}
                </div>
                <div style={{
                  marginTop: 16, padding: '12px 16px', borderRadius: 10,
                  backgroundColor: '#fef2f2', border: '1px solid #fee2e2',
                  fontSize: '13px', color: '#991b1b', lineHeight: 1.5,
                }}>
                  The consultation window closed without you joining. Reschedule, or book another specialist.
                </div>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  marginTop: 20, flexWrap: 'wrap',
                }}>
                  <button
                    onClick={() => navigate('/book')}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 8,
                      background: '#0f766e', color: '#fff', border: 'none',
                      borderRadius: 10, padding: '12px 20px',
                      font: `500 14px ${FONT}`, cursor: 'pointer',
                      transition: 'background-color 160ms ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#0d655e')}
                    onMouseLeave={e => (e.currentTarget.style.backgroundColor = '#0f766e')}
                  >
                    <Calendar size={15} strokeWidth={1.75} /> Reschedule consultation
                  </button>
                  <button
                    onClick={() => navigate(`/appointments/${latestMissed.id}`)}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6,
                      background: 'transparent', color: '#0b3f3a',
                      border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: 10,
                      padding: '12px 20px',
                      font: `500 14px ${FONT}`, cursor: 'pointer',
                      transition: 'border-color 160ms ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.24)')}
                    onMouseLeave={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.09)')}
                  >
                    View details
                  </button>
                </div>
              </div>
            ) : (
              <div style={{
                padding: 32,
                background: '#fff', border: '1px dashed rgba(15, 23, 42, 0.16)',
                borderRadius: 16,
              }}>
                <div style={{
                  ...eyebrow, display: 'inline-flex', alignItems: 'center', gap: 6,
                  marginBottom: 8,
                }}>
                  <Calendar size={13} color="#0f766e" strokeWidth={1.75} /> Next appointment
                </div>
                <div style={{ font: `600 18px ${FONT}`, margin: '4px 0 8px' }}>
                  No appointments scheduled
                </div>
                <p style={{
                  font: `400 13px/1.5 ${FONT}`, color: '#52736d', margin: '0 0 16px',
                }}>
                  Start with a short triage. We&rsquo;ll classify urgency and recommend a specialty.
                </p>
                <button
                  onClick={() => navigate('/book')}
                  style={{
                    background: '#0f766e', color: '#fff', border: 'none',
                    borderRadius: 10, padding: '10px 20px',
                    font: `500 13px ${FONT}`, cursor: 'pointer',
                    transition: 'background-color 160ms ease',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#0d655e')}
                  onMouseLeave={e => (e.currentTarget.style.backgroundColor = '#0f766e')}
                >
                  Start symptom check
                </button>
              </div>
            )}

            {/* Quick actions */}
            <div style={{ marginTop: 36 }}>
              <div style={{ ...eyebrow, marginBottom: 16 }}>Quick actions</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {quickActions.map((a, i) => (
                  <button
                    key={i}
                    onClick={a.action}
                    className="pd-pill"
                    style={quickActionPill}
                  >
                    <span style={{ color: '#0f766e', display: 'inline-flex' }}>{a.icon}</span>
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Also coming up + Recent */}
            <div style={{ height: 1, background: '#e5efeb', margin: '36px 0 24px' }} />
            <div className="pd-lists">
              <div>
                <div style={{ ...eyebrow, marginBottom: 16 }}>Also coming up</div>
                {upcoming.slice(1, 4).map(a => (
                  <div key={a.id} style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
                    padding: '12px 0', borderBottom: '1px solid rgba(15, 23, 42, 0.09)',
                    font: `400 13px ${FONT}`, color: '#52736d', gap: 12,
                  }}>
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <span style={{ color: '#0b3f3a', fontWeight: 500 }}>{a.doctorName}</span>
                      <span style={{ display: 'block', color: '#8aa39d', fontSize: 12, marginTop: 2 }}>
                        {formatAppointmentSlot(a.slotAt)}
                      </span>
                    </span>
                    <span style={{ color: '#8aa39d', fontSize: 12, flexShrink: 0 }}>
                      {a.consultationType === 'VIDEO' ? 'Video' : 'In person'}
                    </span>
                  </div>
                ))}
                {upcoming.length <= 1 && (
                  <div style={{ font: `400 13px ${FONT}`, color: '#8aa39d' }}>
                    Nothing else scheduled
                  </div>
                )}
              </div>
              <div>
                <div style={{ ...eyebrow, marginBottom: 16 }}>Recent</div>
                {recentVisit ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                      <div style={{ font: `600 15px ${FONT}`, color: '#0b3f3a' }}>
                        {recentVisit.doctorName}
                      </div>
                      {isAppointmentExpired(recentVisit.slotAt, recentVisit.status) && (
                        <span style={{
                          fontSize: '11px', fontWeight: 600, color: '#b91c1c',
                          backgroundColor: '#fef2f2', border: '1px solid #fecaca',
                          padding: '2px 8px', borderRadius: 9999,
                        }}>
                          Missed
                        </span>
                      )}
                      {recentVisit.status === 'COMPLETED' && (
                        <span style={{
                          fontSize: '11px', fontWeight: 600, color: '#059669',
                          backgroundColor: '#ecfdf5', border: '1px solid rgba(15, 23, 42, 0.09)',
                          padding: '2px 8px', borderRadius: 9999,
                        }}>
                          Completed
                        </span>
                      )}
                      {recentVisit.status === 'CANCELLED' && (
                        <span style={{
                          fontSize: '11px', fontWeight: 600, color: '#6b7280',
                          backgroundColor: '#f3f4f6', border: '1px solid #e5e7eb',
                          padding: '2px 8px', borderRadius: 9999,
                        }}>
                          Cancelled
                        </span>
                      )}
                    </div>
                    <div style={{ font: `400 13px ${FONT}`, color: '#8aa39d' }}>
                      {recentVisit.doctorSpecialty}, {formatAppointmentSlot(recentVisit.slotAt)}
                    </div>
                    {recentVisit.status === 'COMPLETED' ? (
                      <button
                        onClick={() => setSelectedSummaryAppt(recentVisit)}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          background: 'none', border: 'none', cursor: 'pointer',
                          font: `500 13px ${FONT}`, color: '#0f766e',
                          marginTop: 12, padding: 0,
                        }}
                      >
                        Read summary <ArrowRight size={13} strokeWidth={1.75} />
                      </button>
                    ) : (
                      <button
                        onClick={() => navigate('/book')}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          background: 'none', border: 'none', cursor: 'pointer',
                          font: `500 13px ${FONT}`, color: '#0f766e',
                          marginTop: 12, padding: 0,
                        }}
                      >
                        Book again <ArrowRight size={13} strokeWidth={1.75} />
                      </button>
                    )}
                  </>
                ) : (
                  <div style={{ font: `400 13px ${FONT}`, color: '#8aa39d' }}>
                    No past visits yet
                  </div>
                )}
              </div>
            </div>

            {/* ===== Past consultations with AI-written summaries =====
                The old version had four sparkle icons, a nested "LangGraph
                AI Summary" pill, emoji labels, and a three-column
                label-colon snapshot grid. It read as a product-demo of its
                own features. New version: one sparkle on the section
                header, the summary as prose, follow-up as a quiet line. */}
            <div style={{ height: 1, background: '#dde9e5', margin: '36px 0 26px' }} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
                <div style={{ ...eyebrow, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={13} color="#0f766e" strokeWidth={1.75} /> Past consultations
                </div>
                {completedVisits.length > 0 && (
                  <span style={{ font: `400 12px ${FONT}`, color: '#8aa39d' }}>
                    {completedVisits.length} {completedVisits.length === 1 ? 'visit' : 'visits'} with a summary
                  </span>
                )}
              </div>

              {completedVisits.length === 0 ? (
                <div
                  style={{
                    padding: '20px 22px',
                    background: '#fff',
                    border: '1px dashed rgba(15, 23, 42, 0.16)',
                    borderRadius: 16,
                  }}
                >
                  <div style={{ font: `600 15px ${FONT}`, color: '#0b3f3a', marginBottom: 4 }}>
                    No completed video visits yet
                  </div>
                  <p style={{ font: `400 13px/1.5 ${FONT}`, color: '#52736d', margin: 0 }}>
                    After a video consultation ends, an AI-written summary of what you
                    and the doctor discussed will land here, alongside the prescribed
                    plan and follow-up.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {completedVisits.map(visit => {
                    const sess = completedSessions[visit.id];
                    const followUp = sess?.summaryFollowUp || 'Routine follow-up in 7–10 days.';

                    const isAuditOrPlaceholderNote = Boolean(
                      visit.notes &&
                        (visit.notes.startsWith('Video consultation completed. Summary generated') ||
                          /^\[(OVERRIDE|ACCEPT|COMPLETE|START|NO_SHOW)(\]|\s)/.test(visit.notes))
                    );

                    const wholeSummary =
                      sess?.summaryCommunication ||
                      (!isAuditOrPlaceholderNote && visit.notes ? visit.notes : '') ||
                      (sess?.summaryObservations && sess.summaryObservations.includes('\n\nClinical Observations')
                        ? sess.summaryObservations.split('\n\nClinical Observations')[0]
                        : '') ||
                      `Video consultation between ${currentUser.fullName} and ${visit.doctorName}. Condition reviewed and clinical guidance recorded.`;

                    return (
                      <div
                        key={visit.id}
                        style={{
                          backgroundColor: '#ffffff',
                          border: '1px solid rgba(15, 23, 42, 0.09)',
                          borderRadius: 14,
                          padding: '18px 20px',
                        }}
                      >
                        {/* Header: doctor + meta, no badges */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ font: `600 16px ${FONT}`, color: '#0b3f3a', letterSpacing: '-0.01em' }}>
                              {visit.doctorName}
                            </div>
                            <div style={{ font: `400 13px ${FONT}`, color: '#52736d', marginTop: 2 }}>
                              {visit.doctorSpecialty}
                              {visit.doctorHospital ? `, ${visit.doctorHospital}` : ''}
                            </div>
                          </div>
                          <div style={{
                            display: 'inline-flex', alignItems: 'center', gap: 6,
                            font: `400 12px ${FONT}`, color: '#8aa39d', flexShrink: 0,
                          }}>
                            {visit.consultationType === 'VIDEO' && <Video size={12} strokeWidth={1.75} />}
                            <span>
                              {visit.consultationType === 'VIDEO' ? 'Video call' : 'In person'} on {formatSlot(visit.slotAt)}
                            </span>
                          </div>
                        </div>

                        {/* The summary itself — prose, no chrome around it */}
                        <p style={{
                          margin: '0 0 14px',
                          font: `400 14px/1.6 ${FONT}`,
                          color: '#2d4b45',
                          whiteSpace: 'pre-line',
                          display: '-webkit-box',
                          WebkitLineClamp: 4,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}>
                          {wholeSummary}
                        </p>

                        {/* Follow-up + actions on one line */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                          <div style={{ font: `400 12px ${FONT}`, color: '#8aa39d' }}>
                            Follow-up: <span style={{ color: '#52736d' }}>{followUp}</span>
                          </div>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button
                              onClick={() => setSelectedSummaryAppt(visit)}
                              style={{
                                display: 'inline-flex', alignItems: 'center', gap: 5,
                                background: 'transparent', color: '#0b3f3a',
                                border: '1px solid rgba(15, 23, 42, 0.14)',
                                borderRadius: 10,
                                padding: '7px 14px',
                                font: `500 13px ${FONT}`, cursor: 'pointer',
                                transition: 'border-color 160ms ease',
                              }}
                              onMouseEnter={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.3)')}
                              onMouseLeave={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.14)')}
                            >
                              Read full summary
                            </button>
                            <button
                              onClick={() => navigate('/prescriptions')}
                              style={{
                                display: 'inline-flex', alignItems: 'center', gap: 5,
                                background: 'transparent', color: '#0f766e',
                                border: 'none', padding: '7px 10px',
                                font: `500 13px ${FONT}`, cursor: 'pointer',
                              }}
                            >
                              <Pill size={13} strokeWidth={1.75} /> Prescription
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* ===== RIGHT RAIL ===== */}
          <div className="pd-margin">
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
              marginBottom: 16,
            }}>
              <div style={eyebrow}>Your health summary</div>
              <button
                onClick={() => navigate('/profile')}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  font: `500 13px ${FONT}`, color: '#0f766e', padding: 0,
                }}
              >
                Edit
              </button>
            </div>
            <div className="pd-hgrid">
              {[
                { l: 'Blood group', v: health.bloodGroup, big: true },
                { l: 'Conditions', v: health.conditions },
                { l: 'Allergies', v: health.allergies },
                {
                  l: 'Emergency contact',
                  v: <>
                    {health.emergencyName}
                    {health.emergencyPhone && (
                      <><br /><span style={{ color: '#52736d', fontSize: 13 }}>{health.emergencyPhone}</span></>
                    )}
                  </>,
                },
              ].map((f, i) => (
                <div key={i}>
                  <div style={{
                    font: `500 12px ${FONT}`, color: '#8aa39d',
                    marginBottom: 6,
                  }}>
                    {f.l}
                  </div>
                  <div style={{
                    font: f.big ? `600 18px ${FONT}` : `500 14px/1.4 ${FONT}`,
                    color: '#0b3f3a',
                  }}>
                    {f.v}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ height: 1, background: '#e5efeb', margin: '28px 0 20px' }} />
            <div style={{ ...eyebrow, marginBottom: 14 }}>Worth a moment</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {todos.map(t => (
                <div
                  key={t.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 12,
                    font: `400 14px ${FONT}`,
                    color: t.done ? '#8aa39d' : '#0b3f3a',
                    textDecoration: t.done ? 'line-through' : 'none',
                  }}
                >
                  <span style={{
                    width: 16, height: 16, borderRadius: '50%', flexShrink: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    border: t.done ? 'none' : '1.5px solid #cbdbd5',
                    background: t.done ? '#0f766e' : 'transparent',
                  }}>
                    {t.done && <Check size={10} color="#fff" strokeWidth={3} />}
                  </span>
                  {t.text}
                </div>
              ))}
            </div>

            <div style={{ height: 1, background: '#e5efeb', margin: '24px 0 16px' }} />
            <div style={{
              display: 'flex', flexDirection: 'column', gap: 10,
              font: `400 13px ${FONT}`, color: '#52736d',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Consultations</span>
                <span style={{ color: '#0b3f3a', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {appointments.length}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Active prescriptions</span>
                <span style={{ color: '#0b3f3a', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {signedPrescriptions.length}
                </span>
              </div>
            </div>
            <button
              onClick={() => navigate('/patient/records')}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                background: 'none', border: 'none', cursor: 'pointer',
                font: `500 13px ${FONT}`, color: '#0f766e',
                marginTop: 16, padding: 0,
              }}
            >
              Open records <ChevronRight size={14} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>

      {selectedSummaryAppt && (
        <MeetingSummaryModal
          appointment={selectedSummaryAppt}
          onClose={() => setSelectedSummaryAppt(null)}
        />
      )}
    </PageTransition>
  );
};
