import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion, useScroll, useSpring } from 'framer-motion';
import {
  Bell,
  ChevronDown,
  User as UserIcon,
  LogOut,
  Shield,
  ShoppingBag,
} from 'lucide-react';
import type { User } from '../types';
import { useNotifications } from '../context/NotificationContext';

interface HeaderProps {
  currentUser: User | null;
  onOpenAuth: () => void;
  onOpenRegister?: () => void;
  onLogout: () => void;
  onGetCare: () => void;
  onGoHome: () => void;
}

const EASE_HEADER = [0.2, 0.65, 0.3, 0.9] as const;

function getInitials(name?: string): string {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  onOpenAuth,
  onOpenRegister,
  onLogout,
  onGetCare,
  onGoHome,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = useReducedMotion();
  const { unreadCount, setDrawerOpen } = useNotifications();

  const isDoctor = currentUser?.role === 'DOCTOR';
  const isPatient = currentUser?.role === 'PATIENT';
  const isAdmin = currentUser?.role === 'ADMIN';
  const isPharmacist = currentUser?.role === 'PHARMACIST';

  // Smooth scroll tracking via Framer Motion
  const { scrollY, scrollYProgress } = useScroll();
  const smoothScaleX = useSpring(scrollYProgress, {
    stiffness: 90,
    damping: 26,
    mass: 0.25,
    restDelta: 0.0001,
  });

  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    let wasScrolled = window.scrollY > 24;
    setIsScrolled(wasScrolled);

    return scrollY.on('change', (latest) => {
      // Deadband hysteresis: activate at 32px, deactivate at 12px
      if (!wasScrolled && latest > 32) {
        wasScrolled = true;
        setIsScrolled(true);
      } else if (wasScrolled && latest < 12) {
        wasScrolled = false;
        setIsScrolled(false);
      }
    });
  }, [scrollY]);

  // Mobile menu
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 860 : false
  );

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 860);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // User dropdown menu state
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const userDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (userDropdownRef.current && !userDropdownRef.current.contains(e.target as Node)) {
        setUserDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [userDropdownOpen]);

  useEffect(() => {
    if (!userDropdownOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUserDropdownOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [userDropdownOpen]);

  // Section-anchor active state tracking (Scroll Spy for Guest Landing)
  const [activeSection, setActiveSection] = useState<'home' | 'find-care' | 'specialties' | 'for-hospitals'>('home');

  // Header navigation pill tracking (single sliding capsule, no stale hover backgrounds)
  const [hoveredNavId, setHoveredNavId] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const navItemRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [navPillRect, setNavPillRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (currentUser || (location.pathname !== '/' && location.pathname !== '')) {
      return;
    }

    const checkActiveSection = () => {
      const scrollY = window.scrollY || window.pageYOffset;
      const offset = 140; // Offset for header + margin

      const findCareEl = document.getElementById('find-care') || document.getElementById('find-doctors');
            const specialtiesEl = document.getElementById('specialties');
      const forHospitalsEl = document.getElementById('for-hospitals');

      const findCareTop = findCareEl ? findCareEl.offsetTop - offset : 400;
            const specialtiesTop = specialtiesEl ? specialtiesEl.offsetTop - offset : 1800;
      const forHospitalsTop = forHospitalsEl ? forHospitalsEl.offsetTop - offset : 2400;

      if (scrollY >= forHospitalsTop) {
        setActiveSection('for-hospitals');
      } else if (scrollY >= specialtiesTop) {
        setActiveSection('specialties');
      } else if (scrollY >= findCareTop) {
        setActiveSection('find-care');
      } else {
        setActiveSection('home');
      }
    };

    window.addEventListener('scroll', checkActiveSection, { passive: true });
    checkActiveSection();
    return () => window.removeEventListener('scroll', checkActiveSection);
  }, [currentUser, location.pathname]);

  // Active tab detection for Patient
  const isPatientDashboard = isPatient && (location.pathname === '/patient' || location.pathname === '/');
  const isDoctors = location.pathname.startsWith('/doctors');
  const isBookVisit = isPatient && location.pathname === '/book';
  const isMyAppointments = isPatient && location.pathname.startsWith('/appointments');
  const isPrescriptions  = isPatient && location.pathname.startsWith('/prescriptions');
  const isRecords        = isPatient && (location.pathname.startsWith('/patient/records') || location.pathname.startsWith('/records'));
  const isHospitals      = isPatient && location.pathname.startsWith('/hospitals');

  // Active tab detection for Doctor
  const doctorHash = location.hash;
  const isDoctorQueue = isDoctor && location.pathname === '/doctor' && (!doctorHash || doctorHash === '#my-queue' || doctorHash === '#queue');
  const isDoctorAvailability = isDoctor && location.pathname === '/doctor' && doctorHash === '#availability';
  const isDoctorPatients = isDoctor && location.pathname === '/doctor' && doctorHash === '#patients';
  const isDoctorPrescriptions = isDoctor && (location.pathname.startsWith('/doctor/prescriptions') || (location.pathname === '/doctor' && doctorHash === '#prescriptions') || location.pathname.startsWith('/prescriptions'));
  const isDoctorTranscripts = isDoctor && location.pathname === '/doctor' && doctorHash === '#transcripts';

  // Active tab detection for Admin
  const adminHash = location.hash;
  const isAdminOverview = isAdmin && location.pathname.startsWith('/admin') && (!adminHash || adminHash === '#overview' || adminHash === '');
  const isAdminAnalytics = isAdmin && location.pathname.startsWith('/admin') && adminHash === '#analytics';
  const isAdminDoctors = isAdmin && (location.pathname === '/admin/doctors' || (location.pathname.startsWith('/admin') && adminHash === '#doctors'));
  const isAdminConsultations = isAdmin && location.pathname.startsWith('/admin') && (adminHash === '#consultations' || adminHash === '#appointments');
  const isAdminPayments = isAdmin && location.pathname.startsWith('/admin') && adminHash === '#payments';

  const guestNavItems = [
    {
      id: 'home',
      label: 'Home',
      href: '/',
      onClick: (e: React.MouseEvent) => {
        e.preventDefault();
        navigate('/');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setActiveSection('home');
      },
      isActive: activeSection === 'home' && (!location.hash || location.hash === '#home' || location.hash === ''),
    },
    {
      id: 'find-care',
      label: 'Find care',
      href: '/doctors',
      onClick: (e: React.MouseEvent) => {
        e.preventDefault();
        if (location.pathname === '/') {
          const el = document.getElementById('find-care') || document.getElementById('find-doctors');
          if (el) el.scrollIntoView({ behavior: 'smooth' });
          else navigate('/doctors');
        } else {
          navigate('/doctors');
        }
        setActiveSection('find-care');
      },
      isActive: isDoctors || activeSection === 'find-care',
    },
    {
      id: 'specialties',
      label: 'Specialties',
      href: '/doctors',
      onClick: (e: React.MouseEvent) => {
        e.preventDefault();
        if (location.pathname === '/') {
          const el = document.getElementById('specialties');
          if (el) el.scrollIntoView({ behavior: 'smooth' });
          else navigate('/doctors');
        } else {
          navigate('/doctors');
        }
        setActiveSection('specialties');
      },
      isActive: activeSection === 'specialties',
    },
        {
      id: 'for-hospitals',
      label: 'For hospitals',
      href: '#for-hospitals',
      onClick: (e: React.MouseEvent) => {
        e.preventDefault();
        const el = document.getElementById('for-hospitals');
        if (el) el.scrollIntoView({ behavior: 'smooth' });
        else onGetCare();
        setActiveSection('for-hospitals');
      },
      isActive: activeSection === 'for-hospitals',
    },
    {
      id: 'pharmacy-store',
      label: 'Pharmacy',
      href: '/store',
      onClick: (e: React.MouseEvent) => {
        e.preventDefault();
        navigate('/store');
      },
      isActive: location.pathname.startsWith('/store') || location.pathname === '/cart',
    },
  ];

  // Active navigation items for Floating Capsule Navigation Bar
  const currentNavItems = !currentUser
    ? guestNavItems.map(item => ({
        id: item.id,
        label: item.label,
        href: item.href,
        isActive: item.isActive,
        onClick: item.onClick,
      }))
    : isPatient
    ? [
        { id: 'dashboard', label: 'Dashboard', href: '/patient', isActive: isPatientDashboard, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/patient'); } },
        { id: 'doctors', label: 'Find Doctors', href: '/doctors', isActive: isDoctors, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/doctors'); } },
        { id: 'book', label: 'Book Visit', href: '/book', isActive: isBookVisit, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/book'); } },
        { id: 'appointments', label: 'My Appointments', href: '/appointments', isActive: isMyAppointments, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/appointments'); } },
        { id: 'prescriptions', label: 'Prescriptions', href: '/prescriptions', isActive: isPrescriptions, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/prescriptions'); } },
        { id: 'records', label: 'Medical Records', href: '/patient/records', isActive: isRecords, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/patient/records'); } },
        { id: 'hospitals', label: 'Hospitals', href: '/hospitals', isActive: isHospitals, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/hospitals'); } },
        { id: 'pharmacy', label: 'Pharmacy', href: '/store', isActive: location.pathname.startsWith('/store') || location.pathname.startsWith('/orders/pharmacy') || location.pathname === '/cart', onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/store'); } },
      ]
    : isDoctor
    ? [
        { id: 'queue', label: 'My Queue', href: '/doctor#my-queue', isActive: isDoctorQueue, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/doctor#my-queue'); } },
        { id: 'avail', label: 'Availability', href: '/doctor#availability', isActive: isDoctorAvailability, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/doctor#availability'); } },
        { id: 'patients', label: 'Patients', href: '/doctor#patients', isActive: isDoctorPatients, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/doctor#patients'); } },
        { id: 'prescriptions', label: 'Prescriptions', href: '/doctor/prescriptions', isActive: isDoctorPrescriptions, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/doctor/prescriptions'); } },
        { id: 'transcripts', label: 'AI Summaries', href: '/doctor#transcripts', isActive: isDoctorTranscripts, onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/doctor#transcripts'); } },
      ]
    : isAdmin
    ? [
        {
          id: 'admin-overview',
          label: 'Overview',
          href: '/admin#overview',
          isActive: isAdminOverview,
          onClick: (e: React.MouseEvent) => {
            e.preventDefault();
            navigate('/admin#overview');
          },
        },
        {
          id: 'admin-analytics',
          label: 'Analytics',
          href: '/admin#analytics',
          isActive: isAdminAnalytics,
          onClick: (e: React.MouseEvent) => {
            e.preventDefault();
            navigate('/admin#analytics');
          },
        },
        {
          id: 'admin-doctors',
          label: 'Doctor Verification',
          href: '/admin#doctors',
          isActive: isAdminDoctors,
          onClick: (e: React.MouseEvent) => {
            e.preventDefault();
            navigate('/admin#doctors');
          },
        },
        {
          id: 'admin-consultations',
          label: 'Consultations',
          href: '/admin#consultations',
          isActive: isAdminConsultations,
          onClick: (e: React.MouseEvent) => {
            e.preventDefault();
            navigate('/admin#consultations');
          },
        },
        {
          id: 'admin-payments',
          label: 'Financial Ledger',
          href: '/admin#payments',
          isActive: isAdminPayments,
          onClick: (e: React.MouseEvent) => {
            e.preventDefault();
            navigate('/admin#payments');
          },
        },
      ]
    : isPharmacist
    ? [
        { id: 'pharmacy', label: 'Pharmacy Queue', href: '/pharmacy', isActive: location.pathname.startsWith('/pharmacy'), onClick: (e: React.MouseEvent) => { e.preventDefault(); navigate('/pharmacy'); } },
      ]
    : [];

  const activeNavId = currentNavItems.find(item => item.isActive)?.id ?? null;

  useLayoutEffect(() => {
    const updatePill = () => {
      if (isMobile || !activeNavId) {
        setNavPillRect(null);
        return;
      }
      const activeEl = navItemRefs.current[activeNavId];
      if (!activeEl) {
        setNavPillRect(null);
        return;
      }
      setNavPillRect({
        x: activeEl.offsetLeft,
        y: activeEl.offsetTop,
        width: activeEl.offsetWidth,
        height: activeEl.offsetHeight,
      });
    };

    updatePill();

    const navEl = navRef.current;
    let observer: ResizeObserver | undefined;
    if (navEl && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updatePill);
      observer.observe(navEl);
    }
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(updatePill).catch(() => {});
    }
    window.addEventListener('resize', updatePill);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updatePill);
    };
  }, [activeNavId, isMobile, currentUser?.role, location.pathname, location.hash]);

  return (
    <>
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 50,
          width: '100%',
          /* Always-visible frosted chrome. Unscrolled: a whisper of white
             over the page. Scrolled: the chrome firms up with a hairline
             and a touch more opacity. Same backdrop-filter either way, so
             the transition is weight, not glass vs. no-glass. */
          backgroundColor: isScrolled ? 'rgba(255, 255, 255, 0.82)' : 'rgba(255, 255, 255, 0.55)',
          backdropFilter: 'blur(14px) saturate(1.25)',
          WebkitBackdropFilter: 'blur(14px) saturate(1.25)',
          borderBottom: isScrolled ? '1px solid rgba(15, 23, 42, 0.08)' : '1px solid rgba(15, 23, 42, 0.04)',
          boxShadow: isScrolled ? '0 1px 0 rgba(20, 60, 55, 0.03)' : 'none',
          height: '56px',
          transition: 'background-color 200ms ease, border-color 200ms ease, box-shadow 200ms ease',
        }}
      >
        {/* Main Header Inner Content */}
        <div
          style={{
            maxWidth: '1680px',
            margin: '0 auto',
            padding: '0 24px',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'nowrap',
            boxSizing: 'border-box',
            position: 'relative',
          }}
        >
          {/* LEFT: Logo mark (disc + ECG line) & wordmark ("pulsecare").
              Single load moment: the mark fades in and the ECG line draws
              itself from left to right over 700ms. That IS the signature.
              No continuous glow, no hover redraw — the brand's one beat. */}
          <div
            onClick={onGoHome}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              cursor: 'pointer',
              flexShrink: 0,
              userSelect: 'none',
            }}
            title="pulsecare Home"
          >
            <motion.div
              initial={reduced ? false : { scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.36, ease: 'easeOut' }}
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '50%',
                backgroundColor: '#0f766e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                position: 'relative',
              }}
            >
              <svg width={15} height={15} viewBox="0 0 24 24" fill="none" style={{ overflow: 'visible' }}>
                <motion.path
                  d="M2 12h4l3-7 4 14 3-7h6"
                  stroke="#ffffff"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={reduced ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.7, delay: reduced ? 0 : 0.42, ease: 'easeOut' }}
                />
              </svg>
            </motion.div>

            {/* Wordmark: single fade in, no per-letter stagger. */}
            <motion.div
              initial={reduced ? false : { opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: reduced ? 0 : 0.18, ease: 'easeOut' }}
              style={{
                fontFamily: "'Space Grotesk', sans-serif",
                fontSize: '18px',
                fontWeight: 600,
                color: '#0b3f3a',
                letterSpacing: '-0.025em',
                lineHeight: 1,
              }}
            >
              pulsecare
            </motion.div>
          </div>

          {/* MIDDLE: flat nav row with a 2px teal underline that slides to
              the active item. Measurement comes from navPillRect, same as
              before — only the visual changed from fill-pill to underline.
              No background chrome, no border, no padding. The underline
              IS the active state. */}
          {!isMobile && currentNavItems.length > 0 && (
            <nav
              ref={navRef}
              onMouseLeave={() => setHoveredNavId(null)}
              style={{
                display: 'inline-flex',
                alignItems: 'stretch',
                position: 'relative',
                gap: '4px',
                height: '100%',
              }}
            >
              {navPillRect && (
                <motion.span
                  aria-hidden="true"
                  initial={false}
                  animate={{ x: navPillRect.x, width: navPillRect.width }}
                  transition={
                    reduced
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 500, damping: 38, mass: 0.6 }
                  }
                  style={{
                    position: 'absolute',
                    left: 0,
                    bottom: 0,
                    height: '2px',
                    backgroundColor: '#0f766e',
                    borderRadius: '2px',
                    pointerEvents: 'none',
                    zIndex: 1,
                  }}
                />
              )}

              {currentNavItems.map((item) => {
                const isHovered = !item.isActive && hoveredNavId === item.id;
                return (
                  <a
                    key={item.id}
                    ref={(el) => { navItemRefs.current[item.id] = el; }}
                    href={item.href}
                    onClick={(e) => { setHoveredNavId(null); item.onClick(e); }}
                    onMouseEnter={() => setHoveredNavId(item.id)}
                    onMouseLeave={() => setHoveredNavId((prev) => (prev === item.id ? null : prev))}
                    style={{
                      position: 'relative',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 14px',
                      backgroundColor: 'transparent',
                      textDecoration: 'none',
                      cursor: 'pointer',
                      fontSize: '13.5px',
                      fontWeight: item.isActive ? 600 : 500,
                      color: item.isActive ? '#0b3f3a' : isHovered ? '#0b3f3a' : '#52736d',
                      fontFamily: "'Space Grotesk', sans-serif",
                      letterSpacing: '-0.01em',
                      transition: 'color 160ms cubic-bezier(0.22, 1, 0.36, 1)',
                      whiteSpace: 'nowrap',
                      height: '100%',
                    }}
                  >
                    {item.label}
                  </a>
                );
              })}
            </nav>
          )}

          {/* RIGHT: Action Buttons (Sign in / Sign up / "Book now" CTA) & Profile */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              flexShrink: 0,
            }}
          >
            {!currentUser && (
              <>
                {!isMobile && (
                  <>
                    <button
                      onClick={onOpenAuth}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        fontSize: '13.5px',
                        fontWeight: 500,
                        color: '#52736d',
                        cursor: 'pointer',
                        padding: '6px 10px',
                        fontFamily: "'Space Grotesk', sans-serif",
                        transition: 'color 150ms ease',
                      }}
                      onMouseEnter={e => (e.currentTarget.style.color = '#0b3f3a')}
                      onMouseLeave={e => (e.currentTarget.style.color = '#52736d')}
                    >
                      Sign in
                    </button>
                    <button
                      onClick={onOpenRegister || onOpenAuth}
                      style={{
                        backgroundColor: 'transparent',
                        color: '#0b3f3a',
                        border: '1px solid rgba(15, 23, 42, 0.18)',
                        borderRadius: '10px',
                        padding: '6px 14px',
                        fontSize: '13.5px',
                        fontWeight: 500,
                        cursor: 'pointer',
                        fontFamily: "'Space Grotesk', sans-serif",
                        transition: 'border-color 160ms ease, background-color 160ms ease',
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.35)';
                        e.currentTarget.style.backgroundColor = 'rgba(15, 23, 42, 0.03)';
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.18)';
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      Sign up
                    </button>
                  </>
                )}

                {/* Primary CTA — coral. Flat and still; no infinite pulse
                    (that read as a generic SaaS attention-grabber). Hover
                    nudges the color only. */}
                <button
                  onClick={onGetCare}
                  style={{
                    backgroundColor: '#ff6b5b',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '8px 16px',
                    fontSize: '13.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    fontFamily: "'Space Grotesk', sans-serif",
                    transition: 'background-color 160ms ease',
                    whiteSpace: 'nowrap',
                    letterSpacing: '-0.005em',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#e85949')}
                  onMouseLeave={e => (e.currentTarget.style.backgroundColor = '#ff6b5b')}
                >
                  Book now
                </button>
              </>
            )}

            {currentUser && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                {/* Notification Bell */}
                <button
                  type="button"
                  className="icon-pop"
                  onClick={() => setDrawerOpen(true)}
                  aria-label="Open notifications"
                  style={{
                    position: 'relative',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    background: 'none',
                    border: 'none',
                    padding: '4px',
                  }}
                  title="Notifications"
                >
                  <Bell size={18} color="#0b3f3a" />
                  {unreadCount > 0 && (
                    <span style={{
                      position: 'absolute',
                      top: '-2px',
                      right: '-4px',
                      backgroundColor: '#ff6b5b',
                      color: '#ffffff',
                      fontSize: '10px',
                      fontWeight: 700,
                      minWidth: '16px',
                      height: '16px',
                      padding: '0 4px',
                      borderRadius: '9999px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}>
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {/* User Dropdown Trigger */}
                <div ref={userDropdownRef} style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setUserDropdownOpen(prev => !prev)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '4px 8px 4px 4px',
                      borderRadius: '9999px',
                      border: '1px solid transparent',
                      backgroundColor: userDropdownOpen ? 'rgba(15, 118, 110, 0.08)' : 'transparent',
                      cursor: 'pointer',
                      fontFamily: "'Space Grotesk', sans-serif",
                      transition: 'background-color 150ms ease',
                      outline: 'none',
                    }}
                    onMouseEnter={e => {
                      if (!userDropdownOpen) e.currentTarget.style.backgroundColor = 'rgba(15, 118, 110, 0.05)';
                    }}
                    onMouseLeave={e => {
                      if (!userDropdownOpen) e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                    title="Account menu"
                    aria-expanded={userDropdownOpen}
                  >
                    <div style={{
                      width: '26px',
                      height: '26px',
                      borderRadius: '50%',
                      backgroundColor: '#0f766e',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '11px',
                      fontWeight: 600,
                      flexShrink: 0,
                      letterSpacing: 0,
                    }}>
                      {getInitials(currentUser.fullName)}
                    </div>
                    <span style={{
                      fontSize: '13px',
                      fontWeight: 500,
                      color: '#0b3f3a',
                      maxWidth: '140px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}>
                      {(currentUser.fullName || (isDoctor ? 'Doctor' : isAdmin ? 'Admin' : 'Patient')).split(' ')[0]}
                    </span>
                    <motion.div
                      animate={{ rotate: userDropdownOpen ? 180 : 0 }}
                      transition={{ duration: 0.18, ease: 'easeOut' }}
                      style={{ display: 'flex', alignItems: 'center' }}
                    >
                      <ChevronDown size={13} color="#52736d" />
                    </motion.div>
                  </button>

                  {/* Dropdown Menu ("down scroll") */}
                  <AnimatePresence>
                    {userDropdownOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.96 }}
                        transition={{ duration: 0.16, ease: [0.2, 0.65, 0.3, 0.9] }}
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 8px)',
                          right: 0,
                          minWidth: '220px',
                          backgroundColor: '#ffffff',
                          borderRadius: '16px',
                          border: '1px solid rgba(15, 23, 42, 0.09)',
                          boxShadow: '0 12px 32px rgba(11, 63, 58, 0.12), 0 2px 8px rgba(0, 0, 0, 0.04)',
                          padding: '8px',
                          zIndex: 1000,
                          fontFamily: "'Space Grotesk', sans-serif",
                        }}
                      >
                        {/* User Header Details */}
                        <div style={{
                          padding: '8px 10px 10px',
                          borderBottom: '1px solid rgba(15, 23, 42, 0.09)',
                          marginBottom: '6px',
                        }}>
                          <div style={{ fontWeight: 700, fontSize: '14px', color: '#0b3f3a' }}>
                            {currentUser.fullName}
                          </div>
                          {currentUser.email && (
                            <div style={{ fontSize: '12px', color: '#52736d', marginTop: '2px', wordBreak: 'break-all' }}>
                              {currentUser.email}
                            </div>
                          )}
                          <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{
                              width: '5px', height: '5px', borderRadius: '50%',
                              backgroundColor: isDoctor ? '#15803d' : '#0f766e',
                              flexShrink: 0,
                            }} />
                            <span style={{
                              fontSize: '11.5px',
                              fontWeight: 500,
                              color: '#52736d',
                              letterSpacing: 0,
                            }}>
                              Signed in as {
                                currentUser.role === 'DOCTOR' ? 'a doctor'
                                : currentUser.role === 'ADMIN' ? 'an administrator'
                                : currentUser.role === 'PHARMACIST' ? 'a pharmacist'
                                : 'a patient'
                              }
                            </span>
                          </div>
                        </div>

                        {/* Profile Button */}
                        {isAdmin ? (
                          <button
                            type="button"
                            onClick={() => {
                              setUserDropdownOpen(false);
                              navigate('/admin');
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '10px',
                              width: '100%',
                              padding: '9px 12px',
                              borderRadius: '10px',
                              border: 'none',
                              backgroundColor: 'transparent',
                              color: '#0b3f3a',
                              fontSize: '13px',
                              fontWeight: 500,
                              cursor: 'pointer',
                              fontFamily: "'Space Grotesk', sans-serif",
                              textAlign: 'left',
                              transition: 'background-color 140ms ease, color 140ms ease',
                            }}
                            onMouseEnter={e => e.currentTarget.style.backgroundColor = '#eaf6f2'}
                            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                          >
                            <Shield size={15} color="#0f766e" />
                            <span>Operations & Admin</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setUserDropdownOpen(false);
                              navigate(isDoctor ? '/doctor/profile' : '/profile');
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '10px',
                              width: '100%',
                              padding: '9px 12px',
                              borderRadius: '10px',
                              border: 'none',
                              backgroundColor: 'transparent',
                              color: '#0b3f3a',
                              fontSize: '13px',
                              fontWeight: 500,
                              cursor: 'pointer',
                              fontFamily: "'Space Grotesk', sans-serif",
                              textAlign: 'left',
                              transition: 'background-color 140ms ease, color 140ms ease',
                            }}
                            onMouseEnter={e => e.currentTarget.style.backgroundColor = '#eaf6f2'}
                            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                          >
                            <UserIcon size={15} color="#0f766e" />
                            <span>Profile</span>
                          </button>
                        )}

                        {isPatient && (
                          <button
                            type="button"
                            onClick={() => {
                              setUserDropdownOpen(false);
                              navigate('/orders/pharmacy');
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '10px',
                              width: '100%',
                              padding: '9px 12px',
                              borderRadius: '10px',
                              border: 'none',
                              backgroundColor: 'transparent',
                              color: '#0b3f3a',
                              fontSize: '13px',
                              fontWeight: 500,
                              cursor: 'pointer',
                              fontFamily: "'Space Grotesk', sans-serif",
                              textAlign: 'left',
                              transition: 'background-color 140ms ease, color 140ms ease',
                            }}
                            onMouseEnter={e => e.currentTarget.style.backgroundColor = '#eaf6f2'}
                            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                          >
                            <ShoppingBag size={15} color="#0f766e" />
                            <span>Pharmacy Orders</span>
                          </button>
                        )}

                        {/* Divider */}
                        <div style={{ height: '1px', backgroundColor: '#eef5f3', margin: '6px 4px' }} />

                        {/* Sign Out Button */}
                        <button
                          type="button"
                          onClick={() => {
                            setUserDropdownOpen(false);
                            onLogout();
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            width: '100%',
                            padding: '9px 12px',
                            borderRadius: '10px',
                            border: 'none',
                            backgroundColor: 'transparent',
                            color: '#dc2626',
                            fontSize: '13px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            fontFamily: "'Space Grotesk', sans-serif",
                            textAlign: 'left',
                            transition: 'background-color 140ms ease, color 140ms ease',
                          }}
                          onMouseEnter={e => e.currentTarget.style.backgroundColor = 'rgba(220, 38, 38, 0.08)'}
                          onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                          <LogOut size={15} color="#dc2626" />
                          <span>Sign out</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            )}

            {/* Mobile Hamburger / Morphing X Button */}
            {isMobile && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                aria-label="Toggle Navigation Menu"
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0b3f3a" strokeWidth="2.3" strokeLinecap="round">
                  <motion.line
                    animate={mobileMenuOpen ? { x1: 5, y1: 5, x2: 19, y2: 19 } : { x1: 4, y1: 7, x2: 20, y2: 7 }}
                    transition={{ duration: 0.24, ease: EASE_HEADER }}
                  />
                  <motion.line
                    animate={mobileMenuOpen ? { opacity: 0, x: -8 } : { opacity: 1, x: 0 }}
                    x1="4" y1="12" x2="20" y2="12"
                    transition={{ duration: 0.18 }}
                  />
                  <motion.line
                    animate={mobileMenuOpen ? { x1: 5, y1: 19, x2: 19, y2: 5 } : { x1: 4, y1: 17, x2: 20, y2: 17 }}
                    transition={{ duration: 0.24, ease: EASE_HEADER }}
                  />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Thin reading progress line. Only visible once the user is
            actually scrolling; invisible at rest so it doesn't add a
            second hairline under the header border. */}
        <motion.div
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: '1.5px',
            backgroundColor: '#0f766e',
            scaleX: reduced ? scrollYProgress : smoothScaleX,
            transformOrigin: '0%',
            zIndex: 10,
            pointerEvents: 'none',
            opacity: isScrolled ? 0.85 : 0,
            transition: 'opacity 200ms ease',
          }}
        />
      </header>

      {/* Mobile Slide-Down Panel with Stagger Reveal */}
      <AnimatePresence>
        {isMobile && mobileMenuOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: EASE_HEADER }}
            style={{
              position: 'fixed',
              top: '56px',
              left: 0,
              right: 0,
              zIndex: 49,
              backgroundColor: '#ffffff',
              borderBottom: '1px solid rgba(15, 23, 42, 0.09)',
              boxShadow: '0 10px 24px rgba(15, 23, 42, 0.10)',
              maxHeight: 'calc(100dvh - 56px)',
              overflowY: 'auto',
              fontFamily: "'Space Grotesk', sans-serif",
            }}
          >
            <div style={{ padding: '20px 24px 28px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {!currentUser && guestNavItems.map((item, idx) => (
                <motion.a
                  key={item.id}
                  href={item.href}
                  onClick={(e) => {
                    item.onClick(e);
                    setMobileMenuOpen(false);
                  }}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.03, duration: 0.2 }}
                  style={{
                    fontSize: '16px',
                    fontWeight: item.isActive ? 700 : 500,
                    color: item.isActive ? '#0f766e' : '#0b3f3a',
                    textDecoration: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>{item.label}</span>
                  {item.isActive && (
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#ff6b5b' }} />
                  )}
                </motion.a>
              ))}

              {currentUser && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingBottom: '12px', borderBottom: '1px solid rgba(15, 23, 42, 0.09)' }}>
                    <div style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      backgroundColor: '#0f766e',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 700,
                      fontSize: '13px',
                    }}>
                      {getInitials(currentUser.fullName)}
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '15px', color: '#0b3f3a' }}>
                        {currentUser.fullName || (isDoctor ? 'Doctor' : isAdmin ? 'Administrator' : 'Patient')}
                      </div>
                      <div style={{ fontSize: '12px', color: '#52796f' }}>
                        {currentUser.email}
                      </div>
                    </div>
                  </div>

                  {/* Role-specific Nav Items in Mobile Drawer */}
                  {currentNavItems.map((item) => (
                    <button
                      key={item.id}
                      onClick={(e) => {
                        item.onClick(e);
                        setMobileMenuOpen(false);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        border: item.isActive ? '1px solid rgba(15, 23, 42, 0.16)' : '1px solid rgba(15, 23, 42, 0.09)',
                        backgroundColor: item.isActive ? '#eaf6f2' : '#ffffff',
                        color: item.isActive ? '#0f766e' : '#0b3f3a',
                        fontWeight: item.isActive ? 700 : 500,
                        fontSize: '14px',
                        cursor: 'pointer',
                        fontFamily: "'Space Grotesk', sans-serif",
                      }}
                    >
                      <span>{item.label}</span>
                      {item.isActive && (
                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#0f766e' }} />
                      )}
                    </button>
                  ))}

                  <button
                    onClick={() => {
                      setMobileMenuOpen(false);
                      if (isDoctor) navigate('/doctor/profile');
                      else navigate('/profile');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      backgroundColor: '#ffffff',
                      color: '#0b3f3a',
                      fontWeight: 600,
                      fontSize: '14px',
                      cursor: 'pointer',
                      fontFamily: "'Space Grotesk', sans-serif",
                    }}
                  >
                    <UserIcon size={16} color="#0f766e" />
                    <span>My Profile</span>
                  </button>


                  <button
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onLogout();
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid rgba(220, 38, 38, 0.2)',
                      backgroundColor: 'rgba(220, 38, 38, 0.04)',
                      color: '#dc2626',
                      fontWeight: 600,
                      fontSize: '14px',
                      cursor: 'pointer',
                      fontFamily: "'Space Grotesk', sans-serif",
                      marginTop: '6px',
                    }}
                  >
                    <LogOut size={16} color="#dc2626" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}

              {!currentUser && (
                <div style={{ display: 'flex', gap: '12px', marginTop: '12px', paddingTop: '16px', borderTop: '1px solid rgba(15, 23, 42, 0.09)' }}>
                  <button
                    onClick={() => { onOpenAuth(); setMobileMenuOpen(false); }}
                    style={{
                      flex: 1,
                      padding: '10px 0',
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      borderRadius: '10px',
                      backgroundColor: 'transparent',
                      color: '#0b3f3a',
                      fontWeight: 600,
                      fontSize: '14px',
                      cursor: 'pointer',
                      fontFamily: "'Space Grotesk', sans-serif",
                    }}
                  >
                    Sign in
                  </button>
                  <button
                    onClick={() => { (onOpenRegister || onOpenAuth)(); setMobileMenuOpen(false); }}
                    style={{
                      flex: 1,
                      padding: '10px 0',
                      border: 'none',
                      borderRadius: '10px',
                      backgroundColor: '#0f766e',
                      color: '#ffffff',
                      fontWeight: 600,
                      fontSize: '14px',
                      cursor: 'pointer',
                      fontFamily: "'Space Grotesk', sans-serif",
                    }}
                  >
                    Sign up
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

    </>
  );
};
