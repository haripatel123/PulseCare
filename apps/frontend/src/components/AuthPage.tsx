import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  Eye,
  EyeOff,
  AlertCircle,
  Stethoscope,
  User as UserIcon,
  Clock,
} from 'lucide-react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { authApi } from '../services/api';
import { COMMON_SPECIALTIES, type Role, type User } from '../types';
import { PageTransition } from '../motion/PageTransition';
import { CustomSelect } from './CustomSelect';
import { PasswordStrengthMeter } from './PasswordStrengthMeter';
import { HospitalAutocomplete } from './HospitalAutocomplete';
import { validateStrongPassword } from '../utils/passwordValidator';
import { validatePhoneNumber } from '../utils/phoneValidator';
import { SHOW_SANDBOX_UI } from '../utils/sandboxUi';

interface AuthPageProps {
  onLoginSuccess: (user: User, token: string) => void;
  currentUser: User | null;
}

/* ============================================================
 * Shared animation spec — one collapse for every conditional
 * field, so the card grows and shrinks on toggle with coherent
 * timing instead of a dozen slightly-different animations.
 * ========================================================== */
const COLLAPSE_EASE = [0.22, 1, 0.36, 1] as const;
const collapseMotion = {
  initial: { height: 0, opacity: 0 },
  animate: { height: 'auto' as const, opacity: 1 },
  exit: { height: 0, opacity: 0 },
  transition: { duration: 0.28, ease: COLLAPSE_EASE },
  style: { overflow: 'hidden' },
};

const FONT = "'Space Grotesk', ui-sans-serif, system-ui, -apple-system, sans-serif";

/* ============================================================
 * Light-themed text field.
 * Label above an input with a hairline border that firms up to
 * teal on focus. Replaces the floating-label WaveInput so the
 * layout matches the reference's label-above-input pattern.
 * ========================================================== */
const LightField: React.FC<{
  id: string;
  label: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  placeholder?: string;
  rightElement?: React.ReactNode;
  autoComplete?: string;
}> = ({ id, label, type = 'text', value, onChange, required, placeholder, rightElement, autoComplete }) => {
  const [focused, setFocused] = useState(false);
  return (
    <div style={{ marginBottom: 18 }}>
      <label
        htmlFor={id}
        style={{
          display: 'block',
          fontSize: 13,
          fontWeight: 500,
          color: '#0b3f3a',
          marginBottom: 7,
          letterSpacing: 0,
        }}
      >
        {label}
      </label>
      <div style={{ position: 'relative' }}>
        <input
          id={id}
          type={type}
          value={value}
          required={required}
          placeholder={placeholder}
          autoComplete={autoComplete}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={e => onChange(e.target.value)}
          className="auth-input"
          style={{
            width: '100%',
            padding: '11px 14px',
            paddingRight: rightElement ? 42 : 14,
            background: '#ffffff',
            border: '1px solid ' + (focused ? 'rgba(15, 118, 110, 0.45)' : 'rgba(15, 23, 42, 0.12)'),
            borderRadius: 10,
            color: '#0b3f3a',
            fontSize: 14,
            fontFamily: FONT,
            outline: 'none',
            boxSizing: 'border-box',
            boxShadow: focused ? '0 0 0 3px rgba(15, 118, 110, 0.08)' : 'none',
            transition: 'border-color 0.18s ease, box-shadow 0.18s ease',
          }}
        />
        {rightElement && (
          <div style={{
            position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)',
            display: 'flex', alignItems: 'center',
          }}>
            {rightElement}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================
 * Left-panel product showcase.
 * The same chest-pain → cardiology verdict used by the landing
 * hero, so the first thing anyone sees — before they sign in —
 * is what the app actually produces. One signature card, nothing
 * else around it competing for attention.
 * ========================================================== */
const TriageSamplePanel: React.FC = () => (
  <div style={{
    background: '#ffffff',
    border: '1px solid rgba(15, 23, 42, 0.09)',
    borderRadius: 18,
    padding: 24,
    maxWidth: 440,
    fontFamily: FONT,
    boxShadow: '0 1px 2px rgba(11,63,58,.04), 0 12px 32px rgba(11,63,58,.05)',
  }}>
    {/* Window chrome — small cue this is a product view */}
    <div style={{
      display: 'flex', alignItems: 'center', gap: 6,
      fontSize: 11, color: '#8aa39d', marginBottom: 20,
    }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#f4d4cf' }} />
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#f0e6c3' }} />
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#cfe3d0' }} />
      <span style={{ marginLeft: 8 }}>pulsecare / your result</span>
    </div>

    {/* What you told us */}
    <div style={{ fontSize: 11, color: '#8aa39d', marginBottom: 8, fontWeight: 500 }}>
      You told us
    </div>
    <p style={{
      fontSize: 14, lineHeight: 1.55, color: '#2d4b45',
      margin: '0 0 20px',
    }}>
      &ldquo;Sharp chest tightness after climbing stairs, started this morning. Short of breath.&rdquo;
    </p>

    {/* Signature: urgency chip + verdict */}
    <div style={{
      background: '#fff9f0',
      border: '1px solid #f3d9a4',
      borderRadius: 12,
      padding: 14,
      marginBottom: 18,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#d97706' }} />
        <span style={{ fontSize: 12, fontWeight: 600, color: '#92400e' }}>
          See a doctor today
        </span>
      </div>
      <div style={{ fontSize: 12.5, lineHeight: 1.5, color: '#92400e' }}>
        Chest and breathing together can be time-sensitive.
      </div>
    </div>

    {/* Suggested specialty line */}
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      marginBottom: 10,
    }}>
      <span style={{ fontSize: 12, color: '#8aa39d', fontWeight: 500 }}>Suggested specialty</span>
      <span style={{ fontSize: 12, color: '#0f766e', fontWeight: 500 }}>Cardiology</span>
    </div>

    {/* Doctor row */}
    <div style={{
      display: 'flex', alignItems: 'center', gap: 12,
      padding: 12,
      background: '#f4faf8',
      border: '1px solid rgba(15, 23, 42, 0.09)',
      borderRadius: 10,
    }}>
      <div style={{
        width: 36, height: 36, borderRadius: 999,
        background: '#e3f1ed',
        color: '#0f766e',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 13, fontWeight: 600, flexShrink: 0,
      }}>
        RC
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: '#0b3f3a' }}>
          Dr. Robert Chen, FACC
        </div>
        <div style={{ fontSize: 12, color: '#52736d', marginTop: 1 }}>
          Asian Heart Institute, Mumbai
        </div>
      </div>
      <div style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        fontSize: 12, color: '#52736d', whiteSpace: 'nowrap',
      }}>
        <Clock size={12} strokeWidth={1.75} /> 2:30 PM
      </div>
    </div>
  </div>
);

