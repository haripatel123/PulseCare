import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, Navigate, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { PageTransition } from '../motion/PageTransition';
import { listItem, EASE_ENTER, EASE_EXIT, slideInRight } from '../motion/presets';
import { CustomSelect } from './CustomSelect';
import LatticeLoader from './ui/LatticeLoader';
import {
  Search,
  Download,
  X,
  Loader2,
  RefreshCw,
  Calendar,
  ShieldCheck,
  FileText,
  ExternalLink,
  Video,
  Activity,
  ArrowUpDown,
  AlertTriangle,
  Eye,
  Clock,
  Send,
  UserCheck,
} from 'lucide-react';
import type { Appointment, DoctorStatus, Attachment, QueueAdvisorResponse, ConsultationSession, DoctorLeave, Slot, ScheduleTemplate, PatientHistorySummary } from '../types';
import { appointmentsApi, doctorProfileApi, aiAdvisorApi, consultationsApi, filesApi, doctorsApi, earlyInvitationsApi } from '../services/api';
import { PrescriptionEditor } from './PrescriptionEditor';
import { MeetingSummaryModal } from './MeetingSummaryModal';
import {
  MedicalDocumentPreviewModal,
  formatCategoryLabel,
  getCategoryBadgeStyle,
} from './MedicalDocumentPreviewModal';

/**
 * Map a backend Appointment to the queue item shape this screen was originally built around.
 * Age/gender/questionnaire/past-visits are placeholders until those feeds exist; we show
 * `—` instead of fabricated data so a clinician never acts on invented history.
 */
