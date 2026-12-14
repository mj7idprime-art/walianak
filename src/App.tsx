import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { motion, MotionConfig } from 'motion/react';
import { Smartphone, ArrowRight, ChevronRight } from 'lucide-react';
import { auth, ensureUserProfile, signInWithGoogle } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ParentDashboard } from './components/ParentDashboard';
import { ChildCompanion } from './components/ChildCompanion';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';

const EASE_OUT = [0.16, 1, 0.3, 1] as const;
export const APP_LOGO_SRC = '/assets/aistudio/file_000000004c0482118fbf14372165f1bd_b04f9899.png';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const [mode, setMode] = useState<'parent' | 'child'>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'parent') {
      return 'parent';
    }
    if (params.get('mode') === 'child' || params.get('pair')) {
      return 'child';
    }
    try {
      if (localStorage.getItem('walinak_child_session_v1')) {
        return 'child';
      }
    } catch {
      // Ignore storage error
    }
    return 'parent';
  });

  const [initialPairCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('pair') || '').replace(/\D/g, '').slice(0, 6);
  });

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        void ensureUserProfile(u).catch(() => {});
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Gagal masuk dengan Google. Pastikan pop-up diizinkan browser.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        {mapsQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {mode === 'child' ? (
          <ChildCompanion
            initialPairCode={initialPairCode}
            onSwitchToParentMode={() => setMode('parent')}
          />
        ) : !authReady ? (
          <div className="min-h-screen bg-[#f1f3f6] flex items-center justify-center">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="flex flex-col items-center gap-3 text-sm font-semibold text-slate-700"
            >
              <span className="w-16 h-16 rounded-full bg-white p-2.5 flex items-center justify-center shadow-sm border border-black/[0.06] overflow-hidden">
                <img
                  src={APP_LOGO_SRC}
                  alt="WaliAnak"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </span>
              <span>Membuka Dasbor WaliAnak...</span>
            </motion.div>
          </div>
        ) : user ? (
          <ParentDashboard user={user} onSwitchToChildMode={() => setMode('child')} />
        ) : (
          /* Direct App Sign-In Gate — No Marketing / Landing Page */
          <div className="min-h-screen bg-[#f1f3f6] flex flex-col items-center justify-center p-4 md:p-6">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: EASE_OUT }}
              className="w-full max-w-md space-y-4"
            >
              <div className="tg-card rounded-[28px] p-7 text-center space-y-5">
                <div className="w-20 h-20 rounded-full bg-white border border-black/[0.06] shadow-sm p-3 mx-auto flex items-center justify-center overflow-hidden">
                  <img
                    src={APP_LOGO_SRC}
                    alt="Logo WaliAnak"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>

                <div>
                  <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">WaliAnak</h1>
                  <p className="text-sm text-slate-500 mt-1 leading-relaxed">
                    Masuk dengan akun Google untuk langsung membuka dasbor kontrol orang tua.
                  </p>
                </div>

                {authError && (
                  <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700 text-left">
                    {authError}
                  </div>
                )}

                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  disabled={signingIn}
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full min-h-[48px] rounded-full bg-[#3390EC] text-white text-sm font-semibold hover:bg-[#2481CC] transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2 shadow-sm"
                >
                  {signingIn ? 'Membuka Masuk Google...' : 'Masuk ke Dasbor Orang Tua'}
                  <ArrowRight className="w-4 h-4" />
                </motion.button>
              </div>

              <div className="tg-card rounded-[24px] overflow-hidden">
                <div className="px-5 pt-3.5 pb-1 text-xs font-semibold text-[#2481CC]">
                  Perangkat Lain
                </div>
                <button
                  type="button"
                  onClick={() => setMode('child')}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#f1f3f6]/60 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                      <Smartphone className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900">
                        Buka Mode Perangkat Anak
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        Hubungkan HP ini dengan kode pairing 6 digit
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              </div>

              <div className="flex justify-center pt-1">
                <PWAInstallButton />
              </div>
            </motion.div>
          </div>
        )}

        <OfflineIndicator />
      </ErrorBoundary>
    </MotionConfig>
  );
}