export const AuthPage: React.FC<AuthPageProps> = ({ onLoginSuccess, currentUser }) => {
  const navigate = useNavigate();
  const location = useLocation();

  // Determine mode from route: /signup vs /login
  const isSignupRoute = location.pathname.includes('/signup');
  const [isLogin, setIsLogin] = useState<boolean>(!isSignupRoute);

  useEffect(() => {
    setIsLogin(!location.pathname.includes('/signup'));
  }, [location.pathname]);

  // Where to land after successful auth. Patients go to the public landing,
  // workforce roles (doctor/admin/pharmacist) go to their role dashboard.
  // A ?next= query param wins for deep-link flows.
  const nextParam = new URLSearchParams(location.search).get('next');
  const landingFor = (role: Role) =>
    nextParam ? nextParam
      : role === 'ADMIN'      ? '/admin/doctors'
      : role === 'PHARMACIST' ? '/pharmacy'
      : role === 'DOCTOR'     ? '/doctor'
                              : '/';

  useEffect(() => {
    if (currentUser) {
      navigate(landingFor(currentUser.role));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, navigate]);

  // Form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('PATIENT');
  const [showPassword, setShowPassword] = useState(false);

  // Doctor-only sign-up fields
  const [specialty, setSpecialty] = useState('');
  const [hospitalName, setHospitalName] = useState('');
  const [hospitalId, setHospitalId] = useState<string | undefined>(undefined);
  const [registrationNumber, setRegistrationNumber] = useState('');

  // Status state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const switchMode = (loginMode: boolean) => {
    setIsLogin(loginMode);
    setError(null);
    setSuccessMsg(null);
    navigate(loginMode ? '/login' : '/signup', { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      if (isLogin) {
        const normalizedEmail = email.trim().toLowerCase();
        const data = await authApi.login(normalizedEmail, password);
        authApi.saveAuth(data);
        setSuccessMsg('Signed in. Taking you in…');
        setTimeout(() => {
          onLoginSuccess(data.user, data.accessToken);
          navigate(landingFor(data.user.role));
        }, 400);
      } else {
        if (!fullName.trim()) {
          throw new Error('Please provide your full legal name');
        }
        const phoneValidation = validatePhoneNumber(phone);
        if (!phoneValidation.isValid) {
          throw new Error(phoneValidation.message);
        }
        const passwordValidation = validateStrongPassword(password);
        if (!passwordValidation.isValid) {
          throw new Error(passwordValidation.message);
        }

        if (role === 'DOCTOR') {
          if (!specialty.trim()) throw new Error('Please pick a specialty');
          if (!registrationNumber.trim()) throw new Error('Medical registration number is required');
        }

        const normalizedEmail = email.trim().toLowerCase();
        const data = await authApi.register({
          email: normalizedEmail,
          password,
          fullName: fullName.trim(),
          phone: phone.trim() || undefined,
          role,
          specialty: role === 'DOCTOR' ? specialty.trim() : undefined,
          hospitalName: role === 'DOCTOR' ? (hospitalName.trim() || undefined) : undefined,
          hospitalId: role === 'DOCTOR' ? hospitalId : undefined,
          registrationNumber: role === 'DOCTOR' ? registrationNumber.trim() : undefined,
        });

        authApi.saveAuth(data);
        setSuccessMsg('Account created. Taking you in…');
        setTimeout(() => {
          onLoginSuccess(data.user, data.accessToken);
          navigate(landingFor(data.user.role));
        }, 500);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // 1-click demo login (sandbox builds only)
  const handleQuickDemo = async (demoRole: 'PATIENT' | 'DOCTOR') => {
    setError(null);
    setLoading(true);
    const demoEmail = demoRole === 'DOCTOR' ? 'doctor.shah@pulsecare.com' : 'patient.test@pulsecare.com';
    const demoPass = 'Password123!';

    try {
      const data = await authApi.login(demoEmail, demoPass);
      authApi.saveAuth(data);
      setSuccessMsg(`Welcome, ${data.user.fullName.split(' ')[0]}. Taking you in…`);
      setTimeout(() => {
        onLoginSuccess(data.user, data.accessToken);
        navigate(landingFor(demoRole));
      }, 350);
    } catch {
      const fallbackUser: User = {
        id: demoRole === 'DOCTOR' ? 'demo-doctor-uuid' : 'demo-patient-uuid',
        email: demoEmail,
        fullName: demoRole === 'DOCTOR' ? 'Dr. Kavita Shah' : 'Sarah Jenkins',
        role: demoRole,
      };
      onLoginSuccess(fallbackUser, 'mock-jwt-token');
      navigate(landingFor(demoRole));
    } finally {
      setLoading(false);
    }
  };

  return (
    <PageTransition>
      <div style={{
        minHeight: '100vh',
        color: '#0b3f3a',
        fontFamily: FONT,
        /* The split's left pane uses the mint canvas as its background,
           the right pane uses white — same colours already used elsewhere
           in the app. The hairline between them provides the separation
           the reference gets from its dark / darker contrast. */
      }}>
        <style>{`
          .auth-split {
            display: grid;
            grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
            min-height: 100vh;
          }
          .auth-showcase {
            padding: 40px 48px;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            gap: 48px;
            background: #eaf6f2;
            border-right: 1px solid rgba(15, 23, 42, 0.08);
          }
          .auth-form-pane {
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 48px 24px;
            background: #ffffff;
          }
          .auth-input::placeholder {
            color: #8aa39d;
          }
          @media (max-width: 960px) {
            .auth-split { grid-template-columns: 1fr; }
            .auth-showcase { display: none; }
          }
        `}</style>

        <div className="auth-split">

          {/* ============ LEFT: product showcase ============ */}
          <div className="auth-showcase">
            {/* Top: logo + wordmark */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{
                width: 30, height: 30, borderRadius: '50%',
                background: '#0f766e',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12h4l3-7 4 14 3-7h6" />
                </svg>
              </div>
              <span style={{ fontSize: 19, fontWeight: 600, letterSpacing: '-0.025em', color: '#0b3f3a' }}>
                pulsecare
              </span>
            </div>

            {/* Middle: triage sample — the signature content */}
            <TriageSamplePanel />

            {/* Bottom: tagline */}
            <div>
              <h2 style={{
                fontSize: 30, fontWeight: 600,
                letterSpacing: '-0.025em', lineHeight: 1.18,
                color: '#0b3f3a', margin: 0, maxWidth: 500,
              }}>
                Describe what hurts. We find the urgency, the specialist, and the slot.
              </h2>
              <p style={{
                fontSize: 15, color: '#52736d',
                margin: '14px 0 0',
                maxWidth: 440,
              }}>
                Advisory triage. A doctor always reviews.
              </p>
            </div>
          </div>

          {/* ============ RIGHT: auth form ============ */}
          <div className="auth-form-pane">
            <motion.div
              layout
              transition={{ duration: 0.28, ease: COLLAPSE_EASE }}
              style={{ maxWidth: 400, width: '100%' }}
            >
              {/* Back link */}
              <Link
                to="/"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  fontSize: 13, color: '#52736d', textDecoration: 'none',
                  marginBottom: 32,
                }}
              >
                <ArrowLeft size={14} /> Back to home
              </Link>

              {/* Heading */}
              <h1 style={{
                fontSize: 34, fontWeight: 600,
                color: '#0b3f3a', letterSpacing: '-0.025em', lineHeight: 1.1,
                margin: '0 0 8px',
              }}>
                {isLogin ? 'Welcome back' : 'Create your account'}
              </h1>
              <p style={{
                fontSize: 15, color: '#52736d', margin: '0 0 28px', lineHeight: 1.5,
              }}>
                {isLogin
                  ? 'Sign in to pick up where you left off.'
                  : 'A few details and you can book your first visit.'}
              </p>

              {/* Tab strip with sliding teal underline */}
              <div style={{
                display: 'flex', gap: 28,
                marginBottom: 24,
                borderBottom: '1px solid rgba(15, 23, 42, 0.08)',
              }}>
                {([
                  { mode: true, label: 'Sign in' },
                  { mode: false, label: 'Create account' },
                ] as const).map(({ mode, label }) => {
                  const active = isLogin === mode;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => switchMode(mode)}
                      style={{
                        position: 'relative',
                        padding: '12px 0',
                        background: 'transparent',
                        border: 'none',
                        color: active ? '#0b3f3a' : '#52736d',
                        fontSize: 14,
                        fontWeight: active ? 600 : 500,
                        cursor: 'pointer',
                        fontFamily: FONT,
                        transition: 'color 0.2s ease',
                        letterSpacing: 0,
                      }}
                    >
                      {label}
                      {active && (
                        <motion.span
                          layoutId="auth-tab-underline"
                          style={{
                            position: 'absolute',
                            left: 0, right: 0, bottom: -1,
                            height: 2, background: '#0f766e', borderRadius: 2,
                          }}
                          transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.7 }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Error */}
              {error && (
                <div style={{
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  borderRadius: 10,
                  padding: '11px 14px',
                  marginBottom: 18,
                  display: 'flex', alignItems: 'center', gap: 10,
                  color: '#dc2626', fontSize: 13,
                }}>
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              {/* Success */}
              {successMsg && (
                <div style={{
                  background: '#ecfdf5',
                  border: '1px solid rgba(15, 118, 110, 0.28)',
                  borderRadius: 10,
                  padding: '11px 14px',
                  marginBottom: 18,
                  display: 'flex', alignItems: 'center', gap: 10,
                  color: '#0f766e', fontSize: 13,
                }}>
                  <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
                  <span>{successMsg}</span>
                </div>
              )}

              <form onSubmit={handleSubmit}>
                {/* Role picker — signup only */}
                <AnimatePresence initial={false}>
                  {!isLogin && (
                    <motion.div key="role" {...collapseMotion}>
                      <div style={{ paddingBottom: 18 }}>
                        <label style={{
                          display: 'block', fontSize: 13, fontWeight: 500,
                          color: '#0b3f3a', marginBottom: 8, letterSpacing: 0,
                        }}>
                          Which one are you?
                        </label>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                          <div
                            onClick={() => setRole('PATIENT')}
                            style={{
                              padding: '12px 14px',
                              borderRadius: 10,
                              border: `1.5px solid ${role === 'PATIENT' ? '#0f766e' : 'rgba(15, 23, 42, 0.09)'}`,
                              background: role === 'PATIENT' ? '#f0faf7' : '#ffffff',
                              cursor: 'pointer',
                              display: 'flex', alignItems: 'center', gap: 10,
                              transition: 'border-color 0.15s ease, background-color 0.15s ease',
                            }}
                          >
                            <UserIcon size={16} color={role === 'PATIENT' ? '#0f766e' : '#8aa39d'} />
                            <div>
                              <div style={{ fontSize: 13, fontWeight: 600, color: '#0b3f3a' }}>Patient</div>
                              <div style={{ fontSize: 12, color: '#52736d' }}>Looking for care</div>
                            </div>
                          </div>

                          <div
                            onClick={() => setRole('DOCTOR')}
                            style={{
                              padding: '12px 14px',
                              borderRadius: 10,
                              border: `1.5px solid ${role === 'DOCTOR' ? '#0f766e' : 'rgba(15, 23, 42, 0.09)'}`,
                              background: role === 'DOCTOR' ? '#f0faf7' : '#ffffff',
                              cursor: 'pointer',
                              display: 'flex', alignItems: 'center', gap: 10,
                              transition: 'border-color 0.15s ease, background-color 0.15s ease',
                            }}
                          >
                            <Stethoscope size={16} color={role === 'DOCTOR' ? '#0f766e' : '#8aa39d'} />
                            <div>
                              <div style={{ fontSize: 13, fontWeight: 600, color: '#0b3f3a' }}>Doctor</div>
                              <div style={{ fontSize: 12, color: '#52736d' }}>Seeing patients</div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Full name — signup only */}
                <AnimatePresence initial={false}>
                  {!isLogin && (
                    <motion.div key="fullName" {...collapseMotion}>
                      <LightField
                        id="fullName"
                        label="Full name"
                        type="text"
                        required
                        value={fullName}
                        onChange={setFullName}
                        autoComplete="name"
                      />
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Email */}
                <LightField
                  id="email"
                  label="Email"
                  type="email"
                  required
                  value={email}
                  onChange={setEmail}
                  autoComplete="email"
                />

                {/* Phone — signup only */}
                <AnimatePresence initial={false}>
                  {!isLogin && (
                    <motion.div key="phone" {...collapseMotion}>
                      <LightField
                        id="phone"
                        label="Phone (optional)"
                        type="tel"
                        value={phone}
                        onChange={setPhone}
                        autoComplete="tel"
                      />
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Doctor-specific fields — signup + Doctor role */}
                <AnimatePresence initial={false}>
                  {!isLogin && role === 'DOCTOR' && (
                    <motion.div key="doctor" {...collapseMotion}>
                      <div style={{
                        padding: '16px 14px 4px', borderRadius: 12,
                        border: '1px solid rgba(15, 23, 42, 0.09)',
                        background: '#f3faf8',
                        marginBottom: 18,
                      }}>
                        <div style={{
                          fontSize: 13, fontWeight: 500, color: '#0f766e',
                          marginBottom: 12, letterSpacing: 0,
                        }}>
                          A few things for your doctor profile
                        </div>

                        <div style={{ marginBottom: 12 }}>
                          <label style={{
                            display: 'block', fontSize: 12, fontWeight: 500,
                            color: '#5e7b76', marginBottom: 6,
                          }}>
                            Specialty
                          </label>
                          <CustomSelect
                            value={specialty}
                            onChange={setSpecialty}
                            options={COMMON_SPECIALTIES.map(s => ({ value: s, label: s }))}
                            placeholder="Select your specialty"
                            variant="input"
                          />
                        </div>

                        <HospitalAutocomplete
                          id="hospital"
                          value={hospitalName}
                          onChange={(name, pickedId) => {
                            setHospitalName(name);
                            setHospitalId(pickedId);
                          }}
                        />

                        <LightField
                          id="registration"
                          label="Medical registration number"
                          type="text"
                          required
                          value={registrationNumber}
                          onChange={setRegistrationNumber}
                        />

                        <div style={{
                          marginTop: 4, padding: '10px 12px',
                          background: '#ffffff',
                          border: '1px solid rgba(15, 23, 42, 0.09)',
                          borderRadius: 8, fontSize: 12, color: '#5e7b76', lineHeight: 1.5,
                          display: 'flex', gap: 8, alignItems: 'flex-start',
                        }}>
                          <FileText size={13} color="#0f766e" style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>
                            An admin reviews doctor accounts before you show up in patient search.
                          </span>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Forgot-password link — login only */}
                <AnimatePresence initial={false}>
                  {isLogin && (
                    <motion.div key="forgot" {...collapseMotion}>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: -4 }}>
                        <Link
                          to="/auth/forgot-password"
                          style={{
                            fontSize: 12, color: '#0f766e',
                            textDecoration: 'none', fontWeight: 500,
                          }}
                        >
                          Forgot password?
                        </Link>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Password */}
                <LightField
                  id="password"
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={setPassword}
                  autoComplete={isLogin ? 'current-password' : 'new-password'}
                  rightElement={
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      style={{
                        background: 'none', border: 'none',
                        color: '#8aa39d', cursor: 'pointer', padding: 4,
                        display: 'flex', alignItems: 'center',
                      }}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  }
                />

                {/* Password strength meter — signup only */}
                <AnimatePresence initial={false}>
                  {!isLogin && (
                    <motion.div key="strength" {...collapseMotion}>
                      <PasswordStrengthMeter password={password} />
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Primary CTA — standard PulseCare teal */}
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    width: '100%',
                    padding: '13px',
                    background: '#0f766e',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: 10,
                    fontSize: 15,
                    fontWeight: 600,
                    cursor: loading ? 'not-allowed' : 'pointer',
                    opacity: loading ? 0.65 : 1,
                    marginTop: 12,
                    fontFamily: FONT,
                    letterSpacing: 0,
                    boxShadow: '0 2px 10px rgba(20, 60, 55, 0.08)',
                    transition: 'background-color 0.15s ease',
                  }}
                  onMouseEnter={e => {
                    if (!loading) e.currentTarget.style.backgroundColor = '#0d655e';
                  }}
                  onMouseLeave={e => {
                    if (!loading) e.currentTarget.style.backgroundColor = '#0f766e';
                  }}
                >
                  {loading
                    ? 'One moment…'
                    : isLogin
                    ? 'Sign in'
                    : 'Create account'}
                </button>

                {/* Alternate switch text */}
                <p style={{
                  textAlign: 'center',
                  marginTop: 20, marginBottom: 0,
                  fontSize: 13, color: '#52736d',
                }}>
                  {isLogin ? (
                    <>
                      New here?{' '}
                      <span
                        onClick={() => switchMode(false)}
                        style={{ color: '#ff6b5b', fontWeight: 500, cursor: 'pointer', textDecoration: 'underline' }}
                      >
                        Create an account
                      </span>
                    </>
                  ) : (
                    <>
                      Already have an account?{' '}
                      <span
                        onClick={() => switchMode(true)}
                        style={{ color: '#ff6b5b', fontWeight: 500, cursor: 'pointer', textDecoration: 'underline' }}
                      >
                        Sign in
                      </span>
                    </>
                  )}
                </p>

                {/* Demo accounts — dev/sandbox builds only */}
                {SHOW_SANDBOX_UI && (
                  <div style={{
                    marginTop: 28, paddingTop: 20,
                    borderTop: '1px solid rgba(15, 23, 42, 0.09)',
                    textAlign: 'center',
                  }}>
                    <div style={{
                      fontSize: 12, color: '#8aa39d',
                      marginBottom: 10, letterSpacing: 0,
                    }}>
                      Or try a demo account
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => handleQuickDemo('PATIENT')}
                        disabled={loading}
                        style={{
                          padding: '9px 12px',
                          borderRadius: 10,
                          background: '#eaf6f2',
                          border: '1px solid rgba(15, 23, 42, 0.09)',
                          fontSize: 13, fontWeight: 500,
                          color: '#0b3f3a', cursor: 'pointer',
                          display: 'flex', alignItems: 'center',
                          justifyContent: 'center', gap: 6,
                          fontFamily: FONT,
                          transition: 'border-color 0.15s ease',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.24)')}
                        onMouseLeave={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.09)')}
                      >
                        <UserIcon size={13} color="#0f766e" />
                        As a patient
                      </button>

                      <button
                        type="button"
                        onClick={() => handleQuickDemo('DOCTOR')}
                        disabled={loading}
                        style={{
                          padding: '9px 12px',
                          borderRadius: 10,
                          background: '#eaf6f2',
                          border: '1px solid rgba(15, 23, 42, 0.09)',
                          fontSize: 13, fontWeight: 500,
                          color: '#0b3f3a', cursor: 'pointer',
                          display: 'flex', alignItems: 'center',
                          justifyContent: 'center', gap: 6,
                          fontFamily: FONT,
                          transition: 'border-color 0.15s ease',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.24)')}
                        onMouseLeave={e => (e.currentTarget.style.borderColor = 'rgba(15, 23, 42, 0.09)')}
                      >
                        <Stethoscope size={13} color="#0f766e" />
                        As a doctor
                      </button>
                    </div>
                  </div>
                )}
              </form>
            </motion.div>
          </div>
        </div>
      </div>
    </PageTransition>
  );
};
