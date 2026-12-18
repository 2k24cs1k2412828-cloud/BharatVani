import React, { useState } from 'react';
import {
  X,
  Mail,
  Lock,
  User,
  MapPin,
  Compass,
  ShieldCheck,
  AlertCircle,
  CheckCircle,
  LogIn,
  UserPlus,
  Shield,
  Briefcase,
  GraduationCap,
  Sprout,
  Users,
  Eye,
  EyeOff,
  Globe,
  Sparkles,
} from 'lucide-react';
import {
  isFirebaseClientConfigured,
  signUpWithFirebase,
  signInWithFirebase,
  signInWithGoogleFirebase,
} from '../utils/firebaseClient';
import { INDIAN_STATES } from '../data/indianLocations';
import { SUPPORTED_LANGUAGES } from '../utils/languages';

const CITIZEN_ROLES = [
  { id: 'citizen', label: 'नागरिक / Citizen', icon: Users },
  { id: 'farmer', label: 'किसान / Farmer', icon: Sprout },
  { id: 'student', label: 'छात्र / Student', icon: GraduationCap },
  { id: 'official', label: 'अधिकारी / Official', icon: Shield },
  { id: 'professional', label: 'पेशेवर / Professional', icon: Briefcase },
];

const TOPIC_OPTIONS = [
  { id: 'agriculture', label: '🌾 Agriculture' },
  { id: 'economy', label: '📈 Economy' },
  { id: 'technology', label: '💻 Tech & ISRO' },
  { id: 'health', label: '🏥 Health' },
  { id: 'environment', label: '🌍 Environment' },
  { id: 'governance', label: '🏛️ Governance' },
];

