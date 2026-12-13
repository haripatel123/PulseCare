import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  Lock,
  Mail,
  Phone,
  Stethoscope,
  User as UserIcon,
  Eye,
  EyeOff,
  AlertCircle,
} from 'lucide-react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { authApi } from '../services/api';
import { COMMON_SPECIALTIES, type Role, type User } from '../types';
import { PageTransition } from '../motion/PageTransition';
import { WaveInput } from './WaveInput';
import { CustomSelect } from './CustomSelect';
import { PasswordStrengthMeter } from './PasswordStrengthMeter';
import { HospitalAutocomplete } from './HospitalAutocomplete';
import { validateStrongPassword } from '../utils/passwordValidator';
import { validatePhoneNumber } from '../utils/phoneValidator';
import { SHOW_SANDBOX_UI } from '../utils/sandboxUi';

/* Single, consistent collapse animation for every field that appears only
   on signup. Using one spec keeps the card grow/shrink feeling coherent
   instead of a dozen slightly-different timings. */
const COLLAPSE_EASE = [0.22, 1, 0.36, 1] as const;
const collapseMotion = {
  initial: { height: 0, opacity: 0 },
  animate: { height: 'auto' as const, opacity: 1 },
  exit: { height: 0, opacity: 0 },
  transition: { duration: 0.28, ease: COLLAPSE_EASE },
  style: { overflow: 'hidden' },
};