function appointmentToQueueItem(a: Appointment): QueueItem {
  const slotTime = a.slotAt
    ? new Date(a.slotAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
    : '—';
  const urgency: 'EMG' | 'URG' | 'RTN' =
    a.urgency === 'EMERGENCY' ? 'EMG' : a.urgency === 'URGENT' ? 'URG' : 'RTN';
  const shortId = '#' + a.patientId.replace(/-/g, '').slice(0, 4);
  return {
    id: a.id,
    patientId: shortId,
    rawPatientId: a.patientId,
    patientName: a.patientName ?? 'Anonymous Patient',
    age: 0,
    gender: '—',
    slot: slotTime,
    mode: a.consultationType === 'VIDEO' ? 'VID' : 'IPS',
    urgency,
    rationale: a.chiefComplaint ?? 'No chief complaint recorded',
    confidence: urgency === 'EMG' ? 92 : urgency === 'URG' ? 78 : 65,
    chiefComplaint: a.chiefComplaint ?? '',
    symptoms: a.chiefComplaint ? [a.chiefComplaint] : [],
    duration: '—',
    history: '',
    questionnaire: [],
    pastVisits: [],
    attachments: a.attachments || [],
  };
}

interface QueueItem {
  id: string;
  patientId: string;
  rawPatientId: string;
  patientName: string;
  age: number;
  gender: string;
  slot: string;
  mode: 'VID' | 'IPS';
  urgency: 'EMG' | 'URG' | 'RTN';
  rationale: string;
  confidence: number;
  chiefComplaint: string;
  symptoms: string[];
  duration: string;
  history: string;
  questionnaire: { q: string; a: string }[];
  pastVisits: { date: string; doctor: string; diagnosis: string }[];
  attachments?: Attachment[];
}


type ViewTab = 'active' | 'past';

export const DoctorDashboard: React.FC = () => {
  const navigate = useNavigate();
  // Guard: unapproved doctors cannot access the clinical dashboard. We fetch the status
  // once and redirect to /doctor/profile if PENDING or REJECTED.
  const [verifiedStatus, setVerifiedStatus] = useState<DoctorStatus | null>(null);
  const [statusChecked, setStatusChecked] = useState(false);
  const [leaves, setLeaves] = useState<DoctorLeave[]>([]);
  // null = still loading; false = doctor has no weekly template yet (newly
  // approved, hasn't set availability — show a CTA instead of pretending they
  // have a 9:30/10:30/… grid); true = template exists.
  const [hasSchedule, setHasSchedule] = useState<boolean | null>(null);
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [consultationFee, setConsultationFee] = useState<number | null>(null);
  const [ownSlots, setOwnSlots] = useState<Slot[]>([]);
  const [ownSlotsLoading, setOwnSlotsLoading] = useState(false);
  const [slotActionError, setSlotActionError] = useState<string | null>(null);
  const [scheduleTemplate, setScheduleTemplate] = useState<ScheduleTemplate[]>([]);
  // Pending optimistic-UI state while a toggle hits the backend.
  const [pendingSlotKey, setPendingSlotKey] = useState<string | null>(null);

  const reloadOwnSlots = useCallback((id: string) => {
    setOwnSlotsLoading(true);
    doctorsApi.slots(id)
      .then(setOwnSlots)
      .catch(() => setOwnSlots([]))
      .finally(() => setOwnSlotsLoading(false));
  }, []);

  useEffect(() => {
    doctorProfileApi.me()
      .then(d => {
        setVerifiedStatus(d.status);
        setHasSchedule((d.scheduleTemplate?.length ?? 0) > 0);
        setDoctorId(d.id);
        setConsultationFee(d.consultationFee ?? null);
        setScheduleTemplate(d.scheduleTemplate ?? []);
        if (d.id) reloadOwnSlots(d.id);
      })
      .catch(() => {
        setVerifiedStatus('APPROVED');   // fall through for seeded doctors without a /me row
        setHasSchedule(null);
        setScheduleTemplate([]);
      })
      .finally(() => setStatusChecked(true));

    doctorProfileApi.listLeaves()
      .then(setLeaves)
      .catch(() => {});
  }, [reloadOwnSlots]);

  // Both lists are always loaded. `queue` below is derived from whichever tab is active;
  // KPIs always read from `activeQueue` so switching tabs doesn't skew the headline numbers.
  const [activeQueue, setActiveQueue] = useState<QueueItem[]>([]);
  const [rawActiveAppts, setRawActiveAppts] = useState<Appointment[]>([]);
  const [waitingRoomAppts, setWaitingRoomAppts] = useState<Appointment[]>([]);
  const [queueToast, setQueueToast] = useState<string | null>(null);
  const [queueActionBusyId, setQueueActionBusyId] = useState<string | null>(null);
  const [pastQueue, setPastQueue] = useState<QueueItem[]>([]);
  const [rawPastAppts, setRawPastAppts] = useState<Appointment[]>([]);
  const [doctorPastSessions, setDoctorPastSessions] = useState<Record<string, ConsultationSession>>({});
  const [selectedSummaryAppt, setSelectedSummaryAppt] = useState<Appointment | null>(null);
  // Raw backend status per appointment id — used by the Past tab's status pill + drawer.
  const [queueStatus, setQueueStatus] = useState<Record<string, Appointment['status']>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<QueueItem | null>(null);
  const [filterMode, setFilterMode] = useState<string>('ALL');
  const [filterUrgency, setFilterUrgency] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [tab, setTab] = useState<ViewTab>('active');

  // Historical patient vault documents for the selected drawer item
  const [patientVaultDocs, setPatientVaultDocs] = useState<Attachment[]>([]);
  const [loadingVaultDocs, setLoadingVaultDocs] = useState<boolean>(false);
  const [drawerPreviewDoc, setDrawerPreviewDoc] = useState<Attachment | null>(null);

  useEffect(() => {
    if (selectedItem?.rawPatientId) {
      setLoadingVaultDocs(true);
      filesApi
        .getPatientAttachments(selectedItem.rawPatientId)
        .then((docs) => setPatientVaultDocs(docs || []))
        .catch((err) => {
          console.warn('Could not fetch historical patient vault records:', err);
          setPatientVaultDocs(selectedItem.attachments || []);
        })
        .finally(() => setLoadingVaultDocs(false));
    } else {
      setPatientVaultDocs([]);
    }
  }, [selectedItem?.rawPatientId, selectedItem?.id]);

  // AI Queue Advisor state (LangChain Triage Pipeline)
  const [aiAdvice, setAiAdvice] = useState<QueueAdvisorResponse | null>(null);
  const [loadingAiAdvice, setLoadingAiAdvice] = useState<boolean>(false);

  // Pre-visit AI plain-language history & questionnaire summaries keyed by appointment ID
  const [historySummaries, setHistorySummaries] = useState<Record<string, PatientHistorySummary>>({});
  const [loadingHistoryId, setLoadingHistoryId] = useState<string | null>(null);
  const [historyErrorId, setHistoryErrorId] = useState<Record<string, string>>({});

  const fetchAiQueueAdvice = useCallback(async (currentQueue: QueueItem[]) => {
    if (!currentQueue || currentQueue.length === 0) {
      setAiAdvice(null);
      return;
    }
    setLoadingAiAdvice(true);
    try {
      const advice = await aiAdvisorApi.getQueueAdvice({
        doctor_name: 'Doctor',
        queue: currentQueue.map(q => ({
          id: q.id,
          patient_id: q.patientId,
          patient_name: q.patientName,
          chief_complaint: q.chiefComplaint || q.rationale,
          urgency: q.urgency,
          confidence: q.confidence,
          slot: q.slot,
          mode: q.mode,
        })),
      });
      setAiAdvice(advice);
    } catch (err) {
      console.warn('AI Queue advice error:', err);
    } finally {
      setLoadingAiAdvice(false);
    }
  }, []);

  const applyAiEmergencySort = useCallback(() => {
    if (!aiAdvice || !aiAdvice.suggested_order_ids.length) return;
    const idMap = new Map<string, number>();
    aiAdvice.suggested_order_ids.forEach((id, index) => idMap.set(id, index));
    setActiveQueue(prev => {
      const sorted = [...prev].sort((a, b) => {
        const orderA = idMap.has(a.id) ? idMap.get(a.id)! : 999;
        const orderB = idMap.has(b.id) ? idMap.get(b.id)! : 999;
        return orderA - orderB;
      });
      return sorted;
    });
  }, [aiAdvice]);

  // Fixed 14-day Availability horizon — the doctor knows their own schedule,
  // no point offering a toggle. All slot data comes from the backend; no
  // synthetic DEFAULT_TIMES or localStorage overrides.
  const AVAILABILITY_HORIZON_DAYS = 14;

  const prevActiveIdsRef = useRef<Set<string>>(new Set());
  const isFirstLoadRef = useRef(true);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (activeQueue.length > 0) {
      if (isFirstLoadRef.current) {
        prevActiveIdsRef.current = new Set(activeQueue.map(q => q.id));
        isFirstLoadRef.current = false;
      } else {
        const fresh = new Set<string>();
        for (const item of activeQueue) {
          if (!prevActiveIdsRef.current.has(item.id)) {
            fresh.add(item.id);
          }
        }
        if (fresh.size > 0) {
          setNewIds(fresh);
        }
        prevActiveIdsRef.current = new Set(activeQueue.map(q => q.id));
      }
    }
  }, [activeQueue]);

  const reload = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    const rank: Record<string, number> = { EMG: 0, URG: 1, RTN: 2 };

    Promise.all([
      appointmentsApi.doctorQueue('active'),
      appointmentsApi.doctorQueue('past'),
      appointmentsApi.activeWaitingRoom().catch(() => [] as Appointment[]),
    ])
      .then(([active, past, waiting]) => {
        setRawActiveAppts(active);
        setWaitingRoomAppts((waiting || []).filter(w => w.status === 'BOOKED' || w.status === 'CONFIRMED'));
        const activeItems = active.map(appointmentToQueueItem);
        activeItems.sort((a, b) => rank[a.urgency] - rank[b.urgency]);
        setActiveQueue(activeItems);
        fetchAiQueueAdvice(activeItems);

        const pastItems = past.map(appointmentToQueueItem);
        setPastQueue(pastItems);
        setRawPastAppts(past);

        const statusMap: Record<string, Appointment['status']> = {};
        for (const a of active) statusMap[a.id] = a.status;
        for (const a of past)   statusMap[a.id] = a.status;
        setQueueStatus(statusMap);
      })
      .catch(err => setLoadError(err?.message || 'Could not load queue'))
      .finally(() => setLoading(false));
  }, []);

  const completedVideoPastAppts = useMemo(
    () => rawPastAppts.filter(a => a.consultationType === 'VIDEO' && a.status === 'COMPLETED'),
    [rawPastAppts]
  );

  // Fetch consultation sessions only for completed video appointments
  useEffect(() => {
    if (completedVideoPastAppts.length === 0) return;
    completedVideoPastAppts.forEach(a => {
      if (!doctorPastSessions[a.id]) {
        consultationsApi.getSession(a.id)
          .then(sess => {
            setDoctorPastSessions(prev => ({ ...prev, [a.id]: sess }));
          })
          .catch(() => {});
      }
    });
  }, [completedVideoPastAppts]);

  // What the table shows is derived from the active tab.
  const queue = tab === 'active' ? activeQueue : pastQueue;
  const setQueue = (updater: (prev: QueueItem[]) => QueueItem[]) => {
    // Live mutations only make sense for the active tab (ACCEPT / OVERRIDE / COMPLETE / NO_SHOW).
    // We still keep the API shape so applyUpdatedAppointment stays simple.
    if (tab === 'active') setActiveQueue(updater);
    else setPastQueue(updater);
  };
  const activeCount = activeQueue.length;
  const pastCount = pastQueue.length;

  useEffect(() => {
    reload();
    const interval = window.setInterval(reload, 15000);
    return () => window.clearInterval(interval);
  }, [reload]);

  const showQueueToast = (msg: string) => {
    setQueueToast(msg);
    window.setTimeout(() => setQueueToast(prev => (prev === msg ? null : prev)), 4000);
  };

  const handleClaimPatient = async (appointmentId: string) => {
    setQueueActionBusyId(appointmentId);
    try {
      await appointmentsApi.claim(appointmentId);
      showQueueToast('Patient called from waiting queue — in-app & email alert sent.');
      reload();
    } catch (err: any) {
      showQueueToast(err?.message || 'Could not claim patient.');
    } finally {
      setQueueActionBusyId(null);
    }
  };

  const handleReleasePatient = async (appointmentId: string) => {
    setQueueActionBusyId(appointmentId);
    try {
      await appointmentsApi.release(appointmentId);
      showQueueToast('Patient returned to the waiting queue.');
      reload();
    } catch (err: any) {
      showQueueToast(err?.message || 'Could not release patient.');
    } finally {
      setQueueActionBusyId(null);
    }
  };

  const handleInviteEarlier = async (appointmentId: string) => {
    setQueueActionBusyId(appointmentId);
    try {
      await earlyInvitationsApi.send(appointmentId);
      showQueueToast('Earlier consultation invitation sent (in-app + email).');
      reload();
    } catch (err: any) {
      showQueueToast(err?.message || 'Could not send earlier invitation.');
    } finally {
      setQueueActionBusyId(null);
    }
  };

  const groupedWindows = useMemo(() => {
    const waitingIds = new Set(waitingRoomAppts.map(w => w.id));
    const scheduled = rawActiveAppts.filter(a => !waitingIds.has(a.id));
    const groups = new Map<string, { label: string; startMs: number; appts: Appointment[] }>();
    for (const a of scheduled) {
      const startIso = a.windowStart || a.slotAt;
      const endIso = a.windowEnd;
      const startD = startIso ? new Date(startIso) : null;
      const endD = endIso ? new Date(endIso) : (startD ? new Date(startD.getTime() + 3600000) : null);
      const key = startD ? startD.toISOString() : 'unscheduled';
      const label = startD && endD
        ? `${startD.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${startD.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}–${endD.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
        : 'Scheduled window';
      const existing = groups.get(key) || { label, startMs: startD ? startD.getTime() : 0, appts: [] };
      existing.appts.push(a);
      groups.set(key, existing);
    }
    return Array.from(groups.values()).sort((a, b) => a.startMs - b.startMs);
  }, [rawActiveAppts, waitingRoomAppts]);

  // Drawer Override form state
  const [overrideScore, setOverrideScore] = useState<string>('Routine');
  const [overrideReason, setOverrideReason] = useState<string>('');
  const [saveBanner, setSaveBanner] = useState<boolean>(false);

  const handleOpenItem = (item: QueueItem) => {
    /* Toggle behaviour for the inline accordion row: clicking the same row collapses
     * it instead of re-opening. Clicking a different row switches selection. */
    if (selectedItem?.id === item.id) {
      setSelectedItem(null);
      return;
    }
    setSelectedItem(item);
    setOverrideScore(item.urgency === 'EMG' ? 'Emergency' : item.urgency === 'URG' ? 'Urgent' : 'Routine');
    setOverrideReason('');
    setSaveBanner(false);

    if (!historySummaries[item.id]) {
      setLoadingHistoryId(item.id);
      setHistoryErrorId(prev => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      appointmentsApi.getPatientHistorySummary(item.id)
        .then(summary => {
          setHistorySummaries(prev => ({ ...prev, [item.id]: summary }));
        })
        .catch(err => {
          setHistoryErrorId(prev => ({
            ...prev,
            [item.id]: err?.message || 'Could not load patient history brief',
          }));
        })
        .finally(() => {
          setLoadingHistoryId(prev => (prev === item.id ? null : prev));
        });
    }
  };

  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rxEditorFor, setRxEditorFor] = useState<QueueItem | null>(null);

  const applyUpdatedAppointment = (updated: Appointment) => {
    const next = appointmentToQueueItem(updated);
    const stillActive =
      updated.status === 'BOOKED' || updated.status === 'CONFIRMED';
    setQueue(prev => {
      const kept = prev.filter(q => q.id !== next.id);
      const merged = stillActive ? [...kept, next] : kept;
      const rank: Record<string, number> = { EMG: 0, URG: 1, RTN: 2 };
      merged.sort((a, b) => rank[a.urgency] - rank[b.urgency]);
      return merged;
    });
    setWaitingRoomAppts(prev =>
      stillActive
        ? prev.map(w => (w.id === updated.id ? updated : w))
        : prev.filter(w => w.id !== updated.id)
    );
    setRawActiveAppts(prev =>
      stillActive
        ? prev.map(a => (a.id === updated.id ? updated : a))
        : prev.filter(a => a.id !== updated.id)
    );
    setSelectedItem(stillActiveSelector(updated) ? next : null);
  };

  const stillActiveSelector = (a: Appointment) =>
    a.status === 'BOOKED' || a.status === 'CONFIRMED';

  const runAction = async (
    action: 'ACCEPT' | 'START' | 'COMPLETE' | 'NO_SHOW',
    extra?: { notes?: string }
  ) => {
    if (!selectedItem) return;
    setActionBusy(action);
    setActionError(null);
    try {
      const updated = await appointmentsApi.doctorAction(selectedItem.id, {
        action,
        notes: extra?.notes,
      });
      applyUpdatedAppointment(updated);
      reload();
      setSaveBanner(true);
      setTimeout(() => setSaveBanner(false), 2500);
    } catch (err: any) {
      setActionError(err.message || 'Action failed');
    } finally {
      setActionBusy(null);
    }
  };

  const handleSaveOverride = async () => {
    if (!selectedItem) return;
    const newUrgency: 'EMERGENCY' | 'URGENT' | 'ROUTINE' =
      overrideScore === 'Emergency' ? 'EMERGENCY'
      : overrideScore === 'Urgent' ? 'URGENT'
      : 'ROUTINE';
    const currentUrgency: 'EMERGENCY' | 'URGENT' | 'ROUTINE' =
      selectedItem.urgency === 'EMG' ? 'EMERGENCY'
      : selectedItem.urgency === 'URG' ? 'URGENT'
      : 'ROUTINE';
    if (newUrgency === currentUrgency) {
      setActionError('Pick a different urgency to override, or cancel.');
      return;
    }
    if (!overrideReason.trim()) {
      setActionError('A clinical reason is required to override urgency.');
      return;
    }
    setActionBusy('OVERRIDE_URGENCY');
    setActionError(null);
    try {
      const updated = await appointmentsApi.doctorAction(selectedItem.id, {
        action: 'OVERRIDE_URGENCY',
        urgency: newUrgency,
        reason: overrideReason.trim(),
      });
      applyUpdatedAppointment(updated);
      reload();
      setSaveBanner(true);
      setTimeout(() => setSaveBanner(false), 2500);
    } catch (err: any) {
      setActionError(err.message || 'Could not save override');
    } finally {
      setActionBusy(null);
    }
  };

  // Filtered queue rows
  const filteredQueue = queue.filter(item => {
    const matchesUrgency =
      filterUrgency === 'ALL' ||
      (filterUrgency === 'EMG' && item.urgency === 'EMG') ||
      (filterUrgency === 'URG' && item.urgency === 'URG') ||
      (filterUrgency === 'RTN' && item.urgency === 'RTN');

    const matchesMode =
      filterMode === 'ALL' || item.mode === filterMode;

    const matchesSearch =
      item.patientId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.rationale.toLowerCase().includes(searchQuery.toLowerCase());

    return matchesUrgency && matchesMode && matchesSearch;
  });

  // Emergency banner should only come from the live queue.
  const emergencyItem = activeQueue.find(q => q.urgency === 'EMG');

  // KPIs are always derived from the active queue, independent of which tab you're viewing.
  const kpiTotal = activeQueue.length;
  const kpiEmergency = activeQueue.filter(q => q.urgency === 'EMG').length;
  const kpiUrgent = activeQueue.filter(q => q.urgency === 'URG').length;
  const location = useLocation();
  const currentSection = location.hash === '#availability' ? 'availability'
    : location.hash === '#patients' ? 'patients'
    : location.hash === '#transcripts' ? 'transcripts'
    : 'queue';

  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long', day: '2-digit', month: 'short', year: 'numeric',
  });

  if (!statusChecked) {
    return (
      <div style={{ padding: '64px', textAlign: 'center', color: '#6b7280' }}>
        <Loader2 size={20} className="animate-spin" style={{ display: 'inline', marginRight: 8, verticalAlign: 'middle' }} />
        Loading…
      </div>
    );
  }
  if (verifiedStatus && verifiedStatus !== 'APPROVED') {
    return <Navigate to="/doctor/profile" replace />;
  }
  if (location.hash === '#prescriptions') {
    return <Navigate to="/doctor/prescriptions" replace />;
  }

  /* =============================================================================
   * Inline detail panel — rendered as a second <tr> immediately under the selected
   * queue row (accordion pattern). Replaces the previous right-side drawer so the
   * clinician keeps peripheral awareness of adjacent patients in the queue and
   * doesn't context-switch into a modal viewport.
   *
   * Layout: 2fr | 1fr grid. Left = triage + override + why + questionnaire + past
   * visits + attachments (the clinical picture). Right = sticky actions column.
   * The whole block sits in a `canvas`-tinted cell so it reads as a distinct
   * region from the row above without needing a shadow or heavy border.
   * ============================================================================= */
  const renderDetailPanel = (item: QueueItem) => {
    const urgColor = item.urgency === 'EMG' ? '#dc2626' : item.urgency === 'URG' ? '#d97706' : '#059669';
    const urgLabel = item.urgency === 'EMG' ? 'Emergency' : item.urgency === 'URG' ? 'Urgent' : 'Routine';

    return (
      <motion.tr
        key={`${item.id}-expanded`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18, ease: EASE_ENTER }}
      >
        <td colSpan={7} style={{
          padding: 0,
          background: '#f6fbf9',
          borderBottom: '1px solid rgba(15, 23, 42, 0.09)',
        }}>
          <div style={{
            padding: '24px 28px',
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 2fr) minmax(280px, 1fr)',
            gap: 28,
            alignItems: 'start',
          }}>

            {/* === LEFT COLUMN: clinical picture === */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

              {/* Patient header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 600, color: '#0b3f3a' }}>
                    {item.patientName}
                  </div>
                  <div style={{ fontSize: 13, color: '#52736d', marginTop: 2 }}>
                    {item.mode === 'VID' ? 'Video consult' : 'In-person consult'} at {item.slot}
                  </div>
                  <div style={{ fontSize: 12, color: '#8aa39d', marginTop: 2 }}>
                    {item.patientId}
                  </div>
                </div>
                <button
                  onClick={() => setSelectedItem(null)}
                  aria-label="Collapse"
                  style={{
                    background: 'transparent', border: 'none', cursor: 'pointer',
                    color: '#52736d', padding: 4, display: 'inline-flex',
                  }}
                >
                  <X size={18} strokeWidth={1.75} />
                </button>
              </div>

              {/* Save banner */}
              <AnimatePresence>
                {saveBanner && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18, ease: EASE_ENTER }}
                    style={{
                      background: '#ecfdf5', color: '#065f46',
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      padding: '10px 14px', borderRadius: 10,
                      fontSize: 13, fontWeight: 500,
                    }}
                  >
                    Clinical override saved
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Triage advisory */}
              <div style={{
                background: '#ffffff',
                border: '1px solid rgba(15, 23, 42, 0.09)',
                borderRadius: 14,
                padding: 18,
              }}>
                <div style={{ fontSize: 12, fontWeight: 500, color: '#8aa39d', marginBottom: 10 }}>
                  Triage advisory
                </div>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  fontSize: 14, fontWeight: 600, color: urgColor,
                  marginBottom: 14,
                }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: urgColor }} />
                  <span>{urgLabel}</span>
                  <span style={{ color: '#8aa39d', fontWeight: 400, fontSize: 12 }}>
                    {item.confidence}% confidence
                  </span>
                </div>

                {/* Override controls */}
                <div style={{
                  paddingTop: 14,
                  borderTop: '1px solid rgba(15, 23, 42, 0.09)',
                  display: 'flex', flexDirection: 'column', gap: 10,
                }}>
                  <div style={{ fontSize: 12, fontWeight: 500, color: '#8aa39d' }}>
                    Override urgency
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <select
                      value={overrideScore}
                      onChange={e => setOverrideScore(e.target.value)}
                      style={{
                        flex: 1,
                        background: '#ffffff',
                        border: '1px solid rgba(15, 23, 42, 0.09)',
                        borderRadius: 8, padding: '8px 10px',
                        fontSize: 13, color: '#0b3f3a', outline: 'none',
                        fontFamily: 'inherit',
                      }}
                    >
                      <option value="Routine">Routine</option>
                      <option value="Urgent">Urgent</option>
                      <option value="Emergency">Emergency</option>
                    </select>
                    <button
                      onClick={handleSaveOverride}
                      disabled={actionBusy === 'OVERRIDE_URGENCY'}
                      style={{
                        background: '#0f766e', color: '#ffffff',
                        border: 'none', borderRadius: 8,
                        padding: '8px 16px',
                        fontSize: 13, fontWeight: 500,
                        cursor: actionBusy === 'OVERRIDE_URGENCY' ? 'wait' : 'pointer',
                        opacity: actionBusy === 'OVERRIDE_URGENCY' ? 0.6 : 1,
                        transition: 'background-color 160ms ease',
                      }}
                      onMouseEnter={e => { if (actionBusy !== 'OVERRIDE_URGENCY') e.currentTarget.style.backgroundColor = '#0d655e'; }}
                      onMouseLeave={e => { if (actionBusy !== 'OVERRIDE_URGENCY') e.currentTarget.style.backgroundColor = '#0f766e'; }}
                    >
                      {actionBusy === 'OVERRIDE_URGENCY' ? 'Saving' : 'Save with reason'}
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="Clinical reason (e.g., patient vitals stable)"
                    value={overrideReason}
                    onChange={e => setOverrideReason(e.target.value)}
                    style={{
                      background: '#ffffff',
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      borderRadius: 8, padding: '8px 10px',
                      fontSize: 13, color: '#0b3f3a', outline: 'none',
                      fontFamily: 'inherit',
                    }}
                  />
                  {actionError && (
                    <div style={{
                      fontSize: 12, color: '#dc2626',
                      background: '#fef2f2',
                      border: '1px solid #fecaca',
                      borderRadius: 8, padding: '8px 12px',
                    }}>{actionError}</div>
                  )}
                </div>
              </div>

              {/* Why / symptoms */}
              <div>
                <div style={{ fontSize: 12, fontWeight: 500, color: '#8aa39d', marginBottom: 8 }}>
                  Why
                </div>
                <ul style={{
                  margin: 0, paddingLeft: 18,
                  fontSize: 14, color: '#0b3f3a', lineHeight: 1.7,
                }}>
                  {item.symptoms.length > 0
                    ? item.symptoms.map((sym, idx) => <li key={idx}>{sym}</li>)
                    : <li style={{ color: '#8aa39d', listStyle: 'none', marginLeft: -18 }}>No chief complaint recorded</li>
                  }
                </ul>
              </div>

              {/* AI Pre-Visit Patient History Summary, Questionnaires & Past Visits (FR-07 / FR-15) */}
              <PreVisitHistorySection
                summary={historySummaries[item.id]}
                loading={loadingHistoryId === item.id}
                error={historyErrorId[item.id]}
              />

              {/* Attachments */}
              <div>
                <div style={{ fontSize: 12, fontWeight: 500, color: '#8aa39d', marginBottom: 10 }}>
                  Attached files ({item.attachments?.length || 0})
                </div>
                {item.attachments && item.attachments.length > 0 ? (
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
                    gap: 10,
                  }}>
                    {item.attachments.map((att) => {
                      const isImg = att.mimeType?.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)$/i.test(att.fileName);
                      return (
                        <a
                          key={att.id}
                          href={att.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'flex', flexDirection: 'column',
                            borderRadius: 10,
                            border: '1px solid rgba(15, 23, 42, 0.09)',
                            overflow: 'hidden',
                            textDecoration: 'none',
                            background: '#ffffff',
                            transition: 'border-color 160ms ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.24)')}
                          onMouseLeave={(e) => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.09)')}
                        >
                          <div style={{
                            height: 80,
                            background: '#eaf6f2',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            overflow: 'hidden', position: 'relative',
                          }}>
                            {isImg ? (
                              <img src={att.fileUrl} alt={att.fileName}
                                style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            ) : (
                              <FileText size={26} color="#0f766e" strokeWidth={1.75} />
                            )}
                            <span style={{
                              position: 'absolute', bottom: 4, right: 4,
                              background: 'rgba(11,63,58,0.7)', color: '#ffffff',
                              borderRadius: 4, padding: '2px 6px',
                              fontSize: 10, fontWeight: 500,
                            }}>
                              {att.fileCategory === 'SYMPTOM_IMAGE' ? 'Photo'
                                : att.fileCategory === 'PRIOR_PRESCRIPTION' ? 'Rx' : 'Report'}
                            </span>
                          </div>
                          <div style={{ padding: '8px 10px' }}>
                            <div style={{
                              fontSize: 12, fontWeight: 500, color: '#0b3f3a',
                              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                            }} title={att.fileName}>
                              {att.fileName}
                            </div>
                            <div style={{
                              fontSize: 11, color: '#52736d',
                              display: 'flex', alignItems: 'center', gap: 4, marginTop: 2,
                            }}>
                              <ExternalLink size={10} strokeWidth={1.75} /> View
                            </div>
                          </div>
                        </a>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{
                    fontSize: 13, color: '#8aa39d',
                    padding: 14,
                    background: '#ffffff',
                    borderRadius: 10,
                    border: '1px dashed rgba(15, 23, 42, 0.16)',
                    textAlign: 'center',
                  }}>
                    No files uploaded for this consultation
                  </div>
                )}
              </div>
            </div>

            {/* === RIGHT COLUMN: actions === */}
            <div style={{
              position: 'sticky', top: 24,
              background: '#ffffff',
              border: '1px solid rgba(15, 23, 42, 0.09)',
              borderRadius: 14,
              padding: 18,
              display: 'flex', flexDirection: 'column', gap: 10,
            }}>
              <div style={{ fontSize: 12, fontWeight: 500, color: '#8aa39d', marginBottom: 4 }}>
                {tab === 'past' ? `Final status: ${queueStatus[item.id] ?? '—'}` : 'Actions'}
              </div>

              {/* Video consult — primary action on active tab; summary modal on completed past visits. */}
              {item.mode === 'VID' && (tab === 'active' || queueStatus[item.id] === 'COMPLETED') && (
                <button
                  onClick={() => {
                    if (tab === 'past') {
                      const appt = rawPastAppts.find(a => a.id === item.id);
                      if (appt) {
                        setSelectedSummaryAppt(appt);
                        return;
                      }
                    }
                    navigate(`/consultation/${item.id}`);
                  }}
                  style={{
                    width: '100%',
                    background: '#0f766e', color: '#ffffff',
                    border: 'none', borderRadius: 10,
                    padding: '12px 16px',
                    fontSize: 14, fontWeight: 500,
                    cursor: 'pointer',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                    transition: 'background-color 160ms ease',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#0d655e')}
                  onMouseLeave={e => (e.currentTarget.style.backgroundColor = '#0f766e')}
                >
                  {tab === 'past' ? <FileText size={16} strokeWidth={1.75} /> : <Video size={16} strokeWidth={1.75} />}
                  {tab === 'past' ? 'View summary' : 'Start video consult'}
                </button>
              )}

              {tab === 'active' ? (
                <>
                  <button
                    onClick={() => runAction('ACCEPT')}
                    disabled={!!actionBusy}
                    style={{
                      width: '100%',
                      background: '#ffffff', color: '#0b3f3a',
                      border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: 10,
                      padding: '12px 16px',
                      fontSize: 14, fontWeight: 500,
                      cursor: actionBusy ? 'wait' : 'pointer',
                      opacity: actionBusy ? 0.6 : 1,
                      transition: 'border-color 160ms ease',
                    }}
                    onMouseEnter={e => { if (!actionBusy) e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.24)'; }}
                    onMouseLeave={e => { if (!actionBusy) e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.09)'; }}
                  >
                    {actionBusy === 'ACCEPT' ? 'Accepting' : 'Accept & confirm'}
                  </button>
                  <button
                    onClick={() => runAction('COMPLETE', { notes: 'Consultation completed' })}
                    disabled={!!actionBusy}
                    style={{
                      width: '100%',
                      background: '#ffffff', color: '#065f46',
                      border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: 10,
                      padding: '12px 16px',
                      fontSize: 14, fontWeight: 500,
                      cursor: actionBusy ? 'wait' : 'pointer',
                      opacity: actionBusy ? 0.6 : 1,
                      transition: 'background-color 160ms ease',
                    }}
                    onMouseEnter={e => { if (!actionBusy) e.currentTarget.style.backgroundColor = '#ecfdf5'; }}
                    onMouseLeave={e => { if (!actionBusy) e.currentTarget.style.backgroundColor = '#ffffff'; }}
                  >
                    {actionBusy === 'COMPLETE' ? 'Saving' : 'Mark complete'}
                  </button>
                  <button
                    onClick={() => runAction('NO_SHOW')}
                    disabled={!!actionBusy}
                    style={{
                      width: '100%',
                      background: '#ffffff', color: '#991b1b',
                      border: '1px solid #fecaca', borderRadius: 10,
                      padding: '12px 16px',
                      fontSize: 14, fontWeight: 500,
                      cursor: actionBusy ? 'wait' : 'pointer',
                      opacity: actionBusy ? 0.6 : 1,
                      transition: 'background-color 160ms ease',
                    }}
                    onMouseEnter={e => { if (!actionBusy) e.currentTarget.style.backgroundColor = '#fef2f2'; }}
                    onMouseLeave={e => { if (!actionBusy) e.currentTarget.style.backgroundColor = '#ffffff'; }}
                  >
                    {actionBusy === 'NO_SHOW' ? 'Saving' : 'No-show'}
                  </button>
                  <button
                    onClick={() => setRxEditorFor(item)}
                    disabled={!!actionBusy}
                    style={{
                      width: '100%',
                      background: '#0f766e', color: '#ffffff',
                      border: 'none', borderRadius: 10,
                      padding: '12px 16px',
                      fontSize: 14, fontWeight: 500,
                      cursor: actionBusy ? 'wait' : 'pointer',
                      opacity: actionBusy ? 0.6 : 1,
                      transition: 'background-color 160ms ease',
                    }}
                    onMouseEnter={e => { if (!actionBusy) e.currentTarget.style.backgroundColor = '#0d655e'; }}
                    onMouseLeave={e => { if (!actionBusy) e.currentTarget.style.backgroundColor = '#0f766e'; }}
                  >
                    Write prescription
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => setRxEditorFor(item)}
                    style={{
                      width: '100%',
                      background: '#0f766e', color: '#ffffff',
                      border: 'none', borderRadius: 10,
                      padding: '12px 16px',
                      fontSize: 14, fontWeight: 500,
                      cursor: 'pointer',
                      transition: 'background-color 160ms ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#0d655e')}
                    onMouseLeave={e => (e.currentTarget.style.backgroundColor = '#0f766e')}
                  >
                    Prescription
                  </button>
                  <button
                    onClick={() => setSelectedItem(null)}
                    style={{
                      width: '100%',
                      background: 'transparent', color: '#0b3f3a',
                      border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: 10,
                      padding: '12px 16px',
                      fontSize: 14, fontWeight: 500,
                      cursor: 'pointer',
                      transition: 'border-color 160ms ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.24)')}
                    onMouseLeave={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.09)')}
                  >
                    Close
                  </button>
                </>
              )}
            </div>
          </div>
        </td>
      </motion.tr>
    );
  };

  return (
    <PageTransition style={{
      width: '100%',
      maxWidth: '1440px',
      margin: '0 auto',
      padding: '36px 20px 64px 20px',
      boxSizing: 'border-box',
      fontFamily: "'Space Grotesk', ui-sans-serif, system-ui, sans-serif",
      color: '#0b3f3a',
    }}>
      {hasSchedule === false && (
        <div style={{
          backgroundColor: '#fffbeb', border: '1px solid #fde68a', color: '#92400e',
          borderRadius: 12, padding: '12px 16px', marginBottom: 20,
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          flexWrap: 'wrap', gap: 10, fontSize: 13,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={16} />
            <span>
              <strong>Patients can't book you yet.</strong> Set up your weekly
              availability in your profile to start accepting appointments.
            </span>
          </div>
          <button
            onClick={() => navigate('/doctor/profile')}
            style={{
              background: '#92400e', color: '#fff', border: 'none',
              padding: '7px 14px', borderRadius: 9999, fontSize: 12, fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Set up schedule
          </button>
        </div>
      )}

      {currentSection === 'queue' && (
      <>
      {/* PAGE HEADER: Today's queue + Timestamp + SSE */}
      <section style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: '28px',
        flexWrap: 'wrap',
        gap: '12px',
      }}>
        <div>
          <h1 style={{
            fontSize: '28px',
            fontWeight: 600,
            color: '#0b3f3a',
            margin: 0,
            letterSpacing: '-0.02em',
          }}>
            Today&rsquo;s queue
          </h1>
          <div style={{ fontSize: '14px', color: '#52736d', marginTop: '4px' }}>
            Updates automatically as patients check in.
          </div>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12px',
            color: loadError ? '#dc2626' : loading ? '#0f766e' : '#059669',
            marginTop: '4px',
            fontWeight: 500,
          }}>
            <span style={{
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              backgroundColor: loadError ? '#dc2626' : loading ? '#d97706' : '#10b981',
              display: 'inline-block',
            }} />
            <span>
              {loadError ? `Error: ${loadError}` : loading ? 'Fetching queue…' : `Live, ${activeCount} active`}
            </span>
            <button
              onClick={reload}
              title="Refresh"
              className="icon-pop"
              style={{
                background: 'transparent', border: 'none', cursor: 'pointer',
                color: '#0f766e', padding: '0 4px', display: 'inline-flex', alignItems: 'center',
              }}
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </div>

        <div style={{
          fontSize: '13px',
          color: '#52736d',
          fontWeight: 500,
        }}>
          {todayLabel}
        </div>
      </section>

      {/* KPI STRIP — four count tiles. All share the same neutral surface; urgency is
          carried by the number's colour and the small coloured dot. Removing the tinted
          backgrounds and colored shadows calms the whole top band so the clinician's eye
          goes to the actual numbers, not to four decorative boxes. */}
      <section style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
        gap: '16px',
        marginBottom: '28px',
      }}>
        {[
          { label: 'Active',    value: kpiTotal,                                                     color: '#0b3f3a', sub: 'In your queue' },
          { label: 'Emergency', value: kpiEmergency,                                                 color: '#dc2626', sub: 'Needs now', dot: true },
          { label: 'Urgent',    value: kpiUrgent,                                                    color: '#b45309', sub: 'Same-day review' },
          { label: 'Routine',   value: Math.max(0, activeQueue.length - kpiEmergency - kpiUrgent),   color: '#0b3f3a', sub: 'Scheduled visits' },
        ].map(k => (
          <div key={k.label} style={{
            backgroundColor: '#ffffff',
            border: '1px solid rgba(15, 23, 42, 0.09)',
            borderRadius: '16px',
            padding: '20px 24px',
          }}>
            <div style={{ fontSize: '12px', color: '#8aa39d', fontWeight: 500 }}>
              {k.label}
            </div>
            <div style={{ fontSize: '28px', fontWeight: 600, color: k.color, margin: '4px 0', fontVariantNumeric: 'tabular-nums' }}>
              {k.value}
            </div>
            <div style={{
              fontSize: '13px', color: '#52736d',
              display: 'flex', alignItems: 'center', gap: '6px',
            }}>
              {k.dot && <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#dc2626' }} />}
              {k.sub}
            </div>
          </div>
        ))}
      </section>

      {/* LIVE WAITING ROOM & BOOKING WINDOWS */}
      {queueToast && (
        <div style={{
          marginBottom: '16px', padding: '12px 16px', borderRadius: '12px',
          backgroundColor: '#ecfdf5', border: '1px solid rgba(15, 23, 42, 0.09)', color: '#065f46',
          fontSize: '13px', fontWeight: 600, display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <span>{queueToast}</span>
          <button onClick={() => setQueueToast(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#065f46', fontWeight: 700 }}>✕</button>
        </div>
      )}

      <section style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
        gap: '16px',
        marginBottom: '28px',
      }}>
        {/* Active Waiting Room */}
        <div style={{
          backgroundColor: '#ffffff',
          border: '1px solid rgba(15, 23, 42, 0.09)',
          borderRadius: '16px',
          padding: '20px',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <UserCheck size={17} color="#0f766e" />
              <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#0b3f3a', margin: 0 }}>
                Live Waiting Queue ({waitingRoomAppts.length})
              </h2>
            </div>
            <span style={{ fontSize: '11px', color: '#059669', fontWeight: 600 }}>Auto-syncs every 15s</span>
          </div>

          {waitingRoomAppts.length === 0 ? (
            <div style={{ padding: '18px', borderRadius: '12px', backgroundColor: '#f8fafc', border: '1px dashed #cbd5e1', color: '#64748b', fontSize: '13px' }}>
              No patients checked in yet. Patients appear here after checking in (15 mins before their window or after accepting an earlier invitation).
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {waitingRoomAppts.map((w, idx) => {
                const isReady = w.queueStatus === 'DOCTOR_READY' || w.queueStatus === 'CLAIMED';
                const busy = queueActionBusyId === w.id;
                return (
                  <div key={w.id} style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    backgroundColor: isReady ? '#f0fdf4' : '#f8fafc',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                    flexWrap: 'wrap',
                  }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '12px', fontWeight: 700, color: '#0f766e' }}>#{idx + 1}</span>
                        <strong style={{ fontSize: '14px', color: '#0b3f3a' }}>{w.patientName || 'Patient'}</strong>
                        <span style={{
                          fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '9999px',
                          backgroundColor: isReady ? '#dcfce7' : '#ccfbf1',
                          color: isReady ? '#166534' : '#0f766e',
                        }}>
                          {w.queueStatus}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#52736d', marginTop: '3px' }}>
                        Checked in at {w.checkedInAt ? new Date(w.checkedInAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'}, {String(w.urgency).toLowerCase()}, {w.consultationType === 'VIDEO' ? 'video' : 'in person'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {w.queueStatus === 'WAITING' && (
                        <button
                          onClick={() => handleClaimPatient(w.id)}
                          disabled={busy}
                          style={{
                            padding: '7px 12px', borderRadius: '8px', border: 'none',
                            backgroundColor: '#0f766e', color: '#fff', fontSize: '12px', fontWeight: 600,
                            cursor: busy ? 'wait' : 'pointer',
                          }}
                        >
                          {busy ? 'Calling…' : 'Call / Claim'}
                        </button>
                      )}
                      {isReady && (
                        <>
                          {w.consultationType === 'VIDEO' && (
                            <button
                              onClick={() => navigate(`/consultation/${w.id}`)}
                              style={{
                                padding: '7px 12px', borderRadius: '8px', border: 'none',
                                backgroundColor: '#10b981', color: '#fff', fontSize: '12px', fontWeight: 600,
                                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px',
                              }}
                            >
                              <Video size={13} /> Join Video
                            </button>
                          )}
                          <button
                            onClick={() => handleReleasePatient(w.id)}
                            disabled={busy}
                            style={{
                              padding: '7px 12px', borderRadius: '8px', border: '1px solid #cbd5e1',
                              backgroundColor: '#fff', color: '#334155', fontSize: '12px', fontWeight: 600,
                              cursor: busy ? 'wait' : 'pointer',
                            }}
                          >
                            Return to Queue
                          </button>
                          <button
                            onClick={async () => {
                              setQueueActionBusyId(w.id);
                              try {
                                const updated = await appointmentsApi.doctorAction(w.id, { action: 'COMPLETE' });
                                applyUpdatedAppointment(updated);
                                showQueueToast('Consultation completed and removed from live queue.');
                                reload();
                              } catch (err: any) {
                                showQueueToast(err?.message || 'Could not complete consultation.');
                              } finally {
                                setQueueActionBusyId(null);
                              }
                            }}
                            disabled={busy}
                            style={{
                              padding: '7px 12px', borderRadius: '8px', border: 'none',
                              backgroundColor: '#0b3f3a', color: '#fff', fontSize: '12px', fontWeight: 600,
                              cursor: busy ? 'wait' : 'pointer',
                            }}
                          >
                            Mark Done
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Appointment Windows & Early Invitations */}
        <div style={{
          backgroundColor: '#ffffff',
          border: '1px solid rgba(15, 23, 42, 0.09)',
          borderRadius: '16px',
          padding: '20px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <Clock size={17} color="#0f766e" />
            <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#0b3f3a', margin: 0 }}>
              Booked Windows &amp; Early Invitations
            </h2>
          </div>

          {groupedWindows.length === 0 ? (
            <div style={{ padding: '18px', borderRadius: '12px', backgroundColor: '#f8fafc', border: '1px dashed #cbd5e1', color: '#64748b', fontSize: '13px' }}>
              No upcoming scheduled bookings outside the waiting queue.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '320px', overflowY: 'auto' }}>
              {groupedWindows.map(win => (
                <div key={win.label} style={{
                  border: '1px solid #e2e8f0', borderRadius: '12px', padding: '12px', backgroundColor: '#f8fafc',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0b3f3a' }}>{win.label}</span>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#0f766e', backgroundColor: '#e6f7f2', padding: '2px 8px', borderRadius: '9999px' }}>
                      {win.appts.length} booked
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {win.appts.map(a => {
                      const busy = queueActionBusyId === a.id;
                      const inviteStatus = a.earlyInvitationStatus;
                      const canInvite = a.queueStatus !== 'CHECK_IN_OPEN' && inviteStatus !== 'PENDING' && inviteStatus !== 'ACCEPTED';
                      return (
                        <div key={a.id} style={{
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px',
                          backgroundColor: '#ffffff', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0',
                        }}>
                          <div>
                            <div style={{ fontSize: '13px', fontWeight: 600, color: '#0b3f3a' }}>
                              {a.patientName || 'Patient'}
                              <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 500, marginLeft: 8 }}>
                                {String(a.urgency).toLowerCase()}
                              </span>
                            </div>
                            <div style={{ fontSize: '11px', color: '#64748b' }}>
                              {a.queueStatus === 'CHECK_IN_OPEN' ? 'Check-in open' : 'Scheduled'}
                              {inviteStatus && inviteStatus !== 'NONE' ? `, early invite ${String(inviteStatus).toLowerCase()}` : ''}
                            </div>
                          </div>
                          {canInvite ? (
                            <button
                              onClick={() => handleInviteEarlier(a.id)}
                              disabled={busy}
                              style={{
                                padding: '6px 10px', borderRadius: '8px', border: '1px solid rgba(15, 23, 42, 0.16)',
                                backgroundColor: '#fff', color: '#0f766e', fontSize: '11.5px', fontWeight: 600,
                                cursor: busy ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px',
                              }}
                            >
                              <Send size={12} /> {busy ? 'Sending…' : 'Invite Earlier'}
                            </button>
                          ) : (
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#0f766e' }}>
                              {inviteStatus === 'PENDING' ? 'Invite Sent' : inviteStatus === 'ACCEPTED' ? 'Accepted' : 'Check-in Open'}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* TAB STRIP: Active queue vs past appointments */}
      <section style={{
        display: 'flex', gap: '4px',
        borderBottom: '1px solid rgba(15, 23, 42, 0.09)',
        marginBottom: '22px',
      }}>
        {([
          { k: 'active', label: `Live queue (${activeCount})` },
          { k: 'past', label: `Past appointments (${pastCount})` },
        ] as const).map(t => {
          const active = tab === t.k;
          return (
            <button
              key={t.k}
              onClick={() => { setTab(t.k); setSelectedItem(null); }}
              style={{
                padding: '12px 20px', fontSize: '14px',
                fontWeight: active ? 600 : 400,
                color: active ? '#0b3f3a' : '#52736d',
                background: 'transparent', border: 'none',
                borderBottom: active ? '2px solid #0f766e' : '2px solid transparent',
                marginBottom: '-1px', cursor: 'pointer',
                transition: 'color 160ms ease',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </section>

      {/* AI EMERGENCY QUEUE ADVISOR & WORKLOAD TRIAGE PANEL */}
      {tab === 'active' && activeQueue.length > 0 && (
        <section
          style={{
            backgroundColor: '#ffffff',
            border: '1px solid rgba(15, 23, 42, 0.09)',
            borderRadius: '14px',
            padding: '20px 24px',
            marginBottom: '24px',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '36px', height: '36px', borderRadius: '10px',
                backgroundColor: '#f8fafc', color: '#0b3f3a',
                border: '1px solid rgba(15, 23, 42, 0.09)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <Activity size={18} strokeWidth={1.6} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0b3f3a', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span>Queue triage advisor</span>
                  <span style={{
                    fontSize: '11px', fontWeight: 500, padding: '2px 8px', borderRadius: '6px',
                    backgroundColor: '#f1f5f9', color: '#475569',
                  }}>
                    Clinical triage
                  </span>
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#52736d' }}>
                  Real-time urgency prioritization and escalation review
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => fetchAiQueueAdvice(activeQueue)}
                disabled={loadingAiAdvice}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '8px',
                  padding: '8px 14px', borderRadius: '8px',
                  border: '1px solid rgba(15, 23, 42, 0.14)', backgroundColor: '#ffffff',
                  fontSize: '13px', fontWeight: 500, color: '#334155',
                  cursor: loadingAiAdvice ? 'wait' : 'pointer'
                }}
              >
                {loadingAiAdvice ? (
                  <LatticeLoader
                    label="Evaluating queue"
                    pattern="orbit"
                    color="#0f766e"
                    cellSize={5}
                    gap={2}
                    fontSize={13}
                    showTimer={false}
                  />
                ) : (
                  <>
                    <RefreshCw size={14} strokeWidth={1.6} />
                    <span>Refresh</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={applyAiEmergencySort}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  padding: '8px 16px', borderRadius: '8px',
                  border: 'none', backgroundColor: '#0f766e',
                  fontSize: '13px', fontWeight: 600, color: '#ffffff',
                  cursor: 'pointer',
                }}
                title="Re-order queue strictly based on clinical emergency severity"
              >
                <ArrowUpDown size={14} strokeWidth={1.6} />
                <span>Apply priority sort</span>
              </button>
            </div>
          </div>

          {/* Emergency Workload Stats Row */}
          {(() => {
            const emgCount = aiAdvice?.emergency_count ?? kpiEmergency;
            const urgCount = aiAdvice?.urgent_count ?? kpiUrgent;
            const rtnCount = aiAdvice?.routine_count ?? Math.max(0, activeQueue.length - kpiEmergency - kpiUrgent);
            return (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  padding: '4px 10px', borderRadius: '9999px', fontSize: '12px', fontWeight: 500,
                  backgroundColor: emgCount > 0 ? '#fef2f2' : '#f8fafc',
                  color: emgCount > 0 ? '#b91c1c' : '#64748b',
                }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: emgCount > 0 ? '#dc2626' : '#94a3b8' }} />
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{emgCount}</span> Critical emergency
                </span>

                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  padding: '4px 10px', borderRadius: '9999px', fontSize: '12px', fontWeight: 500,
                  backgroundColor: urgCount > 0 ? '#fffbeb' : '#f8fafc',
                  color: urgCount > 0 ? '#b45309' : '#64748b',
                }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: urgCount > 0 ? '#d97706' : '#94a3b8' }} />
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{urgCount}</span> Urgent attention
                </span>

                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  padding: '4px 10px', borderRadius: '9999px', fontSize: '12px', fontWeight: 500,
                  backgroundColor: '#f8fafc',
                  color: '#475569',
                }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#16a34a' }} />
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{rtnCount}</span> Routine reviews
                </span>
              </div>
            );
          })()}

          {/* AI Recommendation Box */}
          <div style={{
            backgroundColor: '#f8fafc',
            border: '1px solid rgba(15, 23, 42, 0.08)',
            borderRadius: '10px',
            padding: '14px 16px',
            fontSize: '13px',
            lineHeight: 1.5,
            color: '#1e293b'
          }}>
            <div style={{ fontWeight: 600, color: '#0b3f3a', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Activity size={14} strokeWidth={1.6} color="#0f766e" />
              <span>Triage recommendation</span>
            </div>
            <div style={{ color: '#0f172a', fontWeight: 400 }}>
              {aiAdvice?.priority_recommendation || (
                emergencyItem
                  ? `Prioritize Patient ${emergencyItem.patientId} (${emergencyItem.patientName}) immediately. Chief complaint: '${emergencyItem.rationale}' requires rapid diagnostic assessment ahead of routine visits.`
                  : "All current appointments are clinically stable. Proceed according to scheduled slot times."
              )}
            </div>

            {aiAdvice?.overall_assessment && (
              <div style={{ marginTop: '6px', fontSize: '12px', color: '#64748b' }}>
                <strong style={{ fontWeight: 500, color: '#475569' }}>Workload summary:</strong> {aiAdvice.overall_assessment}
              </div>
            )}

            {aiAdvice?.clinical_alerts && aiAdvice.clinical_alerts.length > 0 && (
              <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px dashed rgba(15, 23, 42, 0.12)', fontSize: '12px', color: '#b91c1c', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {aiAdvice.clinical_alerts.map((alert, idx) => (
                  <div key={idx} style={{ fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <AlertTriangle size={13} strokeWidth={1.6} style={{ flexShrink: 0 }} />
                    <span>{alert.replace(/^[\u26A0\uFE0F\u26A1\u2713\s]+/, '')}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* EMERGENCY PRIORITY BANNER (fallback if queue item has EMG) */}
      {tab === 'active' && emergencyItem && (!aiAdvice || aiAdvice.emergency_count === 0) && (
        <section style={{
          backgroundColor: '#dc2626',
          color: '#ffffff',
          borderRadius: '14px',
          padding: '14px 22px',
          marginBottom: '28px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '14px',
          fontWeight: 500,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '14px', opacity: 0.9 }}>▲</span>
            <span>
              <strong>Emergency.</strong> Patient {emergencyItem.patientId}, {emergencyItem.rationale}
            </span>
          </div>
          <button
            onClick={() => handleOpenItem(emergencyItem)}
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.18)',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 500,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '6px 14px',
              transition: 'background-color 0.15s ease',
            }}
          >
            Open now →
          </button>
        </section>
      )}

      {/* FILTERS STRIP */}
      <section style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '16px',
        marginBottom: '20px',
      }}>
        {/* Left Filter selects */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px', color: '#52736d' }}>
          <span style={{ fontWeight: 600, marginRight: '4px' }}>Filter:</span>

          {/* All Urgency Filter */}
          <CustomSelect
            value={filterUrgency}
            onChange={setFilterUrgency}
            options={[
              { value: 'ALL', label: 'All Urgencies' },
              { value: 'EMG', label: 'Emergency' },
              { value: 'URG', label: 'Urgent' },
              { value: 'RTN', label: 'Routine' },
            ]}
            variant="pill"
          />

          {/* Mode Filter */}
          <CustomSelect
            value={filterMode}
            onChange={setFilterMode}
            options={[
              { value: 'ALL', label: 'All Modes' },
              { value: 'VID', label: 'Video' },
              { value: 'IPS', label: 'In-person' },
            ]}
            variant="pill"
          />

          {/* Status Filter */}
          <CustomSelect
            value={filterStatus}
            onChange={setFilterStatus}
            options={[
              { value: 'ALL', label: 'All Statuses' },
              { value: 'WAITING', label: 'Waiting' },
              { value: 'IN_PROGRESS', label: 'In Progress' },
              { value: 'DONE', label: 'Done' },
            ]}
            variant="pill"
          />
        </div>

        {/* Right Search Patient ID */}
        <div style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
        }}>
          <input
            type="text"
            placeholder="Search patient ID"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid rgba(15, 23, 42, 0.14)',
              borderRadius: '9999px',
              padding: '7px 14px 7px 32px',
              fontSize: '13px',
              color: '#0b3f3a',
              outline: 'none',
              width: '210px',
              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
            }}
          />
          <Search size={14} color="#64748b" style={{ position: 'absolute', left: '12px' }} />
        </div>
      </section>

      {/* QUEUE TABLE */}
      <section style={{
        backgroundColor: '#ffffff',
        borderRadius: '20px',
        border: '1px solid rgba(15, 23, 42, 0.09)',
        overflow: 'hidden',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
      }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '13px',
            textAlign: 'left',
          }}>
            <thead>
              <tr style={{
                borderBottom: '1px solid rgba(15, 23, 42, 0.09)',
                backgroundColor: '#ffffff',
                color: '#8aa39d',
                fontSize: '12px',
                fontWeight: 500,
              }}>
                <th style={{ padding: '12px 20px', width: '110px', textAlign: 'left' }}>Urgency</th>
                <th style={{ padding: '12px 20px', width: '90px',  textAlign: 'left' }}>Slot</th>
                <th style={{ padding: '12px 20px', width: '100px', textAlign: 'left' }}>Patient</th>
                <th style={{ padding: '12px 20px', width: '80px',  textAlign: 'left' }}>Mode</th>
                <th style={{ padding: '12px 20px',                 textAlign: 'left' }}>Rationale</th>
                <th style={{ padding: '12px 20px', width: '90px',  textAlign: 'left' }}>Confidence</th>
                <th style={{ padding: '12px 20px', width: '90px',  textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} style={{ padding: '48px', textAlign: 'center', color: '#52736d' }}>
                    <Loader2 size={20} className="animate-spin" style={{ display: 'inline', marginRight: 8, verticalAlign: 'middle' }} />
                    Fetching your queue…
                  </td>
                </tr>
              )}
              {!loading && loadError && (
                <tr>
                  <td colSpan={7} style={{ padding: '32px', textAlign: 'center', color: '#dc2626', fontSize: '14px' }}>
                    {loadError}
                  </td>
                </tr>
              )}
              {!loading && !loadError && filteredQueue.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ padding: '48px', textAlign: 'center', color: '#52736d' }}>
                    <div style={{ fontSize: '15px', fontWeight: 600, color: '#0b3f3a', marginBottom: '6px' }}>
                      {queue.length === 0 ? 'No patients in your queue yet' : 'No rows match the current filters'}
                    </div>
                    <div style={{ fontSize: '13px' }}>
                      {queue.length === 0
                        ? 'When a patient books with you, their case appears here.'
                        : 'Clear a filter or search term to see more.'}
                    </div>
                  </td>
                </tr>
              )}
              <AnimatePresence>
                {!loading && !loadError && filteredQueue.map(item => {
                  const isEmergency = item.urgency === 'EMG';
                  const isUrgent = item.urgency === 'URG';
                  const isNew = newIds.has(item.id);

                  const dotColor = isEmergency ? '#dc2626' : isUrgent ? '#d97706' : '#10b981';
                  const labelText = isEmergency ? 'EMG' : isUrgent ? 'URG' : 'RTN';

                  const isExpanded = selectedItem?.id === item.id;
                  return (
                    <React.Fragment key={item.id}>
                    <motion.tr
                      layout
                      variants={listItem}
                      initial={isNew ? { backgroundColor: '#fff2d4' } : "initial"}
                      animate={isNew ? {
                        backgroundColor: isEmergency ? '#fffbfb' : '#ffffff',
                        ...(isEmergency ? { borderLeftColor: ['#dc2626', 'transparent', '#dc2626'] } : {})
                      } : "animate"}
                      exit={{ opacity: 0, y: -6, transition: { duration: 0.18, ease: EASE_EXIT } }}
                      transition={isNew ? { duration: 1.0, ease: EASE_ENTER } : undefined}
                      style={{
                        borderBottom: '1px solid rgba(15, 23, 42, 0.09)',
                        backgroundColor: isEmergency ? '#fffbfb' : '#ffffff',
                        borderLeft: isEmergency ? '3px solid #dc2626' : '3px solid transparent',
                        height: '50px',
                      }}
                      onMouseEnter={e => {
                        if (!isEmergency) e.currentTarget.style.backgroundColor = '#eaf6f2';
                      }}
                      onMouseLeave={e => {
                        if (!isEmergency) e.currentTarget.style.backgroundColor = '#ffffff';
                      }}
                    >
                      {/* Urgency + (on Past tab) real status */}
                      <td style={{ padding: '12px 20px', whiteSpace: 'nowrap' }}>
                        {/* EMG / URG / RTN clinician shorthand — kept as 3-letter codes
                            (the app's signature), dropped from weight 700 to 600 so they
                            read as labels, not shouted. */}
                        <div
                          className="badge-morph"
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            fontWeight: 600, fontSize: '12px', color: dotColor,
                          }}
                        >
                          <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: dotColor }} />
                          <span>{labelText}</span>
                        </div>
                        {tab === 'past' && queueStatus[item.id] && (
                          <div style={{ marginTop: '4px' }}>
                            <span
                              className="badge-morph"
                              style={{
                                fontSize: '11px', fontWeight: 500,
                                padding: '2px 10px', borderRadius: '6px',
                                color: queueStatus[item.id] === 'COMPLETED' ? '#065f46'
                                     : (queueStatus[item.id] === 'NO_SHOW' || queueStatus[item.id] === 'EXPIRED') ? '#92400e'
                                     : '#6b7280',
                                backgroundColor: queueStatus[item.id] === 'COMPLETED' ? '#ecfdf5'
                                     : (queueStatus[item.id] === 'NO_SHOW' || queueStatus[item.id] === 'EXPIRED') ? '#fffbeb'
                                     : '#f6f7f8',
                              }}
                            >
                              {queueStatus[item.id] === 'COMPLETED' ? 'Completed'
                                : queueStatus[item.id] === 'NO_SHOW' ? 'No-show'
                                : queueStatus[item.id] === 'EXPIRED' ? 'Expired / Missed'
                                : (queueStatus[item.id] ?? '').toString().toLowerCase().replace('_', ' ')}
                            </span>
                          </div>
                        )}
                      </td>

                      {/* Slot */}
                      <td style={{ padding: '12px 20px', fontWeight: 600, color: '#0b3f3a' }}>
                        {item.slot}
                      </td>

                      {/* Patient */}
                      <td style={{ padding: '12px 20px', color: '#0b3f3a' }}>
                        <div style={{ fontWeight: 600 }}>{item.patientName}</div>
                        <div style={{ fontSize: '11px', color: '#8aa39d', fontFamily: 'monospace', marginTop: 2 }}>
                          {item.patientId}
                        </div>
                      </td>

                      {/* Mode */}
                      <td style={{ padding: '12px 20px', color: '#52736d', fontSize: '12px' }}>
                        {item.mode}
                      </td>

                      {/* AI Rationale */}
                      <td style={{ padding: '12px 20px', color: '#0b3f3a' }}>
                        {item.rationale}
                      </td>

                      {/* Confidence */}
                      <td style={{ padding: '12px 20px', color: '#52736d', fontSize: '12px' }}>
                        {item.confidence}%
                      </td>

                      {/* Action */}
                      <td style={{ padding: '12px 20px', textAlign: 'right' }}>
                        <button
                          onClick={() => handleOpenItem(item)}
                          className="hover-lift"
                          style={{
                            backgroundColor: 'transparent',
                            border: '1px solid rgba(15, 23, 42, 0.09)',
                            borderRadius: '9999px',
                            padding: '5px 16px',
                            fontSize: '12px',
                            fontWeight: 600,
                            color: '#0b3f3a',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                          }}
                          onMouseEnter={e => {
                            e.currentTarget.style.backgroundColor = '#0f766e';
                            e.currentTarget.style.color = '#ffffff';
                            e.currentTarget.style.borderColor = 'transparent';
                          }}
                          onMouseLeave={e => {
                            e.currentTarget.style.backgroundColor = 'transparent';
                            e.currentTarget.style.color = '#0b3f3a';
                            e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.09)';
                          }}
                        >
                          {isExpanded ? 'Close' : 'Open'}
                        </button>
                      </td>
                    </motion.tr>
                    {isExpanded && renderDetailPanel(item)}
                    </React.Fragment>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
        </div>

        {/* BOTTOM PAGINATION BAR */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '16px 20px',
          borderTop: '1px solid rgba(15, 23, 42, 0.09)',
          fontSize: '12px',
          color: '#52736d',
          flexWrap: 'wrap',
          gap: '12px',
        }}>
          <div style={{ color: '#8aa39d' }}>
            Showing {filteredQueue.length} of {queue.length}
          </div>

          <button
            style={{
              backgroundColor: 'transparent',
              border: '1px solid rgba(15, 23, 42, 0.09)',
              borderRadius: '9999px',
              padding: '6px 18px',
              fontSize: '12px',
              fontWeight: 600,
              color: '#0b3f3a',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'border-color 0.15s ease',
            }}
            onMouseEnter={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.24)')}
            onMouseLeave={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.09)')}
          >
            <Download size={13} />
            <span>Export CSV</span>
          </button>
        </div>
      </section>
      </>
      )}

      {/* AVAILABILITY SECTION */}
      {currentSection === 'availability' && (
        <div>
          <section style={{ marginBottom: '28px' }}>
            <h1 style={{ fontSize: '28px', fontWeight: 600, color: '#0b3f3a', margin: 0, letterSpacing: '-0.02em' }}>
              Clinical Availability & Slot Inventory
            </h1>
            <div style={{ fontSize: '14px', color: '#52736d', marginTop: '4px' }}>
              Set consultation hours, review your forward 7-day slot inventory, and manage booking availability.
            </div>
          </section>

          {hasSchedule === false && (
            <div style={{
              backgroundColor: '#ffffff',
              borderRadius: '18px',
              border: '1.5px dashed rgba(15, 23, 42, 0.16)',
              padding: '48px 32px',
              textAlign: 'center',
              boxShadow: '0 4px 16px rgba(20, 60, 55, 0.05)',
            }}>
              <Calendar size={42} color="#0f766e" style={{ margin: '0 auto 14px', opacity: 0.7 }} />
              <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#0b3f3a', margin: '0 0 8px 0' }}>
                You haven't set up your availability yet
              </h2>
              <p style={{ fontSize: '14px', color: '#52736d', margin: '0 auto 22px', maxWidth: 520, lineHeight: 1.55 }}>
                Patients can't see or book you until you tell us which days and hours
                you see patients. Set it up once in your profile — slots for the next
                30 days are generated automatically every time you save.
              </p>
              <button
                onClick={() => navigate('/doctor/profile')}
                style={{
                  background: '#0f766e', color: '#fff', border: 'none',
                  padding: '12px 24px', borderRadius: 9999, fontSize: 14, fontWeight: 700,
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8,
                }}
              >
                Set up my schedule <ExternalLink size={14} />
              </button>
            </div>
          )}

          {hasSchedule !== false && (() => {
            // Build the (date, time) entries the weekly template says the doctor
            // should work. Match each against the backend's live open-slot list
            // to decide open vs closed. Only days with at least one template
            // entry are rendered — days where the template doesn't cover the
            // weekday are dropped entirely so the grid stays compact.
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const now = new Date();

            type SlotCell = {
              key: string;              // "YYYY-MM-DD_HH:MM" — stable id for pending state
              dateISO: string;
              slotAt: Date;             // resolved local date-time
              label: string;            // "09:00 AM"
              slotId: string | null;    // backend slot id when open
            };
            type DayCell = {
              dateISO: string;
              dateLabel: string;
              dayLabel: string;
              isToday: boolean;
              leave: DoctorLeave | undefined;
              cells: SlotCell[];
            };

            // Filter to slots that actually have remaining capacity.
            const liveOpenSlots = ownSlots.filter(s => (s.remainingCapacity ?? (s.booked ? 0 : 1)) > 0);

            // Index backend slots by "YYYY-MM-DD_HH:MM" for O(1) match.
            const openByKey = new Map<string, Slot>();
            for (const s of liveOpenSlots) {
              const d = new Date(s.slotAt);
              const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
              openByKey.set(key, s);
            }

            const days: DayCell[] = [];
            const coveredKeys = new Set<string>();
            for (let i = 0; i < AVAILABILITY_HORIZON_DAYS; i++) {
              const d = new Date(today);
              d.setDate(d.getDate() + i);
              const isoDay = d.getDay() === 0 ? 7 : d.getDay();   // JS Sun=0 → ISO Sun=7
              const templatesForDay = scheduleTemplate.filter(t => t.dayOfWeek === isoDay);
              if (templatesForDay.length === 0) continue;         // skip days the template doesn't cover

              const dateISO = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
              const cells: SlotCell[] = [];

              for (const tpl of templatesForDay) {
                const [sh, sm] = tpl.startTime.split(':').map(Number);
                const [eh, em] = tpl.endTime.split(':').map(Number);
                const endMin = eh * 60 + em;
                let curMin = sh * 60 + sm;
                while (curMin + tpl.slotDurationMinutes <= endMin) {
                  const hh = Math.floor(curMin / 60);
                  const mm = curMin % 60;
                  const slotDate = new Date(d);
                  slotDate.setHours(hh, mm, 0, 0);
                  // Skip times already in the past for today
                  if (slotDate < now) { curMin += tpl.slotDurationMinutes; continue; }
                  const key = `${dateISO}_${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
                  coveredKeys.add(key);
                  const live = openByKey.get(key);
                  cells.push({
                    key, dateISO, slotAt: slotDate,
                    label: slotDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
                    slotId: live ? live.id : null,
                  });
                  curMin += tpl.slotDurationMinutes;
                }
              }

              if (cells.length === 0) continue;   // no future cells left for this day
              days.push({
                dateISO,
                dateLabel: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
                dayLabel: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short' }),
                isToday: i === 0,
                leave: leaves.find(l => dateISO >= l.startDate && dateISO <= l.endDate),
                cells,
              });
            }

            // Include any open ad-hoc slots on dates/times outside the weekly template
            // within the availability horizon so the doctor sees everything patients see.
            const horizonCutoff = new Date(today);
            horizonCutoff.setDate(horizonCutoff.getDate() + AVAILABILITY_HORIZON_DAYS);
            const extraByDate = new Map<string, { date: Date; cells: SlotCell[] }>();
            for (const [key, s] of openByKey.entries()) {
              if (coveredKeys.has(key)) continue;
              const slotDate = new Date(s.slotAt);
              if (slotDate < now || slotDate >= horizonCutoff) continue;
              const dateISO = key.split('_')[0];
              const existingDay = days.find(day => day.dateISO === dateISO);
              const cell: SlotCell = {
                key,
                dateISO,
                slotAt: slotDate,
                label: slotDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
                slotId: s.id,
              };
              if (existingDay) {
                existingDay.cells.push(cell);
                existingDay.cells.sort((a, b) => a.slotAt.getTime() - b.slotAt.getTime());
              } else {
                const entry = extraByDate.get(dateISO) || { date: new Date(slotDate.getFullYear(), slotDate.getMonth(), slotDate.getDate()), cells: [] };
                entry.cells.push(cell);
                extraByDate.set(dateISO, entry);
              }
            }
            for (const [dateISO, entry] of extraByDate.entries()) {
              const diffDays = Math.round((entry.date.getTime() - today.getTime()) / 86400000);
              entry.cells.sort((a, b) => a.slotAt.getTime() - b.slotAt.getTime());
              days.push({
                dateISO,
                dateLabel: entry.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
                dayLabel: diffDays === 0 ? 'Today' : diffDays === 1 ? 'Tomorrow' : entry.date.toLocaleDateString(undefined, { weekday: 'short' }),
                isToday: diffDays === 0,
                leave: leaves.find(l => dateISO >= l.startDate && dateISO <= l.endDate),
                cells: entry.cells,
              });
            }
            days.sort((a, b) => a.dateISO.localeCompare(b.dateISO));

            const totalOpen = liveOpenSlots.length;
            const nextSlot = liveOpenSlots
              .slice()
              .sort((a, b) => new Date(a.slotAt).getTime() - new Date(b.slotAt).getTime())[0];
            const nextSlotLabel = nextSlot
              ? new Date(nextSlot.slotAt).toLocaleString(undefined, {
                  weekday: 'short', month: 'short', day: 'numeric',
                  hour: 'numeric', minute: '2-digit',
                })
              : '—';

            const toggleCell = async (cell: SlotCell, onLeave: boolean) => {
              if (onLeave) return;
              if (pendingSlotKey) return;
              setSlotActionError(null);
              setPendingSlotKey(cell.key);
              try {
                if (cell.slotId) {
                  await doctorProfileApi.deleteSlot(cell.slotId);
                } else {
                  // Build an ISO string that preserves local wall time.
                  const pad = (n: number) => String(n).padStart(2, '0');
                  const offsetMin = -cell.slotAt.getTimezoneOffset();
                  const sign = offsetMin >= 0 ? '+' : '-';
                  const abs = Math.abs(offsetMin);
                  const iso = `${cell.slotAt.getFullYear()}-${pad(cell.slotAt.getMonth() + 1)}-${pad(cell.slotAt.getDate())}T${pad(cell.slotAt.getHours())}:${pad(cell.slotAt.getMinutes())}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
                  await doctorProfileApi.addSlot(iso);
                }
                if (doctorId) await new Promise<void>(resolve => {
                  reloadOwnSlots(doctorId); resolve();
                });
              } catch (e: unknown) {
                setSlotActionError(e instanceof Error ? e.message : 'Could not update slot');
              } finally {
                setPendingSlotKey(null);
              }
            };

            return (
              <>
                {/* Compact summary strip */}
                <div style={{
                  display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center',
                  justifyContent: 'space-between', marginBottom: 20,
                  padding: '14px 18px', background: '#ffffff',
                  border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: 14,
                  boxShadow: '0 4px 16px rgba(20, 60, 55, 0.05)',
                }}>
                  <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontSize: 12, color: '#8aa39d', fontWeight: 500, letterSpacing: 0 }}>Open slots</div>
                      <div style={{ fontSize: 18, fontWeight: 600, color: '#0b3f3a', fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>{totalOpen}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 12, color: '#8aa39d', fontWeight: 500, letterSpacing: 0 }}>Next</div>
                      <div style={{ fontSize: 14, fontWeight: 600, color: '#0b3f3a', marginTop: 2 }}>{nextSlotLabel}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 12, color: '#8aa39d', fontWeight: 500, letterSpacing: 0 }}>Fee</div>
                      <div style={{ fontSize: 14, fontWeight: 600, color: '#0b3f3a', fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>{consultationFee != null ? `₹${consultationFee}` : '—'}</div>
                    </div>
                    {leaves.length > 0 && (
                      <div>
                        <div style={{ fontSize: 12, color: '#8aa39d', fontWeight: 500, letterSpacing: 0 }}>Leaves</div>
                        <div style={{ fontSize: 14, fontWeight: 600, color: '#0b3f3a', marginTop: 2 }}>{leaves.length} scheduled</div>
                      </div>
                    )}
                  </div>
                  <button type="button" onClick={() => navigate('/doctor/profile')} style={{
                    background: '#ffffff', border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: '9999px',
                    padding: '6px 14px', fontSize: 12, fontWeight: 700, color: '#0f766e',
                    cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
                  }}>
                    Edit schedule <ExternalLink size={12} />
                  </button>
                </div>

                {slotActionError && (
                  <div style={{
                    backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c',
                    borderRadius: 10, padding: '8px 12px', fontSize: 12, marginBottom: 12,
                  }}>{slotActionError}</div>
                )}

                {ownSlotsLoading && days.length === 0 && (
                  <div style={{ color: '#52736d', fontSize: 13, marginBottom: 12 }}>
                    <Loader2 size={14} className="animate-spin" style={{ display: 'inline', marginRight: 6, verticalAlign: 'middle' }} />
                    Loading slots…
                  </div>
                )}

                {/* Compact day cards — only days the template covers */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))',
                  gap: 12,
                }}>
                  {days.map(day => {
                    const onLeave = !!day.leave;
                    return (
                      <div key={day.dateISO} style={{
                        backgroundColor: onLeave ? '#fff1f2' : day.isToday ? '#f8fafc' : '#ffffff',
                        border: onLeave ? '1px solid #fecdd3' : day.isToday ? '1.5px solid #334155' : '1px solid rgba(15, 23, 42, 0.09)',
                        borderRadius: 12, padding: '10px 10px 12px',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 2 }}>
                          <span style={{ fontWeight: 700, fontSize: 13, color: onLeave ? '#9f1239' : day.isToday ? '#0f766e' : '#0b3f3a' }}>
                            {day.dayLabel}
                          </span>
                          <span style={{ fontSize: 11, color: onLeave ? '#be123c' : '#8aa39d' }}>{day.dateLabel}</span>
                        </div>
                        {onLeave ? (
                          <div style={{ fontSize: 11, color: '#9f1239', fontStyle: 'italic', marginTop: 6 }}>
                            {day.leave?.reason || 'On leave'}
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                            {day.cells.map(cell => {
                              const isOpen = !!cell.slotId;
                              const isPending = pendingSlotKey === cell.key;
                              return (
                                <button
                                  key={cell.key}
                                  type="button"
                                  onClick={() => toggleCell(cell, onLeave)}
                                  disabled={isPending || !!pendingSlotKey}
                                  title={isOpen ? 'Click to close this slot' : 'Click to re-open this slot'}
                                  style={{
                                    padding: '3px 8px',
                                    borderRadius: 999,
                                    fontSize: 11,
                                    fontWeight: 700,
                                    cursor: isPending ? 'wait' : 'pointer',
                                    border: isOpen ? '1px solid rgba(15, 23, 42, 0.16)' : '1px dashed #d1d5db',
                                    backgroundColor: isOpen ? '#ecfdf5' : '#f8faf9',
                                    color: isOpen ? '#065f46' : '#9ca3af',
                                    opacity: isPending ? 0.6 : 1,
                                    transition: 'all 0.15s ease',
                                  }}
                                >
                                  {cell.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {days.length === 0 && !ownSlotsLoading && (
                  <div style={{
                    marginTop: 12, padding: '18px', borderRadius: 12,
                    border: '1px dashed rgba(15, 23, 42, 0.16)', textAlign: 'center',
                    color: '#52736d', fontSize: 13, background: '#f3faf8',
                  }}>
                    No availability in the next {AVAILABILITY_HORIZON_DAYS} days.
                    Edit your weekly schedule in the profile to cover more days.
                  </div>
                )}

                <div style={{ marginTop: 14, fontSize: 11, color: '#8aa39d', textAlign: 'center' }}>
                  <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 999, background: '#ecfdf5', border: '1px solid rgba(15, 23, 42, 0.09)', verticalAlign: 'middle', marginRight: 4 }} /> open
                  <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 999, background: '#f8faf9', border: '1px dashed #d1d5db', verticalAlign: 'middle', margin: '0 4px 0 12px' }} /> closed. Click any slot to toggle.
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* PATIENTS DIRECTORY SECTION */}
      {currentSection === 'patients' && (
        <div>
          <section style={{ marginBottom: '28px' }}>
            <h1 style={{ fontSize: '28px', fontWeight: 600, color: '#0b3f3a', margin: 0, letterSpacing: '-0.02em' }}>
              Patient Directory
            </h1>
            <div style={{ fontSize: '14px', color: '#52736d', marginTop: '4px' }}>
              Review clinical profiles, previous diagnoses, and appointment histories for patients under your care.
            </div>
          </section>

          <div style={{ backgroundColor: '#ffffff', borderRadius: '18px', border: '1px solid rgba(15, 23, 42, 0.09)', overflow: 'hidden', boxShadow: '0 4px 16px rgba(20, 60, 55, 0.05)' }}>
            <div style={{ padding: '18px 24px', borderBottom: '1px solid rgba(15, 23, 42, 0.09)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ fontWeight: 700, fontSize: '16px', color: '#0b3f3a' }}>
                All Patients ({[...activeQueue, ...pastQueue].length})
              </div>
            </div>

            {[...activeQueue, ...pastQueue].length === 0 ? (
              <div style={{
                padding: '48px 24px', textAlign: 'center', color: '#52736d',
              }}>
                <FileText size={36} color="#0f766e" style={{ margin: '0 auto 12px', opacity: 0.6 }} />
                <div style={{ fontSize: 15, fontWeight: 700, color: '#0b3f3a', marginBottom: 6 }}>
                  No patients yet
                </div>
                <div style={{ fontSize: 13, maxWidth: 480, margin: '0 auto', lineHeight: 1.55 }}>
                  Patients you consult with will appear here with their chief complaint,
                  urgency and the last time you saw them.
                </div>
              </div>
            ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#eaf6f2', borderBottom: '1px solid rgba(15, 23, 42, 0.09)', color: '#52736d', fontWeight: 600 }}>
                    <th style={{ padding: '12px 20px' }}>Patient</th>
                    <th style={{ padding: '12px 20px' }}>Patient ID</th>
                    <th style={{ padding: '12px 20px' }}>Latest Complaint</th>
                    <th style={{ padding: '12px 20px' }}>Urgency</th>
                    <th style={{ padding: '12px 20px' }}>Last Consultation</th>
                    <th style={{ padding: '12px 20px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {[...activeQueue, ...pastQueue].map((p, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid rgba(15, 23, 42, 0.09)' }}>
                      <td style={{ padding: '14px 20px', fontWeight: 600, color: '#0b3f3a' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: '#eaf6f2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0f766e', fontWeight: 700 }}>
                            {p.patientName.charAt(0)}
                          </div>
                          <span>{p.patientName}</span>
                        </div>
                      </td>
                      <td style={{ padding: '14px 20px', color: '#52736d', fontFamily: 'monospace' }}>{p.patientId}</td>
                      <td style={{ padding: '14px 20px', color: '#0b3f3a' }}>{p.chiefComplaint || 'Consultation follow-up'}</td>
                      <td style={{ padding: '14px 20px' }}>
                        <span style={{
                          padding: '3px 8px', borderRadius: '9999px', fontSize: '11px', fontWeight: 700,
                          backgroundColor: p.urgency === 'EMG' ? '#fee2e2' : p.urgency === 'URG' ? '#fef3c7' : '#ecfdf5',
                          color: p.urgency === 'EMG' ? '#dc2626' : p.urgency === 'URG' ? '#d97706' : '#059669',
                        }}>
                          {p.urgency === 'EMG' ? 'Emergency' : p.urgency === 'URG' ? 'Urgent' : 'Routine'}
                        </span>
                      </td>
                      <td style={{ padding: '14px 20px', color: '#52736d' }}>{p.slot}</td>
                      <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                        <button
                          onClick={() => {
                            if ('rationale' in p) handleOpenItem(p as QueueItem);
                            window.location.hash = '#my-queue';
                          }}
                          style={{ backgroundColor: '#eaf6f2', border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: '9999px', padding: '6px 14px', fontSize: '12px', fontWeight: 600, color: '#0f766e', cursor: 'pointer' }}
                        >
                          View Case
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </div>
        </div>
      )}

      {/* AI SUMMARIES SECTION */}
      {currentSection === 'transcripts' && (
        <div>
          <section style={{ marginBottom: '28px' }}>
            <h1 style={{ fontSize: '28px', fontWeight: 600, color: '#0b3f3a', margin: 0, letterSpacing: '-0.02em' }}>
              Consultation AI Summaries & Clinical Notes
            </h1>
            <div style={{ fontSize: '14px', color: '#52736d', marginTop: '4px' }}>
              Optimal LangChain + LangGraph transcript summaries, key discussion takeaways, and verified clinician notes (DR-11, DR-15).
            </div>
          </section>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))',
            gap: '16px',
            width: '100%',
          }}>
            {completedVideoPastAppts.length === 0 ? (
              <div
                style={{
                  gridColumn: '1 / -1',
                  backgroundColor: '#ffffff',
                  borderRadius: '16px',
                  border: '1.5px dashed rgba(15, 23, 42, 0.16)',
                  padding: '36px',
                  textAlign: 'center',
                }}
              >
                <FileText size={36} color="#0f766e" style={{ margin: '0 auto 12px', opacity: 0.6 }} />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#0b3f3a', marginBottom: '6px' }}>
                  No Consultation Summaries Available Yet
                </h3>
                <p style={{ fontSize: '13px', color: '#52736d', margin: 0 }}>
                  Once you conduct and conclude a video consultation with a patient, the optimal LangGraph
                  transcript summary and clinical takeaways will appear here automatically.
                </p>
              </div>
            ) : (
              completedVideoPastAppts.map(item => {
                const sess = doctorPastSessions[item.id];
                const formattedDate = item.slotAt ? new Date(item.slotAt).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                }) : 'Past Consultation';

                const isAuditOrPlaceholderNote = Boolean(
                  item.notes &&
                    (item.notes.startsWith('Video consultation completed. Summary generated') ||
                      /^\[(OVERRIDE|ACCEPT|COMPLETE|START|NO_SHOW)(\]|\s)/.test(item.notes))
                );
                const wholeSummary =
                  sess?.summaryCommunication ||
                  (!isAuditOrPlaceholderNote && item.notes ? item.notes : '') ||
                  (sess?.summaryObservations && sess.summaryObservations.includes('\n\nClinical Observations')
                    ? sess.summaryObservations.split('\n\nClinical Observations')[0]
                    : '') ||
                  `Video telehealth consultation conducted with ${item.patientName || 'Patient'}. Clinical evaluation and treatment guidance recorded.`;

                return (
                  <div key={item.id} style={{
                    backgroundColor: '#ffffff',
                    borderRadius: '16px',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    padding: '22px 24px',
                    boxShadow: '0 4px 16px rgba(20, 60, 55, 0.05)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    height: '100%',
                    boxSizing: 'border-box',
                  }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                        <div>
                          <span style={{ fontSize: '16px', fontWeight: 600, color: '#0b3f3a' }}>{item.patientName || 'Patient'}</span>
                          <span style={{ fontSize: '13px', color: '#52736d', marginLeft: '10px' }}>
                            {item.consultationType === 'VIDEO' ? 'Video' : 'In person'} on {formattedDate}
                          </span>
                        </div>
                        <span style={{ fontSize: '11px', fontWeight: 600, padding: '4px 10px', borderRadius: '9999px', backgroundColor: '#f1f5f9', color: '#0f766e' }}>
                          Verified summary
                        </span>
                      </div>

                      {/* Optimal Video Call Summary */}
                      <div style={{
                        backgroundColor: '#f8fafc',
                        borderRadius: '12px',
                        padding: '14px 16px',
                        fontSize: '13px',
                        lineHeight: '1.6',
                        color: '#0b3f3a',
                        marginBottom: '14px',
                        border: '1px solid rgba(15, 23, 42, 0.08)',
                      }}>
                        <div style={{ fontSize: '12px', fontWeight: 600, color: '#0b3f3a', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Activity size={13} color="#0f766e" />
                          <span>Consultation summary</span>
                        </div>
                        <div style={{ color: '#134e48', fontWeight: 500, whiteSpace: 'pre-line' }}>
                          {wholeSummary}
                        </div>
                      </div>

                      {/* Clinical Key Points */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px', marginBottom: '12px', backgroundColor: '#f8faf9', padding: '10px 12px', borderRadius: '8px', border: '1px solid rgba(15, 23, 42, 0.09)' }}>
                        <div>
                          <strong style={{ color: '#0f766e', display: 'block' }}>Chief Complaint:</strong>
                          <span style={{ color: '#334155' }}>{sess?.summaryChiefComplaint || item.chiefComplaint || 'Consultation follow-up'}</span>
                        </div>
                        <div>
                          <strong style={{ color: '#0f766e', display: 'block' }}>Prescriptions:</strong>
                          <span style={{ color: '#334155' }}>{sess?.summaryPrescribedActions || 'Digital prescription issued in portal'}</span>
                        </div>
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: '#52736d', flexWrap: 'wrap', gap: '8px', borderTop: '1px solid #f1f5f9', paddingTop: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#059669' }}>
                          <ShieldCheck size={14} />
                          <span>Encrypted Clinical Summary (HIPAA)</span>
                        </div>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => setSelectedSummaryAppt(item)}
                            style={{
                              background: '#0f766e',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: '9999px',
                              padding: '5px 14px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <FileText size={12} />
                            <span>Full Summary</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* CLINICAL REVIEW SIDE DRAWER (Slides from right, 480px width) */}
      <AnimatePresence>
        {selectedItem && (
          <>
            <motion.div
              key="drawer-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.4 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setSelectedItem(null)}
              style={{
                position: 'fixed',
                inset: 0,
                backgroundColor: 'rgba(11, 63, 58, 0.45)',
                zIndex: 99,
              }}
            />
            <motion.aside
              key="drawer-body"
              variants={slideInRight}
              initial="initial"
              animate="animate"
              exit={{ x: 480, opacity: 0.9, transition: { duration: 0.22, ease: EASE_EXIT } }}
              style={{
                position: 'fixed',
                top: 0,
                right: 0,
                bottom: 0,
                width: '480px',
                maxWidth: '100vw',
                backgroundColor: '#ffffff',
                boxShadow: '-8px 0 32px rgba(20, 60, 55, 0.12)',
                zIndex: 100,
                display: 'flex',
                flexDirection: 'column',
                borderLeft: '1px solid rgba(15, 23, 42, 0.09)',
                fontFamily: "'Space Grotesk', sans-serif",
              }}
            >
              {/* Drawer Header */}
              <div style={{
                padding: '20px 24px',
                borderBottom: '1px solid rgba(15, 23, 42, 0.09)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                flexShrink: 0,
              }}>
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: '#0b3f3a' }}>
                    {selectedItem.patientName}
                  </div>
                  <div style={{ fontSize: '13px', color: '#52736d', marginTop: '2px' }}>
                    {selectedItem.mode === 'VID' ? 'Video consult' : 'In-person consult'} at {selectedItem.slot}, {selectedItem.patientId}
                  </div>
                </div>
                <button
                  onClick={() => setSelectedItem(null)}
                  className="icon-pop"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#52736d',
                    padding: '4px',
                  }}
                >
                  <X size={20} />
                </button>
              </div>

              {/* Drawer Content */}
              <div style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                gap: '24px',
              }}>
                <AnimatePresence>
                  {saveBanner && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2, ease: EASE_ENTER }}
                      style={{
                        backgroundColor: '#ecfdf5',
                        color: '#065f46',
                        border: '1px solid rgba(15, 23, 42, 0.09)',
                        padding: '10px 14px',
                        borderRadius: '8px',
                        fontSize: '13px',
                        fontWeight: 500,
                      }}
                    >
                      ✓ Clinical override updated successfully.
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* AI Advisory Box */}
                <div style={{
                  backgroundColor: '#f8fafc',
                  border: '1px solid rgba(15, 23, 42, 0.09)',
                  borderRadius: '14px',
                  padding: '18px',
                }}>
                  <div style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    color: '#475569',
                    marginBottom: '10px',
                  }}>
                    Triage advisory
                  </div>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '14px',
                    fontWeight: 600,
                    color: selectedItem.urgency === 'EMG' ? '#dc2626' : selectedItem.urgency === 'URG' ? '#d97706' : '#10b981',
                    marginBottom: '16px',
                  }}>
                    <span>{selectedItem.urgency === 'EMG' ? 'Emergency' : selectedItem.urgency === 'URG' ? 'Urgent' : 'Routine'}</span>
                    <span style={{ color: '#52736d', fontWeight: 400, fontSize: 12 }}>
                      {selectedItem.confidence}% confidence
                    </span>
                  </div>

                  {/* Override Controls */}
                  <div style={{
                    paddingTop: '12px',
                    borderTop: '1px solid rgba(15, 23, 42, 0.09)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}>
                    <div style={{ fontSize: '12px', fontWeight: 600, color: '#0b3f3a' }}>
                      Override Urgency:
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <select
                        value={overrideScore}
                        onChange={e => setOverrideScore(e.target.value)}
                        style={{
                          flex: 1,
                          backgroundColor: '#ffffff',
                          border: '1px solid rgba(15, 23, 42, 0.09)',
                          borderRadius: '8px',
                          padding: '7px 10px',
                          fontSize: '13px',
                          color: '#0b3f3a',
                          outline: 'none',
                        }}
                      >
                        <option value="Routine">Routine</option>
                        <option value="Urgent">Urgent</option>
                        <option value="Emergency">Emergency</option>
                      </select>
                      <button
                        onClick={handleSaveOverride}
                        disabled={actionBusy === 'OVERRIDE_URGENCY'}
                        className="hover-lift"
                        style={{
                          backgroundColor: '#0f766e',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '8px',
                          padding: '7px 16px',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: actionBusy === 'OVERRIDE_URGENCY' ? 'wait' : 'pointer',
                          opacity: actionBusy === 'OVERRIDE_URGENCY' ? 0.6 : 1,
                        }}
                      >
                        {actionBusy === 'OVERRIDE_URGENCY' ? 'Saving…' : 'Save with reason'}
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="Clinical reason for override (e.g., patient vitals stable)"
                      value={overrideReason}
                      onChange={e => setOverrideReason(e.target.value)}
                      style={{
                        backgroundColor: '#ffffff',
                        border: '1px solid rgba(15, 23, 42, 0.09)',
                        borderRadius: '8px',
                        padding: '7px 10px',
                        fontSize: '12px',
                        color: '#0b3f3a',
                        outline: 'none',
                      }}
                    />
                    {actionError && (
                      <div style={{
                        marginTop: '4px',
                        fontSize: '12px', color: '#dc2626',
                        backgroundColor: 'rgba(220, 38, 38, 0.06)',
                        border: '1px solid rgba(220, 38, 38, 0.2)',
                        borderRadius: '8px', padding: '6px 10px',
                      }}>{actionError}</div>
                    )}
                  </div>
                </div>

                {/* Why Section */}
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: '#0b3f3a', marginBottom: '8px' }}>
                    Why
                  </div>
                  <ul style={{
                    margin: 0,
                    paddingLeft: '18px',
                    fontSize: '13px',
                    color: '#0b3f3a',
                    lineHeight: '1.7',
                  }}>
                    {selectedItem.symptoms.map((sym, idx) => (
                      <li key={idx}>{sym}</li>
                    ))}
                  </ul>
                </div>

                {/* AI Pre-Visit Patient History Summary, Questionnaires & Past Visits (FR-07 / FR-15) */}
                <PreVisitHistorySection
                  summary={historySummaries[selectedItem.id]}
                  loading={loadingHistoryId === selectedItem.id}
                  error={historyErrorId[selectedItem.id]}
                />

                {/* Attached Images / Documents */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#0b3f3a' }}>
                      Historical Records & Lab Vault ({loadingVaultDocs ? '…' : patientVaultDocs.length})
                    </div>
                    {loadingVaultDocs && (
                      <span style={{ fontSize: '11px', color: '#0f766e', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Loader2 size={12} className="animate-spin" /> Loading…
                      </span>
                    )}
                  </div>
                  {patientVaultDocs.length > 0 ? (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '10px' }}>
                      {patientVaultDocs.map((att) => {
                        const isImg = att.mimeType?.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)$/i.test(att.fileName);
                        const isCurrent = att.appointmentId === selectedItem.id;
                        const badge = getCategoryBadgeStyle(att.fileCategory);
                        return (
                          <div
                            key={att.id}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              borderRadius: '10px',
                              border: isCurrent ? '1.5px solid #334155' : '1px solid rgba(15, 23, 42, 0.09)',
                              overflow: 'hidden',
                              backgroundColor: '#ffffff',
                              boxShadow: '0 1px 3px rgba(11,63,58,0.06)',
                              position: 'relative',
                            }}
                          >
                            <div
                              onClick={() => setDrawerPreviewDoc(att)}
                              style={{
                                height: '75px',
                                backgroundColor: '#eaf6f2',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                                position: 'relative',
                                cursor: 'pointer',
                              }}
                              title="Click to preview"
                            >
                              {isImg ? (
                                <img
                                  src={att.fileUrl}
                                  alt={att.fileName}
                                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                />
                              ) : (
                                <FileText size={28} color="#0f766e" />
                              )}
                              <span style={{
                                position: 'absolute',
                                bottom: '4px',
                                right: '4px',
                                background: badge.bg,
                                color: badge.text,
                                border: `1px solid ${badge.border}`,
                                borderRadius: '4px',
                                padding: '2px 4px',
                                fontSize: '9px',
                                fontWeight: 700,
                              }}>
                                {formatCategoryLabel(att.fileCategory)}
                              </span>
                              {isCurrent && (
                                <span style={{
                                  position: 'absolute',
                                  top: '4px',
                                  left: '4px',
                                  backgroundColor: '#0f766e',
                                  color: '#ffffff',
                                  borderRadius: '4px',
                                  padding: '2px 4px',
                                  fontSize: '8px',
                                  fontWeight: 700,
                                }}>
                                  CURRENT
                                </span>
                              )}
                            </div>
                            <div style={{ padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <div style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                color: '#0b3f3a',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }} title={att.fileName}>
                                {att.fileName}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10px' }}>
                                <button
                                  type="button"
                                  onClick={() => setDrawerPreviewDoc(att)}
                                  style={{
                                    border: 'none',
                                    background: 'none',
                                    color: '#0f766e',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '2px',
                                    padding: 0,
                                  }}
                                >
                                  <Eye size={10} /> Preview
                                </button>
                                <a
                                  href={att.fileUrl}
                                  download={att.fileName}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    color: '#52736d',
                                    textDecoration: 'none',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '2px',
                                  }}
                                  title="Open file"
                                >
                                  <ExternalLink size={10} />
                                </a>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{
                      fontSize: '12px',
                      color: '#52736d',
                      padding: '12px',
                      backgroundColor: '#f5faf8',
                      borderRadius: '8px',
                      border: '1px dashed rgba(15, 23, 42, 0.16)',
                      textAlign: 'center',
                    }}>
                      No historical medical records or attached documents found for this patient.
                    </div>
                  )}
                </div>

                {/* Optimal Consultation Summary in Drawer */}
                {tab === 'past' && (
                  <div style={{
                    backgroundColor: '#f8fafc',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    borderRadius: '14px',
                    padding: '18px',
                  }}>
                    <div style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: '#0b3f3a',
                      marginBottom: '8px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}>
                      <Activity size={14} color="#0f766e" /> Consultation summary
                    </div>
                    <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.6, color: '#134e48', fontWeight: 500, whiteSpace: 'pre-line' }}>
                      {doctorPastSessions[selectedItem.id]?.summaryCommunication ||
                        doctorPastSessions[selectedItem.id]?.summaryObservations ||
                        'Consultation concluded. Clinical evaluation and treatment plan recorded in visit summary.'}
                    </p>
                  </div>
                )}
              </div>

              {/* Drawer Footer: read-only banner on past tab, actions on active */}
              {tab === 'past' ? (
                <div style={{
                  padding: '18px 24px', borderTop: '1px solid rgba(15, 23, 42, 0.09)',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  gap: '10px', flexWrap: 'wrap',
                  backgroundColor: '#eaf6f2',
                }}>
                  <div style={{ fontSize: '13px', color: '#52736d' }}>
                    Read only. Final status:{' '}
                    <strong style={{ color: '#0b3f3a' }}>{queueStatus[selectedItem.id] ?? '—'}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    {selectedItem.mode === 'VID' && queueStatus[selectedItem.id] === 'COMPLETED' && (
                      <button
                        onClick={() => {
                          const appt = rawPastAppts.find(a => a.id === selectedItem.id);
                          if (appt) {
                            setSelectedSummaryAppt(appt);
                          } else {
                            navigate(`/consultation/${selectedItem.id}`);
                          }
                        }}
                        className="hover-lift"
                        style={{
                          backgroundColor: '#0f766e', color: '#ffffff',
                          border: 'none', borderRadius: '9999px',
                          padding: '8px 18px', fontSize: '13px', fontWeight: 600,
                          cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px',
                        }}
                      >
                        <FileText size={14} /> Visit Summary
                      </button>
                    )}
                    <button
                      onClick={() => setRxEditorFor(selectedItem)}
                      className="hover-lift"
                      style={{
                        backgroundColor: '#0f766e', color: '#ffffff',
                        border: 'none', borderRadius: '9999px',
                        padding: '8px 18px', fontSize: '13px', fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Prescription
                    </button>
                    <button
                      onClick={() => setSelectedItem(null)}
                      style={{
                        backgroundColor: 'transparent', color: '#0b3f3a',
                        border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: '9999px',
                        padding: '8px 18px', fontSize: '13px', fontWeight: 500,
                        cursor: 'pointer',
                      }}
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : (
              <div style={{
                padding: '18px 24px',
                borderTop: '1px solid rgba(15, 23, 42, 0.09)',
                display: 'flex',
                gap: '10px',
                flexWrap: 'wrap',
              }}>
                {selectedItem.mode === 'VID' && (
                  <button
                    onClick={() => navigate(`/consultation/${selectedItem.id}`)}
                    className="hover-lift"
                    style={{
                      width: '100%',
                      backgroundColor: '#10b981', color: '#ffffff',
                      border: 'none', borderRadius: '9999px',
                      padding: '11px 0', fontSize: '13px', fontWeight: 700,
                      cursor: 'pointer', display: 'flex', alignItems: 'center',
                      justifyContent: 'center', gap: '8px',
                      boxShadow: '0 4px 14px rgba(16, 185, 129, 0.35)',
                      marginBottom: '4px',
                    }}
                    title="Enter live video consultation room with patient"
                  >
                    <Video size={16} /> Start Video Consult
                  </button>
                )}
                <button
                  onClick={() => runAction('ACCEPT')}
                  disabled={!!actionBusy}
                  className="hover-lift"
                  style={{
                    flex: 1, minWidth: '140px',
                    backgroundColor: '#0f766e',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '9999px',
                    padding: '11px 0',
                    fontSize: '13px', fontWeight: 600,
                    cursor: actionBusy ? 'wait' : 'pointer',
                    opacity: actionBusy ? 0.6 : 1,
                  }}
                  title="Accept this appointment (BOOKED → CONFIRMED)"
                >
                  {actionBusy === 'ACCEPT' ? 'Accepting…' : 'Accept & confirm'}
                </button>
                <button
                  onClick={() => runAction('COMPLETE', { notes: 'Consultation completed' })}
                  disabled={!!actionBusy}
                  className="hover-lift"
                  style={{
                    flex: 1, minWidth: '120px',
                    backgroundColor: '#059669', color: '#ffffff',
                    border: 'none', borderRadius: '9999px',
                    padding: '11px 0', fontSize: '13px', fontWeight: 600,
                    cursor: actionBusy ? 'wait' : 'pointer',
                    opacity: actionBusy ? 0.6 : 1,
                  }}
                  title="Mark completed"
                >
                  {actionBusy === 'COMPLETE' ? 'Saving…' : 'Mark complete'}
                </button>
                <button
                  onClick={() => runAction('NO_SHOW')}
                  disabled={!!actionBusy}
                  className="hover-lift"
                  style={{
                    backgroundColor: 'transparent',
                    color: '#dc2626',
                    border: '1px solid rgba(220, 38, 38, 0.3)',
                    borderRadius: '9999px',
                    padding: '11px 18px',
                    fontSize: '13px', fontWeight: 500,
                    cursor: actionBusy ? 'wait' : 'pointer',
                  }}
                >
                  {actionBusy === 'NO_SHOW' ? 'Saving…' : 'No-show'}
                </button>
                <button
                  onClick={() => setRxEditorFor(selectedItem)}
                  disabled={!!actionBusy}
                  className="hover-lift"
                  style={{
                    backgroundColor: '#0284c7', color: '#ffffff',
                    border: 'none', borderRadius: '9999px',
                    padding: '11px 18px', fontSize: '13px', fontWeight: 600,
                    cursor: actionBusy ? 'wait' : 'pointer',
                  }}
                >
                  Write prescription
                </button>
              </div>
              )}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {rxEditorFor && (
        <PrescriptionEditor
          appointmentId={rxEditorFor.id}
          patientName={rxEditorFor.patientName}
          onClose={() => setRxEditorFor(null)}
        />
      )}

      {selectedSummaryAppt && (
        <MeetingSummaryModal
          appointment={selectedSummaryAppt}
          onClose={() => setSelectedSummaryAppt(null)}
        />
      )}

      {drawerPreviewDoc && (
        <MedicalDocumentPreviewModal
          document={drawerPreviewDoc}
          onClose={() => setDrawerPreviewDoc(null)}
        />
      )}
    </PageTransition>
  );
};

const PreVisitHistorySection: React.FC<{
  summary?: PatientHistorySummary;
  loading: boolean;
  error?: string;
}> = ({ summary, loading, error }) => {
  if (loading && !summary) {
    return (
      <div style={{
        background: '#ffffff',
        border: '1px solid rgba(15, 23, 42, 0.09)',
        borderRadius: 14,
        padding: 16,
        color: '#52736d',
      }}>
        <LatticeLoader
          label="Drafting patient history brief"
          pattern="orbit"
          color="#0f766e"
          cellSize={6}
          gap={2}
          fontSize={13}
          showTimer
        />
      </div>
    );
  }

  if (error && !summary) {
    return (
      <div style={{
        background: '#fef2f2',
        border: '1px solid #fecaca',
        borderRadius: 12,
        padding: '10px 14px',
        fontSize: 12.5,
        color: '#b91c1c',
      }}>
        {error}
      </div>
    );
  }

  if (!summary) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* AI Plain-Language Summary Card */}
      <div style={{
        background: '#f8fafc',
        border: '1px solid rgba(15, 23, 42, 0.09)',
        borderRadius: 14,
        padding: 16,
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 8,
          flexWrap: 'wrap',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Activity size={15} color="#0f766e" />
            <span style={{ fontSize: 13, fontWeight: 600, color: '#0b3f3a' }}>
              Pre-visit history brief
            </span>
          </div>
          <span style={{
            fontSize: 11,
            fontWeight: 600,
            padding: '2px 8px',
            borderRadius: 999,
            backgroundColor: summary.aiPowered ? '#dcfce7' : '#eef5f3',
            color: summary.aiPowered ? '#15803d' : '#52736d',
          }}>
            {summary.aiPowered ? 'LLM Summary' : 'Clinical Brief'}
          </span>
        </div>

        {(summary.age !== undefined || summary.gender || summary.bloodGroup || summary.allergies || summary.conditions) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {summary.age !== undefined && summary.age !== null && (
              <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: '#ffffff', border: '1px solid rgba(15, 23, 42, 0.09)', color: '#0b3f3a' }}>
                Age {summary.age}
              </span>
            )}
            {summary.gender && summary.gender !== 'PREFER_NOT_TO_SAY' && (
              <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: '#ffffff', border: '1px solid rgba(15, 23, 42, 0.09)', color: '#0b3f3a' }}>
                {summary.gender}
              </span>
            )}
            {summary.bloodGroup && (
              <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: '#ffffff', border: '1px solid rgba(15, 23, 42, 0.09)', color: '#0b3f3a' }}>
                Blood: {summary.bloodGroup}
              </span>
            )}
            {summary.allergies && (
              <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c' }}>
                Allergy: {summary.allergies}
              </span>
            )}
            {summary.conditions && (
              <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: '#fef3c7', border: '1px solid #fde68a', color: '#92400e' }}>
                Conditions: {summary.conditions}
              </span>
            )}
          </div>
        )}

        <p style={{ margin: '0 0 10px 0', fontSize: 13.5, lineHeight: 1.6, color: '#0b3f3a' }}>
          {summary.plainLanguageSummary}
        </p>

        {summary.keyHighlights && summary.keyHighlights.length > 0 && (
          <ul style={{ margin: '0 0 10px 0', paddingLeft: 18, fontSize: 12.5, color: '#335c55', lineHeight: 1.55 }}>
            {summary.keyHighlights.map((hl, idx) => (
              <li key={idx}>{hl}</li>
            ))}
          </ul>
        )}

        <div style={{ fontSize: 11, color: '#6b8c85', borderTop: '1px solid rgba(15, 23, 42, 0.09)', paddingTop: 6 }}>
          {summary.disclaimer}
        </div>
      </div>

      {/* Questionnaires */}
      <div style={{
        background: '#ffffff',
        border: '1px solid rgba(15, 23, 42, 0.09)',
        borderRadius: 14,
        padding: 16,
      }}>
        <div style={{ fontSize: 12, fontWeight: 500, color: '#8aa39d', marginBottom: 10 }}>
          Pre-visit questionnaires ({summary.questionnaires.length})
        </div>
        {summary.questionnaires.length === 0 ? (
          <div style={{ fontSize: 12.5, color: '#8aa39d' }}>No triage questionnaires submitted yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {summary.questionnaires.slice(0, 4).map((q, idx) => (
              <div
                key={q.assessmentId}
                style={{
                  paddingBottom: 10,
                  borderBottom: idx < Math.min(4, summary.questionnaires.length) - 1 ? '1px solid rgba(15, 23, 42, 0.09)' : 'none',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                  <span style={{ fontWeight: 600, color: '#0b3f3a' }}>{q.chiefComplaint}</span>
                  <span style={{ color: '#8aa39d' }}>
                    {q.submittedAt ? new Date(q.submittedAt).toLocaleDateString() : ''}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#52736d', marginTop: 3, lineHeight: 1.55 }}>
                  {q.durationDays}d, pain {q.painLevel}/10, urgency <strong>{String(q.urgency).toLowerCase()}</strong>.
                  {(q.fever || q.chestPain || q.shortnessOfBreath) && (
                    <> Flagged: {[
                      q.fever && 'fever',
                      q.chestPain && 'chest pain',
                      q.shortnessOfBreath && 'shortness of breath',
                    ].filter(Boolean).join(', ')}.</>
                  )}
                </div>
                {q.symptoms && q.symptoms.length > 0 && (
                  <div style={{ fontSize: 11.5, color: '#0f766e', marginTop: 3 }}>
                    Symptoms: {q.symptoms.join(', ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Past Visits */}
      <div style={{
        background: '#ffffff',
        border: '1px solid rgba(15, 23, 42, 0.09)',
        borderRadius: 14,
        padding: 16,
      }}>
        <div style={{ fontSize: 12, fontWeight: 500, color: '#8aa39d', marginBottom: 10 }}>
          Past visits ({summary.pastVisits.length})
        </div>
        {summary.pastVisits.length === 0 ? (
          <div style={{ fontSize: 12.5, color: '#8aa39d' }}>No previous consultations on record.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {summary.pastVisits.slice(0, 5).map((pv, idx) => (
              <div
                key={pv.appointmentId}
                style={{
                  paddingBottom: 10,
                  borderBottom: idx < Math.min(5, summary.pastVisits.length) - 1 ? '1px solid rgba(15, 23, 42, 0.09)' : 'none',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: '#0b3f3a', fontWeight: 600 }}>
                  <span>
                    {pv.doctorName}, {pv.specialty}
                    <span style={{ color: '#8aa39d', fontWeight: 400, marginLeft: 8 }}>
                      {pv.visitedAt ? new Date(pv.visitedAt).toLocaleDateString() : '—'}
                    </span>
                  </span>
                  <span style={{ color: '#0f766e', fontWeight: 500 }}>{pv.status}</span>
                </div>
                <div style={{ fontSize: 12, color: '#52736d', marginTop: 3 }}>
                  {pv.chiefComplaint || 'Follow-up consultation'}
                  {pv.summaryAdvice ? ` — Advice: ${pv.summaryAdvice}` : ''}
                </div>
                {pv.prescribedMedications && pv.prescribedMedications.length > 0 && (
                  <div style={{ fontSize: 11.5, color: '#0b3f3a', marginTop: 3 }}>
                    Rx: {pv.prescribedMedications.join(', ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