export default function AuthModal({
  isOpen,
  onClose,
  onAuthSuccess,
  initialTab = 'signin',
  currentLang = 'hi',
  onSelectLanguage,
  allowClose = true,
}) {
  const [tab, setTab] = useState(initialTab);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [selectedRole, setSelectedRole] = useState('citizen');
  const [selectedLang, setSelectedLang] = useState(currentLang || 'hi');
  const [selectedTopics, setSelectedTopics] = useState(['agriculture', 'governance']);
  const [selectedState, setSelectedState] = useState('Delhi');
  const [selectedDistrict, setSelectedDistrict] = useState('New Delhi');

  if (!isOpen) return null;

  const currentDistricts = INDIAN_STATES.find((s) => s.state === selectedState)?.districts || [];

  const toggleTopic = (topicId) => {
    setSelectedTopics((prev) =>
      prev.includes(topicId) ? prev.filter((id) => id !== topicId) : [...prev, topicId]
    );
  };

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    if (!isFirebaseClientConfigured()) {
      const mockUser = {
        id: 'google_local_' + Date.now(),
        email: 'citizen@gov.in',
        user_metadata: {
          full_name: 'Verified Citizen',
          role: selectedRole,
          state: selectedState,
          district: selectedDistrict,
          preferred_lang: selectedLang,
          preferred_categories: selectedTopics,
        },
      };
      localStorage.setItem('bharatvani_user', JSON.stringify(mockUser));
      if (onSelectLanguage) onSelectLanguage(selectedLang);
      if (onAuthSuccess) onAuthSuccess(mockUser);
      onClose();
      return;
    }

    try {
      setLoading(true);
      const user = await signInWithGoogleFirebase(selectedLang);
      localStorage.setItem('bharatvani_user', JSON.stringify(user));
      const userLang = user?.user_metadata?.preferred_lang || selectedLang;
      if (onSelectLanguage) onSelectLanguage(userLang);
      if (onAuthSuccess) onAuthSuccess(user);
      onClose();
    } catch (err) {
      console.error('Google Sign-in Error:', err);
      setErrorMsg(err.message || 'Google Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!email || !password) {
      setErrorMsg('Please provide both email and password');
      return;
    }

    if (!isFirebaseClientConfigured()) {
      const mockUser = {
        id: 'local_' + Date.now(),
        email,
        user_metadata: {
          full_name: fullName || email.split('@')[0],
          role: selectedRole,
          state: selectedState || 'Delhi',
          district: selectedDistrict || 'New Delhi',
          preferred_lang: selectedLang,
          preferred_categories: selectedTopics,
        },
      };
      localStorage.setItem('bharatvani_user', JSON.stringify(mockUser));
      if (onSelectLanguage) onSelectLanguage(selectedLang);
      if (onAuthSuccess) onAuthSuccess(mockUser);
      onClose();
      return;
    }

    setLoading(true);

    try {
      if (tab === 'signup') {
        const user = await signUpWithFirebase({
          email,
          password,
          fullName,
          role: selectedRole,
          state: selectedState,
          district: selectedDistrict,
          preferredLang: selectedLang,
          preferredCategories: selectedTopics,
        });
        localStorage.setItem('bharatvani_user', JSON.stringify(user));
        if (onSelectLanguage) onSelectLanguage(selectedLang);
        setSuccessMsg('पंजीकरण सफल! Welcome to BharatVani.');
        setTimeout(() => {
          if (onAuthSuccess) onAuthSuccess(user);
          onClose();
        }, 700);
      } else {
        const user = await signInWithFirebase(email, password);
        localStorage.setItem('bharatvani_user', JSON.stringify(user));
        const userLang = user?.user_metadata?.preferred_lang || selectedLang;
        if (onSelectLanguage) onSelectLanguage(userLang);
        setSuccessMsg('सफलतापूर्वक लॉग इन हुआ! Signed in.');
        setTimeout(() => {
          if (onAuthSuccess) onAuthSuccess(user);
          onClose();
        }, 600);
      }
    } catch (err) {
      console.error('Firebase Auth Error:', err);
      const code = err.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setErrorMsg('गलत ईमेल या पासवर्ड / Invalid email or password.');
      } else if (code === 'auth/email-already-in-use') {
        setErrorMsg('यह ईमेल पहले से पंजीकृत है। कृपया लॉग इन करें / Email already registered.');
      } else if (code === 'auth/weak-password') {
        setErrorMsg('पासवर्ड कम से कम 6 अक्षरों का होना चाहिए / Password must be at least 6 characters.');
      } else if (code === 'auth/configuration-not-found') {
        setErrorMsg('Firebase Authentication is not enabled yet in Firebase Console -> Authentication -> Get Started.');
      } else {
        setErrorMsg(err.message || 'Authentication failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={allowClose ? onClose : undefined}>
      <div
        className="gov-auth-card"
        style={{ maxHeight: '92vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="tricolor-ribbon">
          <div className="tricolor-saffron" />
          <div className="tricolor-white" />
          <div className="tricolor-green" />
        </div>

        <div className="gov-auth-header">
          {allowClose && (
            <button
              onClick={onClose}
              style={{
                position: 'absolute',
                top: '1rem',
                right: '1rem',
                background: 'transparent',
                border: 'none',
                borderRadius: 'var(--radius-sm)',
                width: '32px',
                height: '32px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: 'var(--text-muted)',
              }}
              title="Close"
            >
              <X size={18} />
            </button>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.65rem', marginBottom: '0.4rem' }}>
            <span style={{ fontSize: '1.5rem', lineHeight: 1 }}>🇮🇳</span>
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: '0.74rem', fontWeight: '800', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                भारत सरकार • Govt. of India
              </div>
              <h2 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                भारतवाणी नागरिक सेवा पोर्टल
              </h2>
            </div>
          </div>

          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            fontSize: '0.72rem',
            color: 'var(--text-muted)',
            marginTop: '0.2rem',
          }}>
            <ShieldCheck size={13} color="#15803d" />
            <span>Firebase Secured • Personalized Citizen News Portal</span>
          </div>
        </div>

        <div className="gov-auth-body">
          <div className="gov-auth-tabs">
            <button
              type="button"
              onClick={() => { setTab('signin'); setErrorMsg(''); }}
              className={`gov-auth-tab-btn ${tab === 'signin' ? 'active' : ''}`}
            >
              <LogIn size={14} style={{ display: 'inline', marginRight: '5px', verticalAlign: 'middle' }} />
              लॉग इन / Sign In
            </button>
            <button
              type="button"
              onClick={() => { setTab('signup'); setErrorMsg(''); }}
              className={`gov-auth-tab-btn ${tab === 'signup' ? 'active' : ''}`}
            >
              <UserPlus size={14} style={{ display: 'inline', marginRight: '5px', verticalAlign: 'middle' }} />
              पंजीकरण / Register
            </button>
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className="btn btn-secondary"
            style={{
              width: '100%',
              padding: '0.65rem 1rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              fontSize: '0.86rem',
              fontWeight: '600',
              marginBottom: '1rem',
            }}
          >
            <svg width="17" height="17" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.26v3.15C3.25 21.32 7.33 24 12 24z" />
              <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.26C.46 8.17 0 9.97 0 12s.46 3.83 1.26 5.42l4.02-3.15z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.25 2.68 1.26 6.58l4.02 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
            </svg>
            <span>Google खाते से जारी रखें / Continue with Google</span>
          </button>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            margin: '1rem 0',
            color: 'var(--text-muted)',
            fontSize: '0.75rem',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
          }}>
            <div style={{ flex: 1, height: '1px', background: 'var(--border-color)' }} />
            <span style={{ padding: '0 8px' }}>अथवा ईमेल क्रेडेंशियल / or Email</span>
            <div style={{ flex: 1, height: '1px', background: 'var(--border-color)' }} />
          </div>

          {errorMsg && (
            <div style={{
              padding: '0.65rem 0.85rem',
              borderRadius: 'var(--radius-sm)',
              background: '#fee2e2',
              border: '1px solid #fca5a5',
              color: '#991b1b',
              fontSize: '0.8rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: '1rem',
            }}>
              <AlertCircle size={15} style={{ flexShrink: 0 }} />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div style={{
              padding: '0.65rem 0.85rem',
              borderRadius: 'var(--radius-sm)',
              background: '#dcfce7',
              border: '1px solid #86efac',
              color: '#166534',
              fontSize: '0.8rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: '1rem',
            }}>
              <CheckCircle size={15} style={{ flexShrink: 0 }} />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            {/* Preferred Single Language Selection */}
            <div className="gov-form-group">
              <label className="gov-form-label">
                <Globe size={13} style={{ display: 'inline', marginRight: '4px', verticalAlign: 'middle' }} />
                <span>समाचार भाषा चुनें / Choose News Language</span>
              </label>
              <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                {SUPPORTED_LANGUAGES.map((item) => {
                  const isActive = selectedLang === item.code;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => {
                        setSelectedLang(item.code);
                        if (onSelectLanguage) onSelectLanguage(item.code);
                      }}
                      className={`gov-role-pill-btn ${isActive ? 'active' : ''}`}
                    >
                      <span>{item.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {tab === 'signup' && (
              <>
                <div className="gov-form-group">
                  <label className="gov-form-label">
                    <span>पूरा नाम / Full Name</span>
                    <span style={{ color: '#dc2626' }}>*</span>
                  </label>
                  <div className="gov-input-wrapper">
                    <User size={15} color="var(--text-muted)" />
                    <input
                      type="text"
                      required
                      placeholder="उदा. रमेश कुमार / e.g. Ramesh Kumar"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                </div>

                <div className="gov-form-group">
                  <label className="gov-form-label">
                    <span>नागरिक श्रेणी / Citizen Category</span>
                  </label>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {CITIZEN_ROLES.map((role) => {
                      const Icon = role.icon;
                      const isActive = selectedRole === role.id;
                      return (
                        <button
                          key={role.id}
                          type="button"
                          onClick={() => setSelectedRole(role.id)}
                          className={`gov-role-pill-btn ${isActive ? 'active' : ''}`}
                        >
                          <Icon size={13} />
                          <span>{role.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="gov-form-group">
                  <label className="gov-form-label">
                    <Sparkles size={13} style={{ display: 'inline', marginRight: '4px', verticalAlign: 'middle' }} />
                    <span>पसंदीदा विषय / Topics of Interest</span>
                  </label>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                    {TOPIC_OPTIONS.map((topic) => {
                      const isActive = selectedTopics.includes(topic.id);
                      return (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={() => toggleTopic(topic.id)}
                          className={`gov-role-pill-btn ${isActive ? 'active' : ''}`}
                        >
                          <span>{topic.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '1rem' }}>
                  <div>
                    <label className="gov-form-label">
                      <span>राज्य / State</span>
                    </label>
                    <div className="gov-input-wrapper">
                      <MapPin size={15} color="var(--text-muted)" />
                      <select
                        required
                        value={selectedState}
                        onChange={(e) => {
                          setSelectedState(e.target.value);
                          setSelectedDistrict('');
                        }}
                      >
                        <option value="">Select State</option>
                        {INDIAN_STATES.map((s) => (
                          <option key={s.state} value={s.state}>
                            {s.state}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="gov-form-label">
                      <span>जिला / District</span>
                    </label>
                    <div className="gov-input-wrapper">
                      <Compass size={15} color="var(--text-muted)" />
                      <select
                        required
                        disabled={!selectedState}
                        value={selectedDistrict}
                        onChange={(e) => setSelectedDistrict(e.target.value)}
                      >
                        <option value="">Select District</option>
                        {currentDistricts.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="gov-form-group">
              <label className="gov-form-label">
                <span>ईमेल पता / Official or Personal Email</span>
                <span style={{ color: '#dc2626' }}>*</span>
              </label>
              <div className="gov-input-wrapper">
                <Mail size={15} color="var(--text-muted)" />
                <input
                  type="email"
                  required
                  placeholder="citizen@gov.in / name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="gov-form-group">
              <label className="gov-form-label">
                <span>सुरक्षित पासवर्ड / Secure Password</span>
                <span style={{ color: '#dc2626' }}>*</span>
              </label>
              <div className="gov-input-wrapper">
                <Lock size={15} color="var(--text-muted)" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    padding: '0 4px',
                  }}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary"
              style={{
                width: '100%',
                padding: '0.75rem',
                fontSize: '0.92rem',
                fontWeight: '700',
                marginTop: '0.5rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              {loading ? (
                <span>प्रमाणीकरण जारी है / Processing...</span>
              ) : tab === 'signup' ? (
                <>
                  <UserPlus size={16} />
                  <span>पंजीकरण पूर्ण करें / Complete Registration</span>
                </>
              ) : (
                <>
                  <LogIn size={16} />
                  <span>सुरक्षित लॉग इन / Secure Sign In</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