interface AuthPageProps {
  onLoginSuccess: (user: User, token: string) => void;
  currentUser: User | null;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onLoginSuccess, currentUser }) => {
  const navigate = useNavigate();
  const location = useLocation();

  // Determine mode from route: /signup vs /login
  const isSignupRoute = location.pathname.includes('/signup');
  const [isLogin, setIsLogin] = useState<boolean>(!isSignupRoute);

  // Sync state if route changes
  useEffect(() => {
    setIsLogin(!location.pathname.includes('/signup'));
  }, [location.pathname]);

  // Where to land after successful auth.
  //
  // Patients are intentionally sent to the public landing page (practo-style single home).
  // Everything they need — hospital search, specialty grid, body-map triage, their own
  // appointments/prescriptions/orders via the top-right profile chip — is reachable from there.
  // Workforce roles (admin / pharmacist / doctor) still go to their role-specific dashboard
  // because that *is* their job. A ?next= override wins for deep-link flows.
  const nextParam = new URLSearchParams(location.search).get('next');
  const landingFor = (role: Role) =>
    nextParam ? nextParam
      : role === 'ADMIN'      ? '/admin/doctors'
      : role === 'PHARMACIST' ? '/pharmacy'
      : role === 'DOCTOR'     ? '/doctor'
                              : '/';

  // If already logged in, redirect to appropriate landing
  useEffect(() => {
    if (currentUser) {
      navigate(landingFor(currentUser.role));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, navigate]);

  // Form State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('PATIENT');
  const [showPassword, setShowPassword] = useState(false);

  // Doctor-only sign-up fields
  const [specialty, setSpecialty] = useState('');
  const [hospitalName, setHospitalName] = useState('');
  // Populated when the doctor picks a hospital from the autocomplete dropdown;
  // undefined when they type a hospital we don't have in the catalogue (we
  // still accept the free-text name).
  const [hospitalId, setHospitalId] = useState<string | undefined>(undefined);
  const [registrationNumber, setRegistrationNumber] = useState('');

  // Status State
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
        // --- REAL BACKEND LOGIN ---
        const normalizedEmail = email.trim().toLowerCase();
        const data = await authApi.login(normalizedEmail, password);
        authApi.saveAuth(data);
        setSuccessMsg('Signed in. Taking you in…');
        setTimeout(() => {
          onLoginSuccess(data.user, data.accessToken);
          navigate(landingFor(data.user.role));
        }, 400);
      } else {
        // --- REAL BACKEND REGISTRATION ---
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

  // 1-Click Quick Demo Login (Uses registered test users)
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
      // Fallback demo user if backend is rebooting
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
      <div
        style={{
          minHeight: '100vh',
          overflowY: 'auto',
          backgroundColor: '#eaf6f2',
          display: 'flex',
          flexDirection: 'column',
          color: '#0b3f3a',
          fontFamily: "'Space Grotesk', system-ui, -apple-system, sans-serif",
        }}
      >
        {/* Top mini-bar with Back to Home only */}
        <div
          style={{
            padding: '14px 24px 0 24px',
            display: 'flex',
            justifyContent: 'flex-start',
            alignItems: 'center',
            maxWidth: '1200px',
            margin: '0 auto',
            width: '100%',
            boxSizing: 'border-box',
          }}
        >
          <Link
            to="/"
            className="hover-lift"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              color: '#0f766e',
              textDecoration: 'none',
              fontSize: '14px',
              fontWeight: 600,
              padding: '6px 14px',
              borderRadius: '9999px',
              backgroundColor: '#ffffff',
              border: '1px solid rgba(15, 23, 42, 0.09)',
              boxShadow: '0 2px 10px rgba(20, 60, 55, 0.08)',
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={e => {
              e.currentTarget.style.backgroundColor = '#def0eb';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.backgroundColor = '#ffffff';
            }}
          >
            <ArrowLeft size={16} />
            Back to home
          </Link>
        </div>

        {/* Main container — constant padding so only the card's height
            animates when the user toggles, never the shell around it. */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px 20px 48px 20px',
            boxSizing: 'border-box',
          }}
        >
          <motion.div
            layout
            transition={{ duration: 0.28, ease: COLLAPSE_EASE }}
            style={{
              maxWidth: '460px',
              width: '100%',
              backgroundColor: '#ffffff',
              borderRadius: '20px',
              boxShadow: '0 10px 24px rgba(20, 60, 55, 0.10)',
              border: '1px solid rgba(15, 23, 42, 0.09)',
              padding: '32px 32px 24px 32px',
              boxSizing: 'border-box',
              overflow: 'hidden',
            }}
          >
            {/* Logo & Header */}
            <div style={{ textAlign: 'center', marginBottom: '22px' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '10px',
                  marginBottom: '16px',
                }}
              >
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    backgroundColor: '#0f766e',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 2px 8px rgba(15, 118, 110, 0.24)',
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2 12h4l3-7 4 14 3-7h6" />
                  </svg>
                </div>
                <span style={{ fontSize: '22px', fontWeight: 700, letterSpacing: '-0.02em', color: '#0b3f3a' }}>
                  pulsecare
                </span>
              </div>

              <h1
                style={{
                  fontSize: '26px',
                  fontWeight: 600,
                  color: '#0b3f3a',
                  margin: '0 0 6px 0',
                  letterSpacing: '-0.025em',
                  lineHeight: 1.1,
                }}
              >
                {isLogin ? 'Welcome back' : 'Create your account'}
              </h1>
              <p style={{ fontSize: '14px', color: '#52736d', margin: 0, lineHeight: 1.5 }}>
                {isLogin
                  ? 'Sign in to pick up where you left off.'
                  : 'A few details and you can book your first visit.'}
              </p>
            </div>

            {/* Toggle switch — the active white pill slides between the two
                tabs via a shared layoutId, so the thumb glides instead of
                snapping. Text colour transitions separately. */}
            <div
              style={{
                display: 'flex',
                backgroundColor: '#eaf6f2',
                borderRadius: '12px',
                padding: '4px',
                marginBottom: '26px',
                position: 'relative',
              }}
            >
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
                      flex: 1,
                      padding: '9px',
                      border: 'none',
                      fontSize: '14px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      backgroundColor: 'transparent',
                      color: active ? '#0b3f3a' : '#52736d',
                      transition: 'color 0.22s ease',
                      fontFamily: "'Space Grotesk', sans-serif",
                      position: 'relative',
                      zIndex: 1,
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="auth-toggle-thumb"
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          inset: 0,
                          backgroundColor: '#ffffff',
                          borderRadius: '9px',
                          boxShadow: '0 2px 8px rgba(20, 60, 55, 0.08)',
                          zIndex: -1,
                        }}
                        transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.7 }}
                      />
                    )}
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Error Message */}
            {error && (
              <div
                style={{
                  backgroundColor: '#fef2f2',
                  border: '1px solid #fecaca',
                  borderRadius: '12px',
                  padding: '12px 14px',
                  marginBottom: '18px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  color: '#dc2626',
                  fontSize: '13px',
                }}
              >
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            {/* Success Message */}
            {successMsg && (
              <div
                style={{
                  backgroundColor: '#eaf6f2',
                  border: '1px solid rgba(15, 23, 42, 0.09)',
                  borderRadius: '12px',
                  padding: '12px 14px',
                  marginBottom: '18px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  color: '#0f766e',
                  fontSize: '13px',
                }}
              >
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                <span>{successMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit}>
              {/* Role picker — shown on signup only, with a smooth collapse
                  so switching between Sign in and Create account grows and
                  shrinks the card instead of snapping to a new height. */}
              <AnimatePresence initial={false}>
                {!isLogin && (
                  <motion.div key="role" {...collapseMotion}>
                    <div style={{ paddingBottom: '20px' }}>
                      <label
                        style={{
                          display: 'block',
                          fontSize: '13px',
                          fontWeight: 500,
                          color: '#0b3f3a',
                          marginBottom: '8px',
                        }}
                      >
                        Which one are you?
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                        <div
                          onClick={() => setRole('PATIENT')}
                          style={{
                            padding: '12px 14px',
                            borderRadius: '12px',
                            border: `1.5px solid ${role === 'PATIENT' ? '#0f766e' : 'rgba(15, 23, 42, 0.09)'}`,
                            backgroundColor: role === 'PATIENT' ? '#f0faf7' : '#ffffff',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            transition: 'border-color 0.15s ease, background-color 0.15s ease',
                          }}
                        >
                          <UserIcon size={16} color={role === 'PATIENT' ? '#0f766e' : '#8aa39d'} />
                          <div>
                            <div style={{ fontSize: '13px', fontWeight: 600, color: '#0b3f3a' }}>Patient</div>
                            <div style={{ fontSize: '12px', color: '#52736d' }}>Looking for care</div>
                          </div>
                        </div>

                        <div
                          onClick={() => setRole('DOCTOR')}
                          style={{
                            padding: '12px 14px',
                            borderRadius: '12px',
                            border: `1.5px solid ${role === 'DOCTOR' ? '#0f766e' : 'rgba(15, 23, 42, 0.09)'}`,
                            backgroundColor: role === 'DOCTOR' ? '#f0faf7' : '#ffffff',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            transition: 'border-color 0.15s ease, background-color 0.15s ease',
                          }}
                        >
                          <Stethoscope size={16} color={role === 'DOCTOR' ? '#0f766e' : '#8aa39d'} />
                          <div>
                            <div style={{ fontSize: '13px', fontWeight: 600, color: '#0b3f3a' }}>Doctor</div>
                            <div style={{ fontSize: '12px', color: '#52736d' }}>Seeing patients</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence initial={false}>
                {!isLogin && (
                  <motion.div key="fullName" {...collapseMotion}>
                    <WaveInput
                      id="fullName"
                      label="Full name"
                      type="text"
                      required
                      value={fullName}
                      onChange={setFullName}
                      icon={<UserIcon size={17} color="#0f766e" />}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              <WaveInput
                id="email"
                label="Email"
                type="email"
                required
                value={email}
                onChange={setEmail}
                icon={<Mail size={17} color="#0f766e" />}
              />

              <AnimatePresence initial={false}>
                {!isLogin && (
                  <motion.div key="phone" {...collapseMotion}>
                    <WaveInput
                      id="phone"
                      label="Phone (optional)"
                      type="tel"
                      value={phone}
                      onChange={setPhone}
                      icon={<Phone size={17} color="#0f766e" />}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Extra fields a doctor needs — appears when a signup user
                  picks the Doctor role, with a smooth height collapse so
                  swapping Patient ↔ Doctor doesn't make the card jump. */}
              <AnimatePresence initial={false}>
                {!isLogin && role === 'DOCTOR' && (
                  <motion.div key="doctor-fields" {...collapseMotion}>
                    <div style={{
                      padding: '16px 14px 4px', borderRadius: 14,
                      border: '1px solid rgba(15, 23, 42, 0.09)', background: '#f3faf8',
                      marginBottom: 16,
                    }}>
                      <div style={{
                        fontSize: 13, fontWeight: 500, color: '#0f766e',
                        marginBottom: 12,
                        letterSpacing: 0,
                      }}>
                        A few things for your doctor profile
                      </div>

                      <div style={{ marginBottom: 12 }}>
                        <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5e7b76', marginBottom: 6 }}>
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

                      <WaveInput
                        id="registration"
                        label="Medical registration number"
                        type="text"
                        required
                        value={registrationNumber}
                        onChange={setRegistrationNumber}
                        icon={<FileText size={17} color="#0f766e" />}
                      />

                      <div style={{
                        marginTop: 4, padding: '10px 12px',
                        background: '#fff', border: '1px solid rgba(15, 23, 42, 0.09)',
                        borderRadius: 10, fontSize: 12, color: '#5e7b76', lineHeight: 1.5,
                      }}>
                        An admin reviews doctor accounts before you show up in patient search.
                        You can sign in right after signing up to track your verification status.
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Password Field */}
              <div style={{ marginBottom: '8px' }}>
                <AnimatePresence initial={false}>
                  {isLogin && (
                    <motion.div
                      key="forgot"
                      {...collapseMotion}
                    >
                      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '-6px' }}>
                        <Link
                          to="/auth/forgot-password"
                          style={{ fontSize: '12px', color: '#0f766e', textDecoration: 'none', fontWeight: 600 }}
                        >
                          Forgot password?
                        </Link>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                <WaveInput
                  id="password"
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={setPassword}
                  icon={<Lock size={17} color="#0f766e" />}
                  rightElement={
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#8aa39d',
                        cursor: 'pointer',
                        padding: '4px',
                        display: 'flex',
                        alignItems: 'center',
                      }}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  }
                />
                <AnimatePresence initial={false}>
                  {!isLogin && (
                    <motion.div key="strength" {...collapseMotion}>
                      <PasswordStrengthMeter password={password} />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={loading}
                className="hover-lift"
                style={{
                  width: '100%',
                  backgroundColor: '#0f766e',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '14px',
                  padding: '13px',
                  fontSize: '15px',
                  fontWeight: 600,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.7 : 1,
                  boxShadow: '0 2px 10px rgba(20, 60, 55, 0.08)',
                  fontFamily: "'Space Grotesk', sans-serif",
                  transition: 'background-color 0.15s ease',
                  marginTop: '12px',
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
              <div style={{ textAlign: 'center', marginTop: '20px', fontSize: '13px', color: '#52736d' }}>
                {isLogin ? (
                  <>
                    New here?{' '}
                    <span
                      onClick={() => switchMode(false)}
                      style={{ color: '#ff6b5b', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
                    >
                      Create an account
                    </span>
                  </>
                ) : (
                  <>
                    Already have an account?{' '}
                    <span
                      onClick={() => switchMode(true)}
                      style={{ color: '#ff6b5b', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
                    >
                      Sign in
                    </span>
                  </>
                )}
              </div>

              {/* Subtle Demo Logins — dev/sandbox builds only */}
              {SHOW_SANDBOX_UI && (<>
              <div
                style={{
                  marginTop: '24px',
                  paddingTop: '18px',
                  borderTop: '1px solid rgba(15, 23, 42, 0.09)',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 500, color: '#8aa39d', marginBottom: '10px', letterSpacing: 0 }}>
                  Or try a demo account
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => handleQuickDemo('PATIENT')}
                    disabled={loading}
                    className="hover-lift"
                    style={{
                      padding: '9px 12px',
                      borderRadius: '10px',
                      backgroundColor: '#eaf6f2',
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      fontSize: '13px',
                      fontWeight: 500,
                      color: '#0b3f3a',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      fontFamily: "'Space Grotesk', sans-serif",
                    }}
                  >
                    <UserIcon size={13} color="#0f766e" />
                    As a patient
                  </button>

                  <button
                    type="button"
                    onClick={() => handleQuickDemo('DOCTOR')}
                    disabled={loading}
                    className="hover-lift"
                    style={{
                      padding: '9px 12px',
                      borderRadius: '10px',
                      backgroundColor: '#eaf6f2',
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      fontSize: '13px',
                      fontWeight: 500,
                      color: '#0b3f3a',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      fontFamily: "'Space Grotesk', sans-serif",
                    }}
                  >
                    <Stethoscope size={13} color="#0f766e" />
                    As a doctor
                  </button>
                </div>
              </div>
              </>)}
            </form>
          </motion.div>
        </div>
      </div>
    </PageTransition>
  );
};
